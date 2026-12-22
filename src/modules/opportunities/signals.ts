import { logProtectedFailure } from "@/lib/protected-log";
import { prisma } from "@/lib/prisma";
import { AWAY_AFTER_DAYS } from "@/modules/contacts/overview";
import { pendingQuotes, type ValueQuote } from "@/modules/contacts/value";
import { displayName } from "@/lib/format";

/**
 * Transforma o que o Clinicorp já mostrou em oportunidades dos funis, sem
 * ninguém rodar nada: orçamento parado, falta sem remarcar e paciente sumido.
 * Cria no máximo uma por contato (a chave é o contato) e só onde ele ainda não
 * tem negócio aberto no funil, então rodar de novo não duplica nem mexe no que a
 * equipe já moveu.
 */
export const SIGNAL_PROVIDER = "sinal-clinicorp";
const DAY = 86_400_000;
const CHUNK = 500;

export type SignalKind = "quote" | "missed" | "away";
export type SignalRecord = ValueQuote & { kind: string; title: string };
export type Signal = { kind: SignalKind; funnel: "first_visit" | "reactivation"; column: "quote_sent" | "no_show" | "to_contact"; title: string; valueCents: number | null; at: Date };

/** O sinal mais forte de um contato, ou nenhum. Puro. */
export function signalFor(records: SignalRecord[], now = new Date()): Signal | null {
  const quotes = records.filter(({ kind }) => kind === "orcamento");
  const pending = pendingQuotes(quotes, now);
  if (pending.length) {
    const first = pending[0];
    const total = pending.reduce((sum, quote) => sum + (quote.valueCents ?? 0), 0);
    return { kind: "quote", funnel: "first_visit", column: "quote_sent", at: first.happenedAt, valueCents: total || null,
      title: first.patientName?.trim() ? `Orçamento · ${displayName(first.patientName.trim())}` : first.title || "Orçamento" };
  }
  const consultations = records.filter(({ kind }) => kind === "consulta");
  if (consultations.some(({ status, happenedAt }) => status === "marcada" && happenedAt > now)) return null;
  const done = consultations.filter(({ status }) => status === "realizada").map(({ happenedAt }) => +happenedAt);
  const lastDone = done.length ? Math.max(...done) : 0;
  const missed = consultations.filter(({ status, happenedAt }) => status === "faltou" && +happenedAt > lastDone && happenedAt <= now)
    .sort((a, b) => +b.happenedAt - +a.happenedAt)[0];
  if (missed) return { kind: "missed", funnel: "first_visit", column: "no_show", at: missed.happenedAt, valueCents: null, title: "Faltou na consulta" };
  // Só quem já veio (ou aprovou orçamento) pode estar "sumido"; cadastro sozinho não é paciente.
  const proof = Math.max(lastDone, ...quotes.filter(({ status }) => status === "aprovado").map(({ happenedAt }) => +happenedAt), 0);
  if (proof && +now - proof > AWAY_AFTER_DAYS * DAY) {
    return { kind: "away", funnel: "reactivation", column: "to_contact", at: new Date(proof), valueCents: null, title: "Paciente sem voltar" };
  }
  return null;
}

/** Cria as oportunidades que faltam na conta. Devolve quantas criou. */
export async function syncSignalOpportunities(tenantId: string, now = new Date()): Promise<number> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true, crmEnabled: true, funnelBoardEnabledAt: true } });
  if (!tenant || tenant.status !== "active" || !tenant.crmEnabled || !tenant.funnelBoardEnabledAt) return 0;

  const stages = await prisma.pipelineStage.findMany({
    where: { tenantId, archivedAt: null, systemKey: { in: ["quote_sent", "no_show", "to_contact"] }, pipeline: { key: { in: ["first_visit", "reactivation"] } } },
    select: { id: true, systemKey: true, pipeline: { select: { key: true } } },
  });
  const stageOf = (funnel: string, column: string) => stages.find((s) => s.systemKey === column && s.pipeline.key === funnel)?.id;

  const records = await prisma.clinicorpRecord.findMany({
    where: { tenantId, lead: { isTest: false, disqualifiedAt: null } },
    select: { leadId: true, kind: true, title: true, status: true, happenedAt: true, valueCents: true, patientName: true },
  });
  const byLead = new Map<string, SignalRecord[]>();
  for (const { leadId, ...record } of records) byLead.set(leadId, [...(byLead.get(leadId) ?? []), record]);

  const wanted = new Map<string, Signal>();
  for (const [leadId, list] of byLead) {
    const signal = signalFor(list, now);
    if (signal && stageOf(signal.funnel, signal.column)) wanted.set(leadId, signal);
  }
  if (!wanted.size) return 0;

  // Quem já tem negócio aberto no funil, ou já teve um sinal, fica como está.
  const busy = await prisma.opportunity.findMany({
    where: { tenantId, leadId: { in: [...wanted.keys()] }, OR: [{ externalProvider: SIGNAL_PROVIDER }, { stage: { outcome: "open" } }] },
    select: { leadId: true, externalProvider: true, stage: { select: { pipeline: { select: { key: true } } } } },
  });
  const blocked = new Set(busy.filter((o) => o.externalProvider === SIGNAL_PROVIDER).map((o) => o.leadId));
  for (const o of busy) {
    const signal = wanted.get(o.leadId);
    if (signal && o.stage.pipeline.key === signal.funnel) blocked.add(o.leadId);
  }

  const data = [...wanted].filter(([leadId]) => !blocked.has(leadId)).map(([leadId, signal]) => ({
    tenantId, leadId, stageId: stageOf(signal.funnel, signal.column)!, title: signal.title, valueCents: signal.valueCents,
    openedAt: signal.at, stageChangedAt: signal.at, source: "integration" as const, externalProvider: SIGNAL_PROVIDER, externalId: leadId,
  }));
  let created = 0;
  for (let start = 0; start < data.length; start += CHUNK) {
    created += (await prisma.opportunity.createMany({ data: data.slice(start, start + CHUNK), skipDuplicates: true })).count;
  }
  return created;
}

let lastScan = 0;
/** Varredura do worker: no máximo uma vez por hora, só contas com Clinicorp e funis ligados. */
export async function scanSignalOpportunities(now = new Date()): Promise<{ tenants: number; created: number }> {
  if (+now - lastScan < 3_600_000) return { tenants: 0, created: 0 };
  lastScan = +now;
  const tenants = await prisma.tenant.findMany({
    where: { status: "active", crmEnabled: true, funnelBoardEnabledAt: { not: null }, clinicorp: { isNot: null } },
    select: { id: true },
  });
  let created = 0;
  for (const { id } of tenants) {
    try { created += await syncSignalOpportunities(id, now); } catch { logProtectedFailure("[funis] sinais do Clinicorp não aplicados"); }
  }
  return { tenants: tenants.length, created };
}
