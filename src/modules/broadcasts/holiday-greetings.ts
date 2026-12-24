/**
 * Mensagem de data comemorativa: cria o modelo na Meta, escolhe os contatos e
 * agenda, tudo de uma vez. O envio é um disparo comum — fila, pausa, bloqueio e
 * recibos são os do `worker.ts`. Se a Meta não tiver aprovado o modelo na hora,
 * o worker pausa o disparo e nada sai.
 */
import { prisma } from "@/lib/prisma";
import { NOT_INSTAGRAM_PHONE } from "@/lib/contact-channel";
import { canonicalPhone } from "@/modules/whatsapp/blocklist";
import { blockedCanonicalPhones } from "@/modules/whatsapp/contact-suppression";
import { sameButtons } from "@/modules/whatsapp/template-buttons";
import { templatePayload, type ManagedTemplate } from "@/modules/whatsapp/template-draft";
import type { BroadcastTemplate } from "@/modules/whatsapp/template";
import type { BroadcastConnection } from "./connection";
import { MAX_RECIPIENTS } from "./contacts";
import { parseBroadcastRows, type ImportedRecipient } from "./import";
import { recentlyContacted } from "./recent";
import { nextBroadcastTime } from "./schedule";
import { recordTemplateCreated } from "./template-log";
import {
  HOLIDAY_BUTTONS,
  HOLIDAY_TIMEZONE,
  holidayBody,
  holidayCampaignPrefix,
  nextHolidayDate,
  cleanSignature,
  SIGNATURE_LIMIT,
  resolveHolidaySend,
  type Holiday,
} from "./holidays";

/** Teto por data; acima disso, a conta usa os Disparos comuns. */
export const MAX_HOLIDAY_CONTACTS = 5000;

export type HolidayContact = { phone: string; name: string | null };

/**
 * Quem pode receber: contato que já escreveu para a empresa, não pediu para
 * parar, não está bloqueado e não foi desqualificado. Telefone que a Meta não
 * aceita fica de fora.
 */
export async function holidayAudience(tenantId: string): Promise<HolidayContact[]> {
  const leads = await prisma.lead.findMany({
    where: {
      tenantId,
      isTest: false,
      phone: NOT_INSTAGRAM_PHONE,
      optOutAt: null,
      disqualifiedAt: null,
      conversation: { is: { tenantId, messages: { some: { role: "user" } } } },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: MAX_HOLIDAY_CONTACTS + 1,
    select: { phone: true, name: true, conversation: { select: { followUpReason: true } } },
  });
  if (leads.length > MAX_HOLIDAY_CONTACTS)
    throw new Error(`Esta conta tem mais de ${MAX_HOLIDAY_CONTACTS} contatos. Use um disparo comum.`);
  const blocked = await blockedCanonicalPhones(prisma, tenantId, leads.map((l) => l.phone));
  return leads
    .filter((l) => l.conversation?.followUpReason !== "stop" && !blocked.has(canonicalPhone(l.phone)))
    .map((l) => ({ phone: l.phone, name: l.name?.trim().slice(0, 120) || null }));
}

/** Contatos validados pela mesma regra do arquivo, sem repetir o mesmo celular. */
function recipientsFor(contacts: HolidayContact[], template: BroadcastTemplate): ImportedRecipient[] {
  const seen = new Set<string>();
  const unique = contacts.filter((c) => {
    const key = canonicalPhone(c.phone);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const result: ImportedRecipient[] = [];
  for (let i = 0; i < unique.length; i += MAX_RECIPIENTS) {
    const rows = unique
      .slice(i, i + MAX_RECIPIENTS)
      .map((c, j) => ({ row: i + j + 1, value: { telefone: c.phone, nome: c.name ?? "" } }));
    result.push(...parseBroadcastRows(rows, template).recipients);
  }
  return result;
}

function toTemplate(id: string, name: string, body: string): BroadcastTemplate {
  return {
    id, name, language: "pt_BR", body, header: "", footer: "", parameterCount: 0, buttons: HOLIDAY_BUTTONS,
  };
}

const usable = (t: ManagedTemplate, body: string) =>
  ["APPROVED", "PENDING"].includes(t.status) &&
  t.language === "pt_BR" &&
  t.body === body &&
  !t.header &&
  !t.headerMedia &&
  !t.footer &&
  sameButtons(t.buttons, HOLIDAY_BUTTONS);

/** Reaproveita o modelo igual já enviado; senão cria outro com nome livre. */
async function ensureTemplate(
  tenantId: string,
  connection: BroadcastConnection,
  holiday: Holiday,
  body: string,
): Promise<BroadcastTemplate> {
  const existing = await connection.provider.listManagedTemplates();
  const same = existing.find((t) => usable(t, body));
  if (same) return toTemplate(same.id, same.name, body);
  const taken = new Set(existing.map((t) => t.name));
  let name: string = holiday.template;
  for (let n = 2; taken.has(name); n++) name = `${holiday.template}_v${n}`;
  const created = await connection.provider.createMessageTemplate(
    templatePayload({
      name, category: "MARKETING", header: "", headerMedia: null, headerHandle: "",
      body, footer: "", buttons: HOLIDAY_BUTTONS, examples: [],
    }),
  );
  await recordTemplateCreated(tenantId, created.id, name);
  return toTemplate(created.id, name, body);
}

export type HolidayCampaign = {
  id: string;
  status: string;
  error: string | null;
  contacts: number;
  templateId: string;
  /** Dia e horário marcados do envio. */
  scheduledAt: Date | null;
};

/** Os disparos ativos da próxima ocorrência; cancelado não conta. */
export async function holidayCampaigns(tenantId: string, holiday: Holiday, now = new Date()) {
  const { year } = nextHolidayDate(holiday, now);
  const rows = await prisma.broadcastCampaign.findMany({
    where: { tenantId, id: { startsWith: holidayCampaignPrefix(tenantId, holiday, year) } },
    orderBy: { id: "asc" },
    select: {
      id: true, status: true, error: true, template: true, scheduledAt: true,
      _count: { select: { recipients: { where: { isTest: false } } } },
    },
  });
  const active: HolidayCampaign[] = rows
    .filter((r) => r.status !== "cancelled")
    .map((r) => ({
      id: r.id,
      status: r.status,
      error: r.error,
      contacts: r._count.recipients,
      templateId: (r.template as BroadcastTemplate).id,
      scheduledAt: r.scheduledAt,
    }));
  return { active, total: rows.length };
}

/** Sugestão de assinatura: o nome da conta, no limite da mensagem. */
export async function defaultHolidaySignature(tenantId: string): Promise<string> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
  return cleanSignature(tenant?.name).slice(0, SIGNATURE_LIMIT);
}

export async function holidayPreview(tenantId: string) {
  const contacts = await holidayAudience(tenantId);
  const recipients = recipientsFor(contacts, toTemplate("previa", "previa", "previa"));
  const recent = await recentlyContacted(tenantId, recipients.map((r) => r.phone));
  return {
    contacts: recipients.map(({ phone, name }) => ({ phone, name })),
    recent: recent.length,
  };
}

/** Cria e agenda. Só recebe quem estava na lista revisada e ainda pode receber. */
export async function scheduleHoliday(input: {
  tenantId: string;
  userId: string;
  label: string;
  tenantConnection: BroadcastConnection;
  holiday: Holiday;
  signature: string;
  phones: string[];
  /** Ano Novo: dia (28 a 31/12) e horário "HH:MM"; sem eles, vale o padrão. */
  sendDay?: number;
  sendTime?: string;
  now?: Date;
}): Promise<{ ok: true; contacts: number } | { ok: false; error: string }> {
  const { tenantId, tenantConnection: connection, holiday, now = new Date() } = input;
  const chosen = resolveHolidaySend(holiday, { day: input.sendDay, time: input.sendTime }, now);
  if (!chosen.ok) return chosen;
  const current = await holidayCampaigns(tenantId, holiday, now);
  if (current.active.length) return { ok: false, error: `A mensagem de ${holiday.label} já está ativa.` };

  const reviewed = new Set(input.phones);
  const eligible = recipientsFor(await holidayAudience(tenantId), toTemplate("previa", "previa", "previa"))
    .filter((r) => reviewed.has(r.phone));
  if (!eligible.length) return { ok: false, error: "Escolha pelo menos um contato que possa receber." };

  const template = await ensureTemplate(tenantId, connection, holiday, holidayBody(holiday, input.signature));
  const recipients = recipientsFor(eligible, template);
  const { year } = nextHolidayDate(holiday, now);
  const schedule = { ...chosen.send, timezone: HOLIDAY_TIMEZONE };
  const prefix = `${holidayCampaignPrefix(tenantId, holiday, year)}${current.total + 1}`;
  const parts = Math.ceil(recipients.length / MAX_RECIPIENTS);
  // Os ids são únicos: um segundo clique simultâneo falha aqui e não duplica nada.
  await prisma.$transaction(
    Array.from({ length: parts }, (_, i) =>
      prisma.broadcastCampaign.create({
        data: {
          id: `${prefix}-${i + 1}`,
          tenantId,
          name: `${holiday.label} ${year}${parts > 1 ? ` (${i + 1} de ${parts})` : ""}`,
          status: "queued",
          phoneNumberId: connection.phoneNumberId,
          template,
          confirmedAt: now,
          confirmedBy: input.userId,
          confirmedByLabel: input.label,
          consentVersion: "whatsapp-opt-in-v1",
          ...schedule,
          nextAttemptAt: nextBroadcastTime(schedule, now),
          recipients: {
            createMany: { data: recipients.slice(i * MAX_RECIPIENTS, (i + 1) * MAX_RECIPIENTS) },
          },
        },
      }),
    ),
  );
  return { ok: true, contacts: recipients.length };
}
