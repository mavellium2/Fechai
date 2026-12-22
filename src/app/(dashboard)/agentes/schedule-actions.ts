"use server";

import { revalidatePath } from "next/cache";
import { payloadTooLarge } from "@/lib/rate-limit";
import { requirePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/modules/audit/log";
import { getBroadcastConnection } from "@/modules/broadcasts/connection";
import { listClinicorpCategories, listClinicorpProfessionals } from "@/modules/scheduling/clinicorp";
import { MAX_DURATIONS, normalizeDurationLabel, parseScheduleConfig } from "@/modules/scheduling/config";
import { getCalendarFeatures } from "@/modules/scheduling/features";
import { getScheduleConfig, saveScheduleConfig } from "@/modules/scheduling/repository";
import { changeRecess, recessBook, RECESSES_KEY, type RecessChange } from "@/modules/agent-engine/recesses";
import { dayKeyInZone } from "@/lib/time";
import { sameBroadcastTemplate, type BroadcastTemplate } from "@/modules/whatsapp/template";
import { type Result, requireAgent, revalidateAgent } from "./agent-guard";
import { hasReminderAudience, parseScheduleForm, readReminderAudience, readScheduleLists } from "./schedule-form";
import { readClinicorpReminderRule, readMetaReminderTemplate, readQrSettings } from "./schedule-reminder-checks";

async function savedScheduleConfig(tenantId: string, agentId: string) {
  const saved = await prisma.tenantAction.findUnique({
    where: { tenantId, agentId_key: { agentId, key: "schedule_meeting" } },
    select: { config: true },
  });
  return parseScheduleConfig(saved?.config);
}

/**
 * Horário de atendimento usado pela ação "Agendar horário". Fica em
 * `TenantAction.config` (ver módulo scheduling) — é configuração da ação, não
 * do agente.
 */
export async function saveScheduleConfigAction(
  _prev: Result | null,
  formData: FormData,
): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const agentId = String(formData.get("agentId") ?? "");
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const read = readScheduleLists(formData);
  if (!read.ok) return read;
  // Formulário aberto antes da atualização não pode ampliar um público já
  // restrito. Preservamos a regra salva quando os dois campos novos não vêm.
  const audience = hasReminderAudience(formData)
    ? readReminderAudience(formData)
    : { ok: true as const, ...(await savedScheduleConfig(tenantId, agent.id)) };
  if (!audience.ok) return audience;
  const form = parseScheduleForm(formData, read, audience);
  if (!form.ok) return form;

  const { location } = form.data;
  const previous = await savedScheduleConfig(tenantId, agent.id);
  const metaTemplate = await readMetaReminderTemplate(formData, tenantId, previous.metaReminderTemplate, location);
  if (!metaTemplate.ok) return { ok: false, error: metaTemplate.error };
  const clinicorpRule = await readClinicorpReminderRule(formData, tenantId, previous.clinicorpReminderRule, location);
  if (!clinicorpRule.ok) return { ok: false, error: clinicorpRule.error };
  const qr = await readQrSettings(formData, tenantId, previous, form.data);
  if (!qr.ok) return qr;

  await saveScheduleConfig(tenantId, agent.id, {
    ...form.data,
    clinicorpQrEnabled: qr.enabled,
    ...(qr.clinicorpQrRiskAcceptance ? { clinicorpQrRiskAcceptance: qr.clinicorpQrRiskAcceptance } : {}),
    clinicorpReminderCategoryIds: qr.clinicorpReminderCategoryIds,
    ...(qr.enabled ? { clinicorpQrConsentAt: previous.clinicorpQrConsentAt ?? new Date().toISOString() } : {}),
    ...(read.weeklyAvailability !== undefined ? { weeklyAvailability: read.weeklyAvailability, breaks: [] } : {}),
    durations: form.durations,
    workdays: form.workdays,
    ...(metaTemplate.template ? { metaReminderTemplate: metaTemplate.template } : {}),
    ...(clinicorpRule.rule ? { clinicorpReminderRule: clinicorpRule.rule } : {}),
  });
  if (qr.newAcceptance) {
    await recordAudit({ event: "scheduling.qr_risk_accepted", tenantId,
      target: { type: "Agent", id: agent.id, label: agent.name },
      after: { clinicorpQrEnabled: true, clinicorpQrRiskAcceptance: qr.clinicorpQrRiskAcceptance },
      meta: { agentId: agent.id, provider: "evolution" },
    });
  }
  revalidateAgent(agent.id);
  revalidatePath("/agenda");
  return { ok: true, info: qr.newAcceptance ? "Termos registrados e confirmações pelo QR ativadas." : "Configurações de agendamento salvas." };
}

/**
 * Templates aprovados da Meta, para escolher o do lembrete de primeiro
 * contato. Buscado no clique, como os tipos do Clinicorp: a Graph API não
 * entra no carregamento da tela de agentes.
 */
export async function loadReminderTemplatesAction(): Promise<
  { ok: true; templates: BroadcastTemplate[] } | { ok: false; error: string }
> {
  const { tenantId } = await requirePermission("agentes:configurar");
  const connection = await getBroadcastConnection(tenantId);
  if (!connection) {
    return { ok: false, error: "Conecte o WhatsApp pela API oficial da Meta em Integrações para usar templates." };
  }
  try {
    const templates = await connection.provider.listBroadcastTemplates();
    if (!templates.length) {
      return { ok: false, error: "Nenhum template aprovado e compatível na Meta. Crie um em Disparos › Modelos de mensagem e aguarde a aprovação." };
    }
    return { ok: true, templates };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Não foi possível consultar os templates na Meta." };
  }
}

/**
 * Categorias de agendamento do Clinicorp, para preencher os NOMES das variações
 * de duração sem digitar um por um.
 *
 * Só os nomes: `/appointment/list_categories` devolve `id`, `Description` (ou `Category`) e
 * `Color` — **o Clinicorp não informa a duração de cada categoria** (o único
 * tempo que a API expõe é o `SlotTime` da clínica inteira, em
 * `/group/list_subscribers_clinics`). Por isso o minuto volta vazio e quem
 * conhece a clínica preenche: chutar a duração aqui seria a tela afirmando um
 * dado que ninguém informou, e o preço do chute é cadeira ocupada errado.
 *
 * Buscado sob demanda (no clique), não a cada render da tela de agentes — mesmo
 * motivo de `loadClinicorpProfessionalsAction`.
 */
export async function loadClinicorpDurationNamesAction(): Promise<
  { ok: true; names: string[] } | { ok: false; error: string }
> {
  const result = await loadClinicorpAppointmentTypeNames();
  return result.ok ? { ok: true, names: result.names.slice(0, MAX_DURATIONS) } : result;
}

/** Público de lembretes não tem o limite das variações de duração. */
export async function loadClinicorpReminderTypesAction(): Promise<
  { ok: true; names: string[] } | { ok: false; error: string }
> {
  return loadClinicorpAppointmentTypeNames();
}

export async function loadClinicorpReminderProfessionalsAction() {
  const { tenantId } = await requirePermission("agentes:configurar");
  return listClinicorpProfessionals(tenantId);
}

async function loadClinicorpAppointmentTypeNames(): Promise<
  { ok: true; names: string[] } | { ok: false; error: string }
> {
  const { tenantId } = await requirePermission("agentes:configurar");

  // Habilitado E conectado: a credencial continua salva com o calendário
  // desabilitado, e nesse caso a conta desligou a integração de propósito.
  const features = await getCalendarFeatures(tenantId);
  if (!features.clinicorpEnabled) {
    return { ok: false, error: "O Clinicorp está desabilitado. Habilite em Integrações › Calendários." };
  }

  const result = await listClinicorpCategories(tenantId);
  if (!result.ok) return { ok: false, error: result.error };

  // Nome repetido no Clinicorp não pode virar duas variações: `validateDurations`
  // recusaria o formulário inteiro depois, sem a pessoa entender por quê.
  const names: string[] = [];
  const seen = new Set<string>();
  for (const category of result.data) {
    const key = normalizeDurationLabel(category.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    names.push(category.name.slice(0, 60));
  }
  if (!names.length) return { ok: false, error: "Nenhuma categoria de agendamento cadastrada no Clinicorp." };
  return { ok: true, names };
}

export async function saveAgentRecess(
  agentId: string, revision: string | null, id: string | null, change: RecessChange,
): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent || agent.archived) return { ok: false, error: "Agente não encontrado." };
  const scope = { tenantId, agentId: agent.id, key: RECESSES_KEY };
  const [row, schedule] = await Promise.all([
    prisma.tenantAction.findFirst({ where: scope, select: { config: true } }),
    getScheduleConfig(agent.id, tenantId),
  ]);
  const book = row ? recessBook.parse(row.config) : null;
  const stale = { ok: false, error: "Os recessos mudaram. Atualize a página antes de salvar." };
  if ((book?.revision ?? null) !== revision) return stale;
  const result = changeRecess(book?.items ?? [], id, change, dayKeyInZone(new Date(), schedule.timezone));
  if ("error" in result) return { ok: false, error: result.error };
  if (change.action === "save" && change.fields.template) {
    const selected = result.items.find(item => id ? item.id === id : !book?.items.some(old => old.id === item.id))?.template;
    const catalog = await loadReminderTemplatesAction();
    if (!catalog.ok) return catalog;
    if (!selected || !catalog.templates.some(t => !t.mediaFormat && !t.buttons?.length && sameBroadcastTemplate(t, selected))) {
      return { ok: false, error: "O modelo mudou ou perdeu a aprovação. Recarregue os modelos da Meta." };
    }
  }
  const config = { revision: crypto.randomUUID(), items: result.items };
  // A revisão também entra no UPDATE para não perder uma criação simultânea.
  const saved = book
    ? await prisma.tenantAction.updateMany({
        where: { ...scope, config: { path: ["revision"], equals: book.revision } },
        data: { config, enabled: false },
      })
    : await prisma.tenantAction.createMany({ data: [{ ...scope, enabled: false, config }], skipDuplicates: true });
  if (!saved.count) return stale;
  revalidatePath(`/agentes/${agent.id}`);
  return { ok: true, info: change.action === "cancel" ? "Recesso cancelado." : "Recesso salvo." };
}
