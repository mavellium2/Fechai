"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/session";
import { payloadTooLarge } from "@/lib/rate-limit";
import { saveFollowUpConfig } from "@/modules/agents/manage";
import { MAX_FOLLOWUP_DELAY_MINUTES, MAX_FOLLOWUP_MESSAGE_LENGTH, MAX_FOLLOWUP_STEPS, validateFollowUpConfig } from "@/modules/follow-up/config";
import { listWhatsAppGroups, saveHandoffConfig, type GroupListResult } from "@/modules/crm/handoff";
import { handoffConfigSchema } from "@/modules/crm/handoff-form";
import { type Result, requireAgent, revalidateAgent } from "./agent-guard";

// --------------------------------------------------- configuração do follow-up

const followUpSequenceSchema = z.object({
  enabled: z.boolean(),
  steps: z.array(z.object({
    delayMinutes: z.number().int()
      .min(1, "A espera mínima de uma mensagem é 1 minuto.")
      .max(MAX_FOLLOWUP_DELAY_MINUTES, "A espera máxima de uma mensagem é 30 dias."),
    message: z.string().trim().max(MAX_FOLLOWUP_MESSAGE_LENGTH, `Cada mensagem tem no máximo ${MAX_FOLLOWUP_MESSAGE_LENGTH} caracteres.`),
    ai: z.boolean(),
  })).max(MAX_FOLLOWUP_STEPS, `Cada esteira tem no máximo ${MAX_FOLLOWUP_STEPS} mensagens.`),
});

const followUpConfigSchema = z.object({
  noReply: followUpSequenceSchema,
  declined: followUpSequenceSchema,
  window: z.object({
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(1).max(24),
    startMinute: z.number().int().min(1).max(59).optional(),
    endMinute: z.number().int().min(1).max(59).optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1, "Escolha ao menos um dia da semana.").max(7).optional(),
  }),
});

/**
 * As duas esteiras da ação "Follow-up automático" e a janela de envio. Fica em
 * `TenantAction.config` (ver módulo follow-up), igual ao horário de
 * atendimento do agendamento. Vem num campo JSON só porque são listas de
 * tamanho variável, como os lembretes da agenda.
 */
export async function saveFollowUpConfigAction(
  _prev: Result | null,
  formData: FormData,
): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const agentId = String(formData.get("agentId") ?? "");
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("config") ?? ""));
  } catch {
    return { ok: false, error: "Follow-up inválido. Confira as mensagens." };
  }
  const parsed = followUpConfigSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }
  // Esteira ligada sem mensagem, texto em branco, janela invertida: regra
  // dupla, como os lembretes — a tela avisa, mas quem decide é o servidor.
  const error = validateFollowUpConfig(parsed.data);
  if (error) return { ok: false, error };

  await saveFollowUpConfig(tenantId, agent.id, parsed.data);
  revalidateAgent(agent.id);
  return { ok: true, info: "Follow-up salvo." };
}

// ----------------------------------------------------- config da transferência
// O schema do formulário mora em `crm/handoff-form.ts`.

/**
 * Grupos do número conectado, para a tela da transferência escolher em vez de
 * colar o ID. Sob demanda (quando a opção de grupo está ligada), não a cada
 * render de /agentes: a Evolution leva segundos para listar numa conta com
 * muitos grupos.
 */
export async function loadWhatsAppGroupsAction(): Promise<GroupListResult> {
  const { tenantId } = await requirePermission("agentes:configurar");
  return listWhatsAppGroups(tenantId);
}

/**
 * Config da ação "Transferir para humano" (ver módulo `crm/handoff`):
 * o grupo interno do WhatsApp que recebe o aviso de transferência e quando avisar.
 */
export async function saveHandoffConfigAction(
  _prev: Result | null,
  formData: FormData,
): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const agentId = String(formData.get("agentId") ?? "");
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const parsed = handoffConfigSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }

  await saveHandoffConfig(tenantId, agent.id, parsed.data);
  revalidateAgent(agent.id);
  return { ok: true, info: "Transferência salva." };
}
