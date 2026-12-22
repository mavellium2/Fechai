import { requirePermission } from "@/lib/session";
import { getBroadcastConnection } from "@/modules/broadcasts/connection";
import { listClinicorpCategories, listClinicorpProfessionals } from "@/modules/scheduling/clinicorp";
import { parseClinicorpReminderRule, type ClinicorpReminderRule } from "@/modules/scheduling/clinicorp-reminder-rule";
import { normalizeDurationLabel, type ScheduleConfig } from "@/modules/scheduling/config";
import { parseMetaReminderTemplate, validateMetaReminderTemplate, type MetaReminderTemplate } from "@/modules/scheduling/meta-reminder";
import { createQrRiskAcceptance, validateQrRiskConsent } from "@/modules/scheduling/qr-risk-terms";
import { isEvolutionEnabled } from "@/modules/whatsapp/instances";
import { sameBroadcastTemplate, type BroadcastTemplate } from "@/modules/whatsapp/template";
import type { ScheduleFormData } from "./schedule-form";

/** Conferências dos lembretes que dependem da Meta, do Clinicorp ou da sessão. */

/**
 * O template da Meta escolhido para o lembrete de primeiro contato, conferido.
 *
 * Mesmo cuidado dos Disparos: o template congelado no formulário precisa
 * continuar aprovado e igual na Meta — senão a tela mostraria uma prévia que
 * não é o que sai, ou cada lembrete seria recusado. Só pergunta à Meta quando o
 * template mudou: os switches desta tela salvam sozinhos, e cada clique não
 * pode depender da Graph API responder.
 */
export async function readMetaReminderTemplate(
  formData: FormData,
  tenantId: string,
  current: MetaReminderTemplate | undefined,
  location: string,
): Promise<{ ok: true; template: MetaReminderTemplate | null } | { ok: false; error: string }> {
  const raw = String(formData.get("metaReminderTemplate") ?? "");
  if (!raw || raw === "null") return { ok: true, template: null };
  const template = (() => {
    try {
      return parseMetaReminderTemplate(JSON.parse(raw));
    } catch {
      return null;
    }
  })();
  if (!template) return { ok: false, error: "Template da Meta inválido. Carregue os templates e escolha de novo." };
  return confirmMetaReminderTemplate(tenantId, template, current, location);
}

async function confirmMetaReminderTemplate(
  tenantId: string,
  template: MetaReminderTemplate,
  current: MetaReminderTemplate | undefined,
  location: string,
): Promise<{ ok: true; template: MetaReminderTemplate } | { ok: false; error: string }> {
  const error = validateMetaReminderTemplate(template, { location });
  if (error) return { ok: false, error };
  if (current && sameBroadcastTemplate(current, template)) return { ok: true, template };

  const connection = await getBroadcastConnection(tenantId);
  if (!connection) {
    return { ok: false, error: "Conecte o WhatsApp pela API oficial da Meta em Integrações para usar um template." };
  }
  let templates: BroadcastTemplate[];
  try {
    templates = await connection.provider.listBroadcastTemplates();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Não foi possível consultar os templates na Meta." };
  }
  if (!templates.some((t) => sameBroadcastTemplate(t, template))) {
    return { ok: false, error: "Esse template não está mais aprovado na Meta, ou foi alterado. Carregue os templates e escolha de novo." };
  }
  return { ok: true, template };
}

export async function readClinicorpReminderRule(
  formData: FormData,
  tenantId: string,
  current: ClinicorpReminderRule | undefined,
  location: string,
): Promise<{ ok: true; rule?: ClinicorpReminderRule } | { ok: false; error: string }> {
  const raw = formData.get("clinicorpReminderRule");
  if (raw === null) return { ok: true, rule: current };
  if (raw === "") return { ok: true };
  let rule: ClinicorpReminderRule | undefined;
  try { rule = parseClinicorpReminderRule(JSON.parse(String(raw))); } catch { /* invalid form */ }
  if (!rule) return { ok: false, error: "Confira o dia, o horário, os tipos, os profissionais e a mensagem do lembrete do Clinicorp." };
  const currentIds = current?.professionals.map((p) => p.id);
  const ids = rule.professionals.map((p) => p.id);
  if (!current || (rule.enabled && !current.enabled) || JSON.stringify(currentIds) !== JSON.stringify(ids) ||
      JSON.stringify(current.categories) !== JSON.stringify(rule.categories)) {
    const [categories, professionals] = await Promise.all([listClinicorpCategories(tenantId), listClinicorpProfessionals(tenantId)]);
    if (!categories.ok || !professionals.ok) return { ok: false, error: "Não foi possível conferir os tipos e profissionais no Clinicorp." };
    const names = new Set(categories.data.map((c) => normalizeDurationLabel(c.name.slice(0, 60))));
    const availableIds = new Set(professionals.data.map((p) => p.id));
    if (!rule.categories.every((name) => names.has(normalizeDurationLabel(name))) || !ids.every((id) => availableIds.has(id))) {
      return { ok: false, error: "Selecione tipos e profissionais cadastrados no Clinicorp desta conta." };
    }
  }
  if (rule.metaTemplate) {
    const previousTemplate = rule.enabled && !current?.enabled ? undefined : current?.metaTemplate;
    const result = await confirmMetaReminderTemplate(tenantId, rule.metaTemplate, previousTemplate, location);
    if (!result.ok) return result;
  }
  return { ok: true, rule };
}

type QrSettings = Pick<ScheduleConfig, "clinicorpQrRiskAcceptance" | "clinicorpReminderCategoryIds"> & {
  ok: true;
  enabled: boolean;
  /** O aceite foi dado agora: precisa ir para a trilha. */
  newAcceptance: boolean;
};

/** Confirmação dos pacientes do Clinicorp pelo QR: aceite de risco, consentimento e categorias. */
export async function readQrSettings(
  formData: FormData, tenantId: string, previous: ScheduleConfig, data: ScheduleFormData,
): Promise<QrSettings | { ok: false; error: string }> {
  const enabled = formData.has("clinicorpQrEnabled") ? formData.get("clinicorpQrEnabled") === "true" : previous.clinicorpQrEnabled;
  let clinicorpQrRiskAcceptance = previous.clinicorpQrRiskAcceptance;
  let newAcceptance = false;
  if (!enabled) {
    return { ok: true, enabled: false, newAcceptance, clinicorpQrRiskAcceptance, clinicorpReminderCategoryIds: previous.clinicorpReminderCategoryIds };
  }
  // O bloqueio do admin vence a exceção: sem o QR liberado não há canal por
  // onde confirmar, e o aceite de risco seria registrado para nada.
  if (!previous.clinicorpQrEnabled && !(await isEvolutionEnabled(tenantId))) {
    return { ok: false, error: "O WhatsApp por QR foi desativado pelo administrador para esta conta." };
  }
  // POST forjado não ativa sem os termos e o nome atuais. O salvamento comum
  // mantém um aceite válido; reativar sempre exige um novo.
  if (!previous.clinicorpQrEnabled || formData.has("clinicorpQrRiskAccepted")) {
    const consent = validateQrRiskConsent(formData);
    if (!consent.ok) return consent;
    const { session } = await requirePermission("agentes:configurar");
    if (!session.user.id) return { ok: false, error: "Entre novamente para registrar o aceite." };
    clinicorpQrRiskAcceptance = createQrRiskAcceptance(consent.responsibleName, session.user.id);
    newAcceptance = true;
  }
  if (data.reminderAudience !== "selected_types" || !data.reminderTypes.length) {
    return { ok: false, error: "Para confirmar pacientes do Clinicorp pelo QR, escolha os tipos de consulta autorizados." };
  }
  if (formData.has("clinicorpQrEnabled") && formData.get("clinicorpQrConsent") !== "true") {
    return { ok: false, error: "Confirme que os pacientes dos tipos escolhidos autorizaram as confirmações pelo WhatsApp." };
  }
  const categories = await listClinicorpCategories(tenantId);
  if (!categories.ok) return { ok: false, error: "Não foi possível conferir as categorias no Clinicorp. Tente novamente." };
  const selected = new Set(data.reminderTypes.map(normalizeDurationLabel));
  const clinicorpReminderCategoryIds = categories.data.filter((c) => selected.has(normalizeDurationLabel(c.name))).map((c) => c.id);
  if (!clinicorpReminderCategoryIds.length) return { ok: false, error: "Escolha uma categoria existente no Clinicorp para as confirmações pelo QR." };
  return { ok: true, enabled, newAcceptance, clinicorpQrRiskAcceptance, clinicorpReminderCategoryIds };
}
