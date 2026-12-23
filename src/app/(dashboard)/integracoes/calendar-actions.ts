"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { payloadTooLarge } from "@/lib/rate-limit";
import { unitsOfMember } from "@/modules/units/units";
import { CALENDAR_FEATURE_FIELDS, getCalendarFeatures, setCalendarFeature, type CalendarFeatureKey } from "@/modules/scheduling/features";
import { disconnectGoogleCalendar } from "@/modules/scheduling/google";
import {
  disconnectClinicorp,
  listClinicorpCategories,
  listClinicorpProfessionals,
  saveClinicorpCredentials,
  verifyClinicorpCredentials,
  testClinicorpConnection,
} from "@/modules/scheduling/clinicorp";
import { isEncryptionConfigured } from "@/lib/crypto";
import { recordAudit, recordChange } from "@/modules/audit/log";
import type { WhatsappControlResult } from "./whatsapp-access";

/**
 * Habilita ou desabilita um calendário.
 *
 * Só a decisão "quero usar isso": as credenciais e a configuração ficam na
 * /agenda, e desabilitar aqui **não** as apaga (isso é desconectar, lá). Quem
 * desliga por uma semana reencontra tudo ao religar.
 */
export async function setCalendarFeatureAction(
  key: CalendarFeatureKey,
  enabled: boolean,
): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");

  const before = await prisma.calendarFeatures.findUnique({
    where: { tenantId },
    select: { id: true, googleEnabled: true, clinicorpEnabled: true, icloudEnabled: true },
  });

  await setCalendarFeature(tenantId, key, enabled);

  const field = CALENDAR_FEATURE_FIELDS[key];
  const saved = await prisma.calendarFeatures.findUnique({
    where: { tenantId },
    select: { id: true },
  });

  await recordChange({
    event: "integration.toggled",
    target: { type: "CalendarFeatures", id: saved?.id ?? tenantId, label: `Calendário · ${key}` },
    before: { [field]: before?.[field] ?? false },
    after: { [field]: enabled },
    meta: { calendario: key },
  });

  revalidatePath("/integracoes", "layout");
  revalidatePath("/agenda");
  return {
    ok: true,
    info: enabled ? "Calendário habilitado. Configure na Agenda." : "Calendário desabilitado.",
  };
}

// --- Calendários: Google e Clinicorp --------------------------------------

/** Desliga o espelhamento sem desfazer a autorização do Google. */
export async function setGoogleSyncEnabled(enabled: boolean): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const { count } = await prisma.calendarIntegration.updateMany({
    where: { tenantId },
    data: { syncEnabled: enabled },
  });
  if (count === 0) return { ok: false, error: "Google Agenda não está conectado." };
  revalidatePath("/integracoes", "layout");
  revalidatePath("/agenda");
  return { ok: true };
}

export async function disconnectGoogleAction(): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  await disconnectGoogleCalendar(tenantId);

  // Desconectar apaga os tokens do OAuth: reconectar exige o consentimento do
  // cliente de novo, e nenhum campo guardado desfaz isso. Fato, não estado.
  await recordAudit({
    event: "integration.removed",
    target: { type: "CalendarIntegration", id: tenantId, label: "Google Agenda" },
  });

  revalidatePath("/integracoes", "layout");
  revalidatePath("/agenda");
  return { ok: true, info: "Google Agenda desconectado." };
}

// --- Clinicorp ------------------------------------------------------------

const clinicorpSchema = z.object({
  apiUser: z.string().trim().min(1, "Informe o usuário da API"),
  apiToken: z.string().trim().min(1, "Informe o token da API"),
  subscriberId: z.string().trim().min(1, "Informe o id do assinante"),
});

/**
 * Conecta a conta ao Clinicorp.
 *
 * As credenciais só são gravadas depois de a API aceitá-las: colar um token
 * errado e só descobrir dias depois, quando um agendamento não chegou na
 * clínica, seria o pior jeito de errar. A mesma chamada devolve as clínicas do
 * assinante, e quando só existe uma ela já fica escolhida — a maioria das
 * contas não é franquia e não deveria ter que escolher nada.
 */
export async function connectClinicorpAction(
  _prev: WhatsappControlResult | null,
  formData: FormData,
): Promise<WhatsappControlResult> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const parsed = clinicorpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }

  // Sem chave de criptografia não se guarda credencial de cliente em texto
  // claro: recusa com uma mensagem útil em vez de deixar `encryptSecret` lançar.
  if (!isEncryptionConfigured()) {
    return {
      ok: false,
      error: "Integração indisponível nesta instalação — falta a chave de criptografia no servidor.",
    };
  }

  const check = await verifyClinicorpCredentials(parsed.data);
  if (!check.ok) return { ok: false, error: check.error };

  // Uma clínica só: já fica escolhida. A maioria das contas não é franquia e não
  // deveria ter que escolher nada.
  const onlyBusiness = check.businesses.length === 1 ? check.businesses[0].id : null;

  await saveClinicorpCredentials(tenantId, parsed.data, { businessId: onlyBusiness });

  // A credencial em si NUNCA entra no log — nem cifrada. O que a trilha
  // registra é que a conta passou a ter uma integração ativa e para qual
  // clínica, que é o que responde "por que os agendamentos foram para lá?".
  await recordAudit({
    event: "integration.saved",
    target: { type: "ClinicorpIntegration", id: tenantId, label: "Clinicorp" },
    after: { businessId: onlyBusiness, clinicas: check.businesses.length },
  });

  revalidatePath("/integracoes", "layout");
  revalidatePath("/agenda");
  return { ok: true, info: "Clinicorp conectado." };
}

const clinicorpSettingsSchema = z.object({
  businessId: z.string().trim().regex(/^\d+$/, "Escolha a clínica que receberá os horários."),
  dentistId: z.string().trim().regex(/^\d*$/, "Profissional inválido."),
  categoryDescription: z.string().trim().max(120),
});

export async function saveClinicorpSettingsAction(
  _prev: WhatsappControlResult | null,
  formData: FormData,
): Promise<WhatsappControlResult> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const parsed = clinicorpSettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }

  if (parsed.data.categoryDescription) {
    const categories = await listClinicorpCategories(tenantId);
    if (!categories.ok) return { ok: false, error: categories.error };
    if (categories.data.filter((c) => c.name === parsed.data.categoryDescription).length !== 1) {
      return { ok: false, error: "Escolha uma categoria existente com nome único no Clinicorp." };
    }
  }

  const { count } = await prisma.clinicorpIntegration.updateMany({
    where: { tenantId },
    data: {
      businessId: parsed.data.businessId || null,
      dentistId: parsed.data.dentistId || null,
      categoryDescription: parsed.data.categoryDescription || null,
    },
  });
  if (count === 0) return { ok: false, error: "Clinicorp não está conectado." };

  revalidatePath("/integracoes", "layout");
  revalidatePath("/agenda");
  return { ok: true, info: "Preferências salvas." };
}

/** Espelhar novos horários e ler a agenda de lá são dois botões separados. */
export async function setClinicorpToggle(
  field: "syncEnabled" | "checkAvailability",
  enabled: boolean,
): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const { count } = await prisma.clinicorpIntegration.updateMany({
    where: { tenantId },
    data: { [field]: enabled },
  });
  if (count === 0) return { ok: false, error: "Clinicorp não está conectado." };
  revalidatePath("/integracoes", "layout");
  revalidatePath("/agenda");
  return { ok: true };
}

export async function disconnectClinicorpAction(): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  await disconnectClinicorp(tenantId);

  await recordAudit({
    event: "integration.removed",
    target: { type: "ClinicorpIntegration", id: tenantId, label: "Clinicorp" },
  });

  revalidatePath("/integracoes", "layout");
  revalidatePath("/agenda");
  return { ok: true, info: "Clinicorp desconectado." };
}

/** Profissionais para o seletor — buscado sob demanda, não a cada render. */
export async function loadClinicorpProfessionalsAction() {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  return listClinicorpProfessionals(tenantId);
}

export async function loadClinicorpCategoriesAction() {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  return listClinicorpCategories(tenantId);
}

export async function rereadClinicorpHistoryAction(): Promise<WhatsappControlResult> {
  const { tenantId, member } = await requirePermission("integracoes:gerenciar");
  if (await unitsOfMember(tenantId, member.userId, member.teamRole) || !(await getCalendarFeatures(tenantId)).clinicorpEnabled)
    return { ok: false, error: "A importação exige acesso à conta inteira e Clinicorp ativo." };
  // Preserva a leitura diária e o intervalo de segurança entre lotes.
  const { count } = await prisma.clinicorpIntegration.updateMany({
    where: { tenantId, patientsFullAt: { not: null }, historyDoneAt: { not: null },
      tenant: { status: "active", patients: { none: { tenantId, externalProvider: "clinicorp", detailsAt: null, lead: { tenantId, isTest: false } } } } },
    data: { historyBirthMonth: 0, historyBefore: null, historyEmptyWindows: 0, historyDoneAt: null },
  });
  if (!count) return { ok: false, error: "A leitura já está em andamento ou a conexão foi removida." };
  revalidatePath("/integracoes", "layout");
  revalidatePath("/contatos");
  return { ok: true, info: "Releitura agendada." };
}

export async function testClinicorpConnectionAction(): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const result = await testClinicorpConnection(tenantId);
  revalidatePath("/integracoes", "layout");
  revalidatePath("/agenda");
  return result.ok ? { ok: true, info: result.data } : { ok: false, error: result.error };
}
