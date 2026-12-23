/**
 * WhatsApp e ativação (Fase 4 da SDD). A conexão em si é a de /integracoes;
 * aqui fica o que o onboarding faz em volta dela.
 *
 * Duas regras: conectar não ativa (o agente fica desligado até a sessão ir
 * para "ativo") e só se ativa com um número que o provedor confirma estar
 * conectado. `Tenant.onboardingCompleted` não entra aqui: ele marca o fim da
 * descoberta e já é verdadeiro quando o primeiro agente é configurado.
 */
import type { OnboardingStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/modules/audit/log";
import { pendingEmailOwner } from "@/modules/auth/email-verification";
import { getWhatsAppProvider } from "@/modules/whatsapp";
import { embeddedSignupPublicConfig, type EmbeddedSignupPublicConfig } from "@/modules/whatsapp/embedded-signup-config";
import { alertMavellium, confirmedByProvider, replyingChannels } from "@/modules/first-agent/channels";
import { findFirstAgent, holdFirstAgentOff } from "@/modules/first-agent/resolve";
import { toChatMessage, type ChatMessage } from "./session";

/** Etapas em que a conexão e a ativação podem acontecer. */
const OPEN: OnboardingStatus[] = ["conectando", "conectado"];
/** Etapas em que o primeiro agente ainda pode ser adiado ("Conectar depois"). */
const PENDING: OnboardingStatus[] = ["testando", "conectando", "conectado"];

export type ConnectionState = {
  status: OnboardingStatus;
  /** Há número conectado por onde o agente pode responder. */
  connected: boolean;
  /** E-mail que falta confirmar antes de abrir a conexão. */
  unconfirmedEmail: string | null;
  qr: { enabled: boolean; configured: boolean };
  meta: { enabled: boolean; signup: EmbeddedSignupPublicConfig | null; hasCredentials: boolean };
};

export type ActivationFailure = { ok: false; error: string; code: 404 | 409 };

const fail = (error: string, code: 404 | 409 = 409): ActivationFailure => ({ ok: false, error, code });

async function load(tenantId: string) {
  const [session, tenant] = await Promise.all([
    prisma.onboardingSession.findUnique({ where: { tenantId }, select: { id: true, status: true } }),
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, status: true, metaWhatsappEnabled: true, evolutionWhatsappEnabled: true },
    }),
  ]);
  if (!session || !tenant) return fail("Conversa não encontrada.", 404);
  if (tenant.status === "suspended") return fail("Sua conta está suspensa. Fale com o suporte.");
  return { ok: true as const, session, tenant };
}

/** O agente fica desligado até "Ativar": conectar o número já o poria para responder. */
async function holdAgentOff(tenantId: string) {
  const agent = await findFirstAgent(tenantId);
  if (agent) await holdFirstAgentOff(tenantId, agent);
}

/**
 * Estado da conexão. Segura o agente desligado e, na primeira vez que vê um
 * número conectado, passa a conversa para "conectado" e avisa a Mavellium.
 */
export async function syncConnection(
  tenantId: string,
  { impersonating }: { impersonating: boolean },
): Promise<{ ok: true; state: ConnectionState } | ActivationFailure> {
  const loaded = await load(tenantId);
  if (!loaded.ok) return loaded;
  const { session, tenant } = loaded;
  if (!OPEN.includes(session.status)) return fail("Ainda não é a hora de conectar o WhatsApp.");

  // `OPEN` exclui "ativo": enquanto a sessão não for ativada, o agente fica desligado.
  await holdAgentOff(tenantId);

  const [ready, meta, owner] = await Promise.all([
    replyingChannels(tenantId, tenant.metaWhatsappEnabled),
    prisma.whatsappInstance.findFirst({ where: { tenantId, provider: "meta" }, select: { metaPhoneNumberId: true } }),
    impersonating ? null : pendingEmailOwner(tenantId),
  ]);
  const connected = ready.length > 0;

  let status = session.status;
  if (connected && status === "conectando") {
    // `updateMany` com o status antigo: duas abas não avisam duas vezes.
    const moved = await prisma.onboardingSession.updateMany({ where: { tenantId, status: "conectando" }, data: { status: "conectado" } });
    status = "conectado";
    if (moved.count) await alertMavellium(tenantId, tenant.name, "WhatsApp conectado, acompanhe as primeiras conversas");
  }

  return {
    ok: true,
    state: {
      status,
      connected,
      unconfirmedEmail: owner?.email ?? null,
      qr: { enabled: tenant.evolutionWhatsappEnabled, configured: getWhatsAppProvider("evolution").isConfigured() },
      meta: {
        enabled: tenant.metaWhatsappEnabled,
        signup: tenant.metaWhatsappEnabled ? embeddedSignupPublicConfig() : null,
        hasCredentials: Boolean(meta?.metaPhoneNumberId),
      },
    },
  };
}

/** "Ativar o agente": a partir daqui ele responde contatos reais. */
export async function activateAgent(tenantId: string): Promise<{ ok: true } | ActivationFailure> {
  const loaded = await load(tenantId);
  if (!loaded.ok) return loaded;
  const { session, tenant } = loaded;
  // Clique repetido não religa um agente que alguém desligou depois.
  if (session.status === "ativo") return { ok: true };
  if (!OPEN.includes(session.status)) return fail("Termine de configurar o agente antes de ativar.");

  const ready = await replyingChannels(tenantId, tenant.metaWhatsappEnabled);
  if (!(await confirmedByProvider(ready))) {
    return fail("Não conseguimos confirmar um número conectado. Conecte o WhatsApp de novo ou tente em instantes.");
  }
  const agent = await findFirstAgent(tenantId);
  if (!agent) return fail("Agente não encontrado.", 404);

  await prisma.$transaction([
    prisma.agent.update({ where: { id: agent.id, tenantId }, data: { enabled: true } }),
    prisma.onboardingSession.updateMany({ where: { tenantId, status: { in: OPEN } }, data: { status: "ativo", completedAt: new Date() } }),
    prisma.tenant.update({ where: { id: tenantId }, data: { onboardingCompleted: true } }),
  ]);
  await recordAudit({
    event: "agent.updated",
    target: { type: "Agent", id: agent.id, label: agent.name },
    before: { enabled: agent.enabled },
    after: { enabled: true },
    meta: { via: "onboarding", motivo: "ativação", sessionId: session.id },
  });
  await alertMavellium(tenantId, tenant.name, "agente ativado");
  return { ok: true };
}

/** "Conectar depois": o painel abre e o agente continua desligado. */
export async function finishWithoutConnecting(tenantId: string): Promise<{ ok: true } | ActivationFailure> {
  const loaded = await load(tenantId);
  if (!loaded.ok) return loaded;
  const { session } = loaded;
  // Já ativado: nada a mudar, e o agente fica como está.
  if (session.status === "ativo") return { ok: true };
  if (!PENDING.includes(session.status)) return fail("Termine de configurar o agente primeiro.");

  await holdAgentOff(tenantId);
  // Só o status antigo é adiado: uma ativação em outra aba não é desfeita.
  await prisma.onboardingSession.updateMany({ where: { tenantId, status: { in: PENDING } }, data: { completedAt: new Date() } });
  return { ok: true };
}

/** "Quero ajuda da Mavellium": fica registrado na conversa e avisa a equipe. */
export async function requestHelp(tenantId: string): Promise<{ ok: true; message: ChatMessage } | ActivationFailure> {
  const loaded = await load(tenantId);
  if (!loaded.ok) return loaded;
  const { session, tenant } = loaded;

  const message = await prisma.onboardingMessage.create({
    data: {
      tenantId,
      sessionId: session.id,
      role: "assistant",
      content: "Pedido de ajuda registrado. Envie a mensagem que abriu no WhatsApp da Mavellium para combinar 15 minutos.",
    },
  });
  await alertMavellium(tenantId, tenant.name, "pediu ajuda para conectar o WhatsApp");
  return { ok: true, message: toChatMessage(message) };
}
