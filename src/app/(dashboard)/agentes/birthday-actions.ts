"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { payloadTooLarge } from "@/lib/rate-limit";
import { requirePermission } from "@/lib/session";
import { sameBroadcastTemplate, type BroadcastTemplate } from "@/modules/broadcasts/template";
import {
  birthdayReminderConfigSchema,
  isBirthdayMetaTemplate,
  parseBirthdayReminderConfig,
} from "@/modules/crm/birthday-config";
import { getBirthdayPrimaryMetaConnection } from "@/modules/crm/birthday-delivery";
import { activeCrm } from "@/modules/crm/lead-scope";
import type { Result } from "./actions";

function activeCrmAgent(tenantId: string, agentId: string) {
  return { id: agentId, tenantId, archived: false, tenant: activeCrm };
}

async function approvedBirthdayTemplates(tenantId: string): Promise<
  { ok: true; templates: BroadcastTemplate[] } | { ok: false; error: string }
> {
  const connection = await getBirthdayPrimaryMetaConnection(tenantId);
  if (!connection) {
    return { ok: false, error: "Conecte a API oficial da Meta na unidade principal em Integrações." };
  }
  try {
    const templates = (await connection.provider.listBroadcastTemplates()).filter(isBirthdayMetaTemplate);
    if (!templates.length) {
      return { ok: false, error: "Nenhum modelo compatível aprovado na Meta. Você pode criar um em Disparos › Modelos de mensagem." };
    }
    return { ok: true, templates };
  } catch {
    return { ok: false, error: "Não foi possível consultar os modelos na Meta. Tente novamente." };
  }
}

export async function loadBirthdayTemplatesAction(agentId: string) {
  const { tenantId } = await requirePermission("agentes:configurar");
  const agent = await prisma.agent.findFirst({
    where: activeCrmAgent(tenantId, agentId),
    select: { id: true },
  });
  if (!agent) return { ok: false as const, error: "Configuração de CRM indisponível para este agente." };
  return approvedBirthdayTemplates(tenantId);
}

export async function saveBirthdayReminderAction(_previous: Result | null, formData: FormData): Promise<Result> {
  const { tenantId } = await requirePermission("agentes:configurar");
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };
  const agentId = String(formData.get("agentId") ?? "");
  const where = activeCrmAgent(tenantId, agentId);
  const agent = await prisma.agent.findFirst({ where, select: { birthdayReminderConfig: true } });
  if (!agent) return { ok: false, error: "Configuração de CRM indisponível para este agente." };

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("config")));
  } catch {
    return { ok: false, error: "Configuração do lembrete inválida." };
  }
  const parsed = birthdayReminderConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const editableFields = new Set(["text", "dayOffset", "sendTime", "discount", "metaParameters"]);
    const fieldError = parsed.error.issues.find((issue) => editableFields.has(String(issue.path[0])));
    return { ok: false, error: fieldError?.message ?? "Configuração do lembrete inválida." };
  }
  const config = parsed.data;
  if (config.enabled && config.metaTemplate && !config.metaConsentConfirmed) {
    return { ok: false, error: "Confirme a autorização dos contatos para ativar o envio pela Meta." };
  }
  if (!config.metaTemplate) config.metaConsentConfirmed = false;

  const previous = parseBirthdayReminderConfig(agent.birthdayReminderConfig);
  if (config.metaTemplate && (
    !previous.metaTemplate ||
    !sameBroadcastTemplate(previous.metaTemplate, config.metaTemplate) ||
    (config.enabled && !previous.enabled)
  )) {
    const approved = await approvedBirthdayTemplates(tenantId);
    if (!approved.ok) return approved;
    const selected = config.metaTemplate;
    if (!approved.templates.some((template) => sameBroadcastTemplate(template, selected))) {
      return { ok: false, error: "O modelo selecionado foi alterado ou perdeu a aprovação. Carregue os modelos e escolha novamente." };
    }
  }

  const saved = await prisma.agent.updateMany({ where, data: { birthdayReminderConfig: config } });
  if (saved.count === 0) return { ok: false, error: "Configuração de CRM indisponível para este agente." };
  revalidatePath(`/agentes/${agentId}`);
  return { ok: true, info: "Lembrete de aniversário salvo." };
}
