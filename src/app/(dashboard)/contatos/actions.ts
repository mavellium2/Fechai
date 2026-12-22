"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { payloadTooLarge } from "@/lib/rate-limit";
import { getOrCreatePanelContactConversation, messageAuthorOf, sendManualReply } from "@/modules/agent-engine/conversation";
import { isInstagramPhone, withinInstagramWindow } from "@/modules/instagram/identity";
import { recordAudit } from "@/modules/audit/log";
import { addNote, removeNote } from "@/modules/contacts/notes";
import { ADDRESS_KEYS } from "@/modules/contacts/address";
import { readPersonalForm } from "@/modules/contacts/personal";
import { saveContactInfo, savePersonalData } from "@/modules/contacts/personal-service";
import ExcelJS from "exceljs";
import { MAX_IMPORT_BYTES, readBroadcastFile } from "@/modules/broadcasts/import";
import { parseContactRows, type ContactImportPreview } from "@/modules/contacts/import";
import { editContactProfile, readContactProfileForm } from "@/modules/crm/contact-profile";
import { leadWhereForUnits, memberUnitScope } from "@/modules/units/units";

type Result = { ok: boolean; error?: string; info?: string };

const MESSAGE_LIMIT = 4096;

const messageSchema = z
  .string()
  .trim()
  .min(1, "Escreva a mensagem antes de enviar")
  .max(MESSAGE_LIMIT, `Mensagem muito longa (máx. ${MESSAGE_LIMIT} caracteres)`);

const phoneSchema = z
  .string()
  .trim()
  .min(1, "Informe o telefone do contato");

/** Normaliza para E.164 (55 + DDD + número). Aceita formato livre do Brasil. */
function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 13) return null;
  if (!/^[1-9]/.test(digits)) return null;
  return digits.length <= 11 ? `55${digits}` : digits;
}

function revalidateContatos() {
  revalidatePath("/contatos");
  revalidatePath("/contatos/[id]", "page");
  revalidatePath("/conversas");
  revalidatePath("/inicio");
}

/**
 * Envia uma mensagem para o WhatsApp de um contato da conta. Usa o mesmo
 * núcleo de `/conversas` (`sendManualReply`): grava com `sentBy: "human"` e
 * pausa o agente nesta conversa, para ele não responder por cima depois.
 */
export async function sendMessageToContact(leadId: string, text: string): Promise<Result> {
  const { tenantId, session, member } = await requirePermission("conversas:atender");
  const parsed = messageSchema.safeParse(text);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };

  const scope = await memberUnitScope(tenantId, member);
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, tenantId, ...(scope && leadWhereForUnits(scope)) },
    select: { phone: true, isTest: true },
  });
  if (!lead) return { ok: false, error: "Contato não encontrado." };
  // `isTest` em vez do telefone literal: o sandbox agora tem um por agente.
  // Aqui (diferente de /conversas) recusa de propósito: quem manda mensagem
  // pela tela de Contatos espera que ela chegue a um WhatsApp de verdade.
  if (lead.isTest) {
    return { ok: false, error: "Este contato é do chat de teste — envie para um WhatsApp real." };
  }

  // Instagram: `ig:<IGSID>` não é telefone, então não passa pela resolução de
  // número do WhatsApp. A conversa já existe (o contato escreveu primeiro) e o
  // roteamento pelo Direct, com a janela de 24 h, é do `sendManualReply`.
  let conversationId: string;
  if (isInstagramPhone(lead.phone)) {
    const conversation = await prisma.conversation.findFirst({
      where: { tenantId, leadId, isTest: false }, select: { id: true, lastInboundAt: true },
    });
    if (!conversation) return { ok: false, error: "Este contato ainda não escreveu pelo Instagram." };
    if (!withinInstagramWindow(conversation.lastInboundAt)) {
      return { ok: false, error: "Passaram mais de 24 horas desde a última mensagem do contato. O Instagram só permite responder dentro desse prazo." };
    }
    conversationId = conversation.id;
  } else {
    const contact = await getOrCreatePanelContactConversation({ tenantId, phone: lead.phone, scope, leadId });
    if (!contact) return { ok: false, error: "Contato não encontrado." };
    conversationId = contact.conversation.id;
  }

  const res = await sendManualReply(tenantId, conversationId, parsed.data, {
    actorUserId: session?.user.id,
    author: messageAuthorOf(member),
    contactScope: scope ?? undefined,
  });
  if (!res.ok) return res;

  revalidateContatos();
  return { ok: true, info: "Mensagem enviada." };
}

/**
 * Cadastra um contato novo (nome + telefone). Se o número já existir na conta,
 * devolve o contato existente em vez de duplicar (mesma regra do webhook).
 */
export async function addContact(_prev: Result | null, formData: FormData): Promise<Result & { id?: string }> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const { tenantId, member } = await requirePermission("conversas:atender");

  const rawPhone = phoneSchema.safeParse(formData.get("phone"));
  if (!rawPhone.success) return { ok: false, error: rawPhone.error.issues[0]?.message };

  const phone = normalizePhone(rawPhone.data);
  if (!phone) {
    return { ok: false, error: "Telefone inválido. Use DDD + número (ex.: 11 99999-9999)." };
  }

  const personal = readPersonalForm(formData);
  if ("error" in personal) return { ok: false, error: personal.error };

  const scope = await memberUnitScope(tenantId, member);
  if (scope?.ids && !scope.ids.includes(scope.primaryId)) {
    return { ok: false, error: "O cadastro manual de contatos está disponível para a unidade principal." };
  }
  const contact = await getOrCreatePanelContactConversation({ tenantId, phone, name: personal.name, scope });
  if (!contact) return { ok: false, error: "Não foi possível adicionar este contato." };
  const { lead, existed } = contact;

  // Só o cadastro novo vira evento: reabrir a conversa de um contato que já
  // existia não é uma alteração, e registrá-la encheria a trilha de linhas
  // que não dizem nada.
  if (!existed) {
    // Nome digitado pela equipe fica travado, como na edição.
    await prisma.lead.update({ where: { id: lead.id, tenantId }, data: { nameEditedAt: new Date() } });
    await savePersonalData(tenantId, lead.id, personal.data, ADDRESS_KEYS.some((key) => personal.data[key]));
    await recordAudit({
      event: "lead.created",
      target: { type: "Lead", id: lead.id, label: lead.name ?? phone },
      after: { name: lead.name, phone, status: lead.status },
    });
  }

  revalidateContatos();
  return { ok: true, id: lead.id, info: existed ? "Este número já está na sua lista." : `Contato ${lead.name ?? ""} adicionado.` };
}

type ImportAccess = { tenantId: string; scope: Awaited<ReturnType<typeof memberUnitScope>> };

/** Mesma regra do cadastro manual: planilha entra na unidade principal. */
async function requireImportAccess(): Promise<ImportAccess | { error: string }> {
  const { tenantId, member } = await requirePermission("conversas:atender");
  const scope = await memberUnitScope(tenantId, member);
  if (scope?.ids && !scope.ids.includes(scope.primaryId)) {
    return { error: "A importação de contatos está disponível para a unidade principal." };
  }
  return { tenantId, scope };
}

async function readContactFile(formData: FormData): Promise<{ preview: ContactImportPreview } | { error: string }> {
  const tooLarge = payloadTooLarge(formData, MAX_IMPORT_BYTES + 4096);
  if (tooLarge) return { error: tooLarge };
  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "Selecione um arquivo." };
  try {
    return { preview: parseContactRows(await readBroadcastFile(file)) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Arquivo inválido." };
  }
}

/** Lê a planilha e mostra o que seria importado, sem gravar nada. */
export async function previewContactImport(formData: FormData): Promise<{ ok: true; preview: ContactImportPreview } | { ok: false; error: string }> {
  const access = await requireImportAccess();
  if ("error" in access) return { ok: false, error: access.error };
  const read = await readContactFile(formData);
  return "error" in read ? { ok: false, error: read.error } : { ok: true, preview: read.preview };
}

export type ContactImportSummary = { created: number; existing: number; failed: { row: number; error: string }[] };

/**
 * Cadastra os contatos da planilha. Cada linha segue a regra de `addContact`:
 * número que já existe na conta não é duplicado nem tem o nome alterado.
 */
export async function importContacts(formData: FormData): Promise<{ ok: true; summary: ContactImportSummary; invalid: number } | { ok: false; error: string }> {
  const access = await requireImportAccess();
  if ("error" in access) return { ok: false, error: access.error };
  const read = await readContactFile(formData);
  if ("error" in read) return { ok: false, error: read.error };

  const summary: ContactImportSummary = { created: 0, existing: 0, failed: [] };
  for (const { row, name, phone } of read.preview.contacts) {
    try {
      const contact = await getOrCreatePanelContactConversation({ tenantId: access.tenantId, phone, name, scope: access.scope });
      if (!contact) { summary.failed.push({ row, error: "Não foi possível adicionar este contato." }); continue; }
      if (contact.existed) { summary.existing++; continue; }
      await prisma.lead.update({ where: { id: contact.lead.id, tenantId: access.tenantId }, data: { nameEditedAt: new Date() } });
      await recordAudit({
        event: "lead.created",
        target: { type: "Lead", id: contact.lead.id, label: contact.lead.name ?? phone },
        after: { name: contact.lead.name, phone, status: contact.lead.status, via: "planilha" },
      });
      summary.created++;
    } catch {
      summary.failed.push({ row, error: "Falha ao gravar este contato." });
    }
  }
  revalidateContatos();
  revalidatePath("/crm");
  return { ok: true, summary, invalid: read.preview.issues.length };
}

/** Modelo .xlsx com as colunas certas, em base64 para baixar no navegador. */
export async function downloadContactExample(): Promise<string> {
  await requirePermission("conversas:atender");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Contatos");
  sheet.addRow(["nome", "telefone"]);
  sheet.addRow(["Ana Souza", "(11) 98765-4321"]);
  sheet.getColumn(2).numFmt = "@";
  sheet.getColumn(1).width = 30;
  sheet.getColumn(2).width = 20;
  return Buffer.from(await workbook.xlsx.writeBuffer()).toString("base64");
}

/** O formulário "Informações" da página do contato: nome, sobrenome, nascimento, sexo, endereço e variáveis. */
export async function saveContactInformation(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };
  const { tenantId, session, member } = await requirePermission("conversas:atender");
  const leadId = formData.get("leadId");
  if (typeof leadId !== "string" || !leadId) return { ok: false, error: "Contato não encontrado." };
  const scope = await memberUnitScope(tenantId, member);
  const result = await saveContactInfo({ tenantId, leadId, scope, form: formData, actorUserId: session?.user.id });
  if (result.status === "invalid") return { ok: false, error: result.error };
  if (result.status === "unavailable") return { ok: false, error: "Contato não encontrado." };
  revalidateContatos();
  revalidatePath("/crm");
  return { ok: true, info: result.changed ? "Informações do contato salvas." : "Nada mudou nas informações." };
}

/**
 * Edita os dados que valem para o contato (nome e variáveis do agente). O
 * original do WhatsApp (nome do perfil e telefone) não muda; ver
 * `modules/crm/contact-profile.ts`.
 */
export async function saveContactProfile(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };
  const { tenantId, session, member } = await requirePermission("conversas:atender");
  const leadId = formData.get("leadId");
  if (typeof leadId !== "string" || !leadId) return { ok: false, error: "Contato não encontrado." };
  const profile = readContactProfileForm(formData);
  if ("error" in profile) return { ok: false, error: profile.error };
  const scope = await memberUnitScope(tenantId, member);
  const result = await editContactProfile({ tenantId, leadId, profile, via: "contatos", actorUserId: session?.user.id, contactScope: scope });
  if (result.status === "unavailable") return { ok: false, error: "Contato não encontrado." };
  revalidateContatos();
  revalidatePath("/crm");
  return { ok: true, info: result.fields.length ? "Dados do contato salvos." : "Nada mudou nos dados do contato." };
}

/** Anotação da equipe no histórico do contato. */
export async function addContactNote(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };
  const { tenantId, session, member } = await requirePermission("conversas:atender");
  const leadId = formData.get("leadId");
  if (typeof leadId !== "string" || !leadId) return { ok: false, error: "Contato não encontrado." };
  const scope = await memberUnitScope(tenantId, member);
  const user = session?.user.id
    ? await prisma.user.findFirst({ where: { id: session.user.id, tenantId }, select: { id: true, name: true, email: true } })
    : null;
  const result = await addNote({
    tenantId, leadId, scope, text: String(formData.get("text") ?? ""), patientName: String(formData.get("patientName") ?? ""),
    author: { userId: user?.id, label: user?.name?.trim() || user?.email || "Equipe" },
  });
  if (!result.ok) return result;
  revalidatePath("/contatos/[id]", "page");
  return { ok: true, info: "Anotação salva." };
}

export async function removeContactNote(leadId: string, noteId: string): Promise<Result> {
  const { tenantId, member } = await requirePermission("conversas:atender");
  const scope = await memberUnitScope(tenantId, member);
  const contact = await removeNote({ tenantId, leadId, noteId, scope });
  if (!contact) return { ok: false, error: "Anotação não encontrada." };
  // O texto não vai para a auditoria: pode ter dado da pessoa atendida.
  await recordAudit({ event: "lead.note_removed", target: { type: "Lead", id: contact.id, label: contact.name ?? contact.phone } });
  revalidatePath("/contatos/[id]", "page");
  return { ok: true, info: "Anotação apagada." };
}
