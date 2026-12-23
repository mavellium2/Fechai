import { recordMessageContext } from "../../src/modules/report-events/message-purpose";
import { prisma } from "../../src/lib/prisma";
import { logProtectedFailure } from "../../src/lib/protected-log";
import { loadFollowUpOff, loadTenantsWithCampaign } from "../../src/modules/campaigns/active";
import { getWhatsAppProviderForInstance } from "../../src/modules/whatsapp/meta-config";
import { agentRepliesOn, findWhatsappChannel } from "../../src/modules/whatsapp/instances";
import {
  FOLLOWUP_STALE_AFTER_MINUTES,
  cumulativeDelays,
  parseFollowUpConfig,
  parseFollowUpReason,
  type FollowUpConfig,
  type FollowUpWindow,
  windowMinutes,
  type FollowUpSequence,
  type FollowUpStep,
} from "../../src/modules/follow-up/config";
import { composeFollowUp } from "../../src/modules/follow-up/compose";
import { parseScheduleConfig } from "../../src/modules/scheduling/config";
import { partsInZone } from "../../src/lib/time";
import { sanitizeUnresolvedPlaceholders } from "../../src/modules/agent-engine/reply-sanitizer";
import { DEFAULT_AGENT_TIMEZONE } from "../../src/modules/agent-engine/time-context";
import { parseConversationVariables, withContactDefaults } from "../../src/modules/crm/variables";
import { isPhoneBlocked } from "../../src/modules/whatsapp/blocklist";
import { NOT_INSTAGRAM_PHONE } from "../../src/lib/contact-channel";

/**
 * Follow-up em esteira: várias mensagens espaçadas, e a esteira depende de
 * como o contato deixou a conversa (ver `modules/follow-up/config.ts`):
 * `noReply` para quem sumiu, `declined` para quem disse que não quer agendar
 * agora, nenhuma para quem pediu para parar.
 *
 * Não há coluna de "esteira ativa": a esteira é o silêncio. Ela começa quando
 * o agente fala e o contato não responde, avança uma etapa por envio
 * (`followUpStep`, com `followUpSentAt` marcando o último) e acaba sozinha
 * quando o contato escreve — `followUpStep` só vale enquanto
 * `followUpSentAt >= lastInboundAt`, então a resposta zera a contagem sem
 * ninguém precisar escrever nada.
 */

export type FollowUpCandidate = {
  needsHuman: boolean;
  /** Humano assumiu esta conversa manualmente (`sendManualMessage`). */
  agentPaused: boolean;
  lastInboundAt: Date | null;
  followUpSentAt: Date | null;
  followUpStep: number;
  followUpReason: string | null;
  /** Quem falou por último e quando — o silêncio começa aí. */
  lastMessage?: { role: string; createdAt: Date; sentBy?: string | null } | null;
  hasActiveAppointment?: boolean;
  /** Chave geral do agente (`Agent.enabled`). Pausado não reengaja ninguém. */
  agentEnabled?: boolean;
  /**
   * Quando o contato recebeu a pesquisa de satisfação mais recente. Pesquisa
   * enviada depois da última fala do contato encerra a esteira: "sumiu?" logo
   * depois de "como foi o atendimento?" é cobrança, e o silêncio que sobra é de
   * quem já foi atendido.
   */
  lastSurveySentAt?: Date | null;
};

/** A esteira que vale para a conversa; null quando nenhuma deve sair. */
export function sequenceFor(reason: string | null, cfg: FollowUpConfig): FollowUpSequence | null {
  const parsed = parseFollowUpReason(reason);
  if (parsed === "stop") return null;
  const seq = parsed === "declined" ? cfg.declined : cfg.noReply;
  return seq.enabled ? seq : null;
}

/**
 * Etapas já enviadas NESTA esteira. Um envio anterior à última mensagem do
 * contato é de uma esteira que ele já encerrou respondendo.
 */
export function stepsSentInRun(conv: Pick<FollowUpCandidate, "followUpSentAt" | "lastInboundAt" | "followUpStep">): number {
  if (!conv.followUpSentAt || !conv.lastInboundAt) return 0;
  return conv.followUpSentAt >= conv.lastInboundAt ? Math.max(0, conv.followUpStep) : 0;
}

export type NextFollowUp = { index: number; step: FollowUpStep; dueAt: Date };

/**
 * A próxima etapa e quando ela vence, ou null quando não há o que mandar.
 *
 * A espera da primeira conta da última fala do agente (o começo do silêncio,
 * que costuma ser segundos depois da mensagem do contato, mas pode ser dias
 * quando quem respondeu foi um humano); a das seguintes, do envio anterior.
 */
export function nextFollowUp(conv: FollowUpCandidate, cfg: FollowUpConfig): NextFollowUp | null {
  if (conv.needsHuman) return null;
  // Humano assumiu a conversa manualmente: a esteira automática não pode
  // falar por cima de quem está atendendo (mesmo motivo de `needsHuman`).
  if (conv.agentPaused) return null;
  if (conv.lastMessage?.sentBy === "history") return null;
  // Chave geral do agente desligada: pausar é para ele parar de falar com
  // cliente, e follow-up é justamente isso. `undefined` (agente sem
  // `agentId`, chamada antiga do candidato) não bloqueia por si só — quem
  // decide isso é a varredura, que já filtra pelo agente na consulta.
  if (conv.agentEnabled === false) return null;
  // Follow-up tenta recuperar uma venda/conversa abandonada. Depois que há
  // consulta (marcada ou realizada, futura ou passada), o objetivo já foi
  // alcançado; dali em diante quem fala sozinho são os lembretes da consulta,
  // não uma cobrança genérica. Só consulta cancelada não conta.
  if (conv.hasActiveAppointment) return null;
  if (!conv.lastInboundAt) return null;
  if (conv.lastSurveySentAt && conv.lastSurveySentAt >= conv.lastInboundAt) return null;
  // Só faz sentido se a última mensagem foi do agente (o contato ficou em
  // silêncio). A mensagem do contato ainda sem resposta é do atendimento.
  if (!conv.lastMessage || conv.lastMessage.role !== "assistant") return null;

  const seq = sequenceFor(conv.followUpReason, cfg);
  if (!seq) return null;

  const index = stepsSentInRun(conv);
  const step = seq.steps[index];
  if (!step) return null;

  const base = index === 0 ? conv.lastMessage.createdAt : conv.followUpSentAt!;
  return { index, step, dueAt: new Date(base.getTime() + step.delayMinutes * 60_000) };
}

/** Dentro das horas e dos dias em que o follow-up pode sair, no fuso da agenda. */
export function isWithinFollowUpWindow(now: Date, window: FollowUpWindow, timezone: string): boolean {
  const { hour, minute, weekday } = partsInZone(now, timezone);
  if (window.weekdays && !window.weekdays.includes(weekday)) return false;
  const { start, end } = windowMinutes(window);
  const at = hour * 60 + minute;
  return at >= start && at < end;
}

/**
 * Venceu há mais que `FOLLOWUP_STALE_AFTER_MINUTES`: não sai mais, e a esteira
 * acaba aí até o contato escrever de novo. Cobre o worker que ficou parado e
 * a conta que acabou de ligar o follow-up — sem isso, toda conversa antiga e
 * silenciosa receberia a primeira mensagem da esteira de uma vez.
 */
export function isStale(dueAt: Date, now: Date): boolean {
  return now.getTime() - dueAt.getTime() > FOLLOWUP_STALE_AFTER_MINUTES * 60_000;
}

/**
 * Até onde a busca olha para trás: a esteira mais longa configurada, mais a
 * folga de uma janela fechada por etapa. Sem esse teto a varredura carregaria
 * toda conversa silenciosa da história da conta a cada ciclo.
 */
function lookbackMinutes(configs: FollowUpConfig[]): number {
  let longest = 0;
  let mostSteps = 0;
  for (const cfg of configs) {
    for (const seq of [cfg.noReply, cfg.declined]) {
      if (!seq.enabled) continue;
      longest = Math.max(longest, cumulativeDelays(seq.steps).at(-1) ?? 0);
      mostSteps = Math.max(mostSteps, seq.steps.length);
    }
  }
  return longest + (mostSteps + 1) * FOLLOWUP_STALE_AFTER_MINUTES;
}

// Varre as conversas dos agentes com a ação follow_up ativa e dispara a etapa vencida.
export async function scanAndSendFollowUps(now: Date = new Date()) {
  // A esteira é por agente (TenantAction.config, ver módulo follow-up) — cada
  // agente da conta pode ter a dele. Por isso a busca não filtra por um prazo
  // só: traz o candidato e decide na volta.
  const enabled = await prisma.tenantAction.findMany({
    where: { key: "follow_up", enabled: true },
    select: { tenantId: true, agentId: true, config: true },
  });
  if (enabled.length === 0) return { scanned: 0, sent: 0 };

  const configByAgent = new Map<string, FollowUpConfig>(
    enabled.map((a) => [a.agentId, parseFollowUpConfig(a.config)]),
  );
  const agentIds = [...configByAgent.keys()];

  // A janela de envio é em horas locais, no fuso da agenda do agente — mesmo
  // com o agendamento desligado a config tem fuso (o padrão).
  const schedules = await prisma.tenantAction.findMany({
    where: { key: "schedule_meeting", agentId: { in: agentIds } },
    select: { agentId: true, config: true },
  });
  const timezoneByAgent = new Map(schedules.map((s) => [s.agentId, parseScheduleConfig(s.config).timezone]));

  const since = new Date(now.getTime() - lookbackMinutes([...configByAgent.values()]) * 60_000);

  const convos = await prisma.conversation.findMany({
    where: {
      agentId: { in: agentIds },
      // Agente pausado (chave geral, `Agent.enabled = false`) não deve
      // reengajar ninguém — pausar é para o agente parar de falar com
      // cliente, e follow-up é justamente isso.
      agent: { enabled: true },
      // Conversa de teste não recebe follow-up: ninguém do outro lado para
      // reengajar (antes o filtro era pelo telefone "sandbox", mais abaixo).
      isTest: false,
      needsHuman: false,
      // A equipe encerrou o atendimento: só volta se o contato escrever.
      closedAt: null,
      // Humano assumiu esta conversa manualmente (`sendManualMessage`): a
      // esteira automática não pode falar por cima de quem está atendendo.
      agentPaused: false,
      lastInboundAt: { gte: since },
      // Qualquer consulta não cancelada (marcada ou realizada, futura ou
      // passada) encerra o follow-up: o objetivo já foi alcançado.
      // Vale para agendamento do agente e manual: ambos se ligam ao Lead. Usar
      // `conversation.appointments` deixaria passar o manual, que não guarda
      // `conversationId`.
      lead: {
        // Instagram não tem follow-up (janela de 24 h): `ig:` fica fora da esteira.
        phone: NOT_INSTAGRAM_PHONE,
        // Opt-out registrado pela equipe na ficha do contato.
        optOutAt: null,
        // Paciente da casa não recebe follow-up de lead.
        patientSince: null,
        appointments: {
          none: { status: { in: ["scheduled", "done"] } },
        },
      },
    },
    include: {
      agent: { select: { systemPrompt: true, enabled: true } },
      lead: {
        include: {
          // Segunda defesa em memória: mantém a regra explícita em
          // `nextFollowUp` e protege o envio mesmo se a consulta principal for
          // ampliada/refatorada depois.
          appointments: {
            where: { status: { in: ["scheduled", "done"] } },
            select: { id: true },
            take: 1,
          },
        },
      },
      messages: {
        where: { role: { in: ["user", "assistant"] } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { role: true, createdAt: true, sentBy: true },
      },
      // Pesquisa de satisfação que o contato recebeu (ver `lastSurveySentAt`).
      satisfactionSurveys: {
        // Teste da clínica não encerra a esteira de um lead real.
        where: { isTest: false, status: { in: ["sending", "awaiting_rating", "awaiting_comment", "completed", "no_reply", "unknown"] } },
        orderBy: { sentAt: "desc" },
        take: 1,
        select: { sentAt: true },
      },
    },
  });

  // Campanha em vigor que desliga o follow-up dos leads dela. Não marca a etapa
  // como enviada (como os lembretes): fica suspenso e a esteira volta se a
  // campanha terminar, respeitando `isStale`. Sem conseguir ler as campanhas
  // não dá para saber quem é de campanha: a volta não envia nada.
  let followUpOff = new Set<string>();
  // Falha de leitura: só as contas com campanha em vigor ficam caladas.
  let silencedTenants = new Set<string>();
  if (convos.length) {
    const tenantIds = [...new Set(convos.map((c) => c.tenantId))];
    try {
      followUpOff = await loadFollowUpOff(tenantIds, convos.map((c) => c.leadId), now);
    } catch {
      logProtectedFailure("[follow-up] campanhas indisponíveis; contas com campanha ficam sem envio nesta volta");
      try {
        silencedTenants = await loadTenantsWithCampaign(tenantIds, now);
      } catch {
        logProtectedFailure("[follow-up] não foi possível saber quais contas têm campanha; sem enviar nesta volta");
        return { scanned: convos.length, sent: 0 };
      }
    }
  }

  let sent = 0;

  for (const c of convos) {
    if (followUpOff.has(c.leadId) || silencedTenants.has(c.tenantId)) continue;
    // Conversa de um agente que não tem follow_up ligado (mesmo que outro
    // agente da mesma conta tenha) não entra — a ação é por agente.
    const config = c.agentId ? configByAgent.get(c.agentId) : undefined;
    if (!config) continue;

    const next = nextFollowUp({
      ...c,
      lastMessage: c.messages[0] ?? null,
      hasActiveAppointment: c.lead.appointments.length > 0,
      agentEnabled: c.agent?.enabled,
      lastSurveySentAt: c.satisfactionSurveys?.[0]?.sentAt ?? null,
    }, config);
    if (!next || now < next.dueAt || isStale(next.dueAt, now)) continue;

    // Fora da janela a etapa espera: ninguém quer "oi, sumiu?" às 3h.
    const timezone = (c.agentId && timezoneByAgent.get(c.agentId)) || DEFAULT_AGENT_TIMEZONE;
    if (!isWithinFollowUpWindow(now, config.window, timezone)) continue;

    // O webhook barra novas mensagens desse contato, mas a conversa antiga
    // continua elegível aqui. Não registrar um follow-up que não foi enviado:
    // followUpSentAt também alimenta a tela e o relatório de recuperação.
    if (await isPhoneBlocked(c.tenantId, c.lead.phone)) continue;

    const values = withContactDefaults(parseConversationVariables(c.variables), c.lead);
    const reference = sanitizeUnresolvedPlaceholders(next.step.message, values);
    if (!reference) {
      await markStep(c.id, next.index, now);
      continue;
    }

    // Conexão antes da IA: não se paga uma mensagem gerada que não tem como
    // sair. Desconectado não consome a etapa — a próxima varredura tenta de
    // novo até a etapa ficar velha (`isStale`). Sai pelo número em que o
    // contato escreveu: com as duas conexões, a dele fora do ar espera, não
    // troca de número (ver `pickWhatsappChannel`).
    const instance = await findWhatsappChannel(c.tenantId, c.whatsappProvider, c.whatsappInstanceId);
    if (!instance?.externalId) continue;
    // Número em que o agente não responde (ex.: Meta só para Disparos): o
    // follow-up é o agente escrevendo sozinho, então também não sai.
    if (!agentRepliesOn(instance)) continue;
    const provider = getWhatsAppProviderForInstance(instance);
    if (!provider.isConfigured()) continue;

    const composed = next.step.ai
      ? await composeFollowUp({
          tenantId: c.tenantId,
          conversationId: c.id,
          systemPrompt: c.agent?.systemPrompt ?? null,
          reference,
          values,
          timeZone: timezone,
          now,
        })
      : { text: reference, byAi: false };

    let keyId: string | null;
    try {
      keyId = await provider.sendMessage(instance.externalId, c.lead.phone, composed.text);
    } catch {
      logProtectedFailure("[follow-up] falha ao enviar");
      continue;
    }

    const savedMessage = await prisma.message.create({
      data: {
        conversationId: c.id,
        role: "assistant",
        content: composed.text,
        whatsappMessageId: keyId ?? undefined,
        // Só o texto escrito pela IA conta na cota (ver billing/usage.ts): a
        // mensagem fixa da etapa não passou por LLM nenhum.
        ...(composed.byAi ? { sentBy: "agent" } : {}),
      },
    });
    await recordMessageContext(c.tenantId, savedMessage?.id, "contact_followup");
    await markStep(c.id, next.index, now);
    sent++;
  }

  return { scanned: convos.length, sent };
}

/** Registra a etapa `index` como a última da esteira. */
async function markStep(conversationId: string, index: number, now: Date) {
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { followUpSentAt: now, followUpStep: index + 1 },
  });
}
