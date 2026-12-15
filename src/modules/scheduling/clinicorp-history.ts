/**
 * Traz o resto do Clinicorp em passos pequenos, no worker: os aniversariantes
 * (o cadastro), depois a agenda e os orçamentos antigos, 30 dias por passo, e
 * por fim nascimento, e-mail e CPF de cada paciente. O cursor fica no banco,
 * então reiniciar ou falhar não recomeça do zero. O ritmo é o de
 * `clinicorp-pace.ts`. Só lê lá e nunca envia mensagem.
 */
import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { listClinicorpAgenda, listClinicorpEstimates, listClinicorpRegistered, type ClinicorpAgendaItem } from "./clinicorp";
import { cooldownMs, failurePauseMs } from "./clinicorp-pace";
import { completePatient, savePatients, savePeople } from "./clinicorp-patients";
import { mergePeople } from "./clinicorp-people";
import { mergeClinicorpHistory, resolveRegisteredPatients } from "./clinicorp-history-merge";

const DAY = 86_400_000;
const WINDOW = 30;
/** Um ano seguido sem nada: a clínica ainda não usava o sistema. */
export const EMPTY_WINDOWS_TO_STOP = 12;
const OLDEST_YEARS = 15;
const PATIENTS_PER_STEP = 5;
/** A agenda são três leituras e os orçamentos, uma. */
const CALLS_PER_WINDOW = 4;
const TIME_ZONE = "America/Sao_Paulo";

const dayKey = (time: number) => new Date(time).toISOString().slice(0, 10);

const stateSelect = { patientsFullAt: true, historyBirthMonth: true, historyBefore: true, historyEmptyWindows: true, historyDoneAt: true } as const;

type Step = { ok: true; done: boolean; calls: number; read: string } | { ok: false; error: string };

/** Um passo de uma conta. `done`: não há mais o que ler. */
export async function importHistoryStep(tenantId: string, now = new Date()): Promise<Step> {
  const state = await prisma.clinicorpIntegration.findUnique({ where: { tenantId }, select: stateSelect });
  // A leitura recente vem primeiro; o histórico continua de onde ela parou.
  if (!state?.patientsFullAt) return { ok: true, done: true, calls: 0, read: "nada a ler" };

  if (state.historyBirthMonth < 12) {
    const month = state.historyBirthMonth + 1;
    const people = await listClinicorpRegistered(tenantId, now, month);
    if (!people.ok) return { ok: false, error: people.error };
    // Cadastro sem movimento vira contato, não paciente.
    const registered = await resolveRegisteredPatients(tenantId, people.data);
    await savePeople(tenantId, mergePeople({ registered, agenda: [], estimates: [] }, now), now);
    const saved = await savePatients(tenantId, registered);
    // Agora os códigos dos pacientes estão disponíveis para recuperar também
    // registros sem telefone do primeiro ano, antes de recuar aos anos antigos.
    await prisma.clinicorpIntegration.updateMany({ where: { tenantId }, data: {
      historyBirthMonth: month,
      ...(month === 12 && { historyBefore: dayKey(now.getTime() + DAY) }),
    } });
    return { ok: true, done: false, calls: new Date(Date.UTC(2024, month, 0)).getUTCDate(), read: `cadastros do mês ${month}: ${saved.patients} pacientes` };
  }

  if (!state.historyDoneAt) {
    const before = state.historyBefore ?? dayKey(state.patientsFullAt.getTime() - 365 * DAY);
    const end = Date.parse(`${before}T00:00:00Z`);
    const from = dayKey(end - WINDOW * DAY);
    const to = dayKey(end - DAY);
    const agenda = await listClinicorpAgenda(tenantId, from, to, TIME_ZONE, { fresh: true });
    if (agenda.status !== "ok") return { ok: false, error: agenda.status === "error" ? agenda.error : "Clinicorp não conectado." };
    if (agenda.items.some(item => item.statusUnchecked)) return { ok: false, error: "Não foi possível verificar os status da agenda." };
    const estimates = await listClinicorpEstimates(tenantId, from, to);
    if (!estimates.ok) return { ok: false, error: estimates.error };

    const items: ClinicorpAgendaItem[] = agenda.items;
    // Fatos antigos não movem ninguém no CRM, então `changes` fica de fora.
    const saved = await savePeople(tenantId, await mergeClinicorpHistory(tenantId, items, estimates.data, now), now);
    const empty = items.length || agenda.skipped || estimates.data.length || end > state.patientsFullAt.getTime() - 365 * DAY
      ? 0 : state.historyEmptyWindows + 1;
    const done = empty >= EMPTY_WINDOWS_TO_STOP || end - WINDOW * DAY < now.getTime() - OLDEST_YEARS * 365 * DAY;
    await prisma.clinicorpIntegration.updateMany({
      where: { tenantId },
      data: { historyBefore: from, historyEmptyWindows: empty, historyDoneAt: done ? now : null },
    });
    return { ok: true, done: false, calls: CALLS_PER_WINDOW, read: `${from} a ${to}: ${items.length} consultas, ${estimates.data.length} orçamentos, ${saved.created} contatos novos` };
  }

  const pending = await prisma.patient.findMany({
    where: { tenantId, externalProvider: "clinicorp", detailsAt: null, lead: { tenantId, isTest: false } },
    orderBy: { createdAt: "asc" }, take: PATIENTS_PER_STEP, select: { id: true, externalId: true },
  });
  for (const patient of pending) {
    const result = await completePatient(tenantId, patient, now);
    if (!result.ok) return { ok: false, error: result.error };
  }
  return { ok: true, done: pending.length < PATIENTS_PER_STEP, calls: pending.length, read: `${pending.length} cadastros completos` };
}

/** Varredura do worker: um passo por conta que já pode ler de novo. */
export async function scanClinicorpHistory(now = new Date()) {
  const due = await systemScope("histórico antigo do Clinicorp", () => prisma.clinicorpIntegration.findMany({
    where: {
      tenant: { status: "active" }, patientsFullAt: { not: null },
      AND: [
        { OR: [{ historyRetryAt: null }, { historyRetryAt: { lte: now } }] },
        { OR: [{ historyDoneAt: null }, { tenant: { patients: { some: { externalProvider: "clinicorp", detailsAt: null, lead: { isTest: false } } } } }] },
      ],
    },
    select: { tenantId: true },
  }));
  for (const { tenantId } of due) {
    let pause: number;
    try {
      const result = await importHistoryStep(tenantId, now);
      if (!result.ok) throw new Error(result.error);
      pause = cooldownMs(result.calls);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      pause = failurePauseMs(message);
      console.error(`[clinicorp] histórico pausado por ${Math.round(pause / 3_600_000)} h.`);
    }
    // `historyRetryAt`: a próxima vez que esta conta pode ler.
    await prisma.clinicorpIntegration.updateMany({ where: { tenantId }, data: { historyRetryAt: new Date(now.getTime() + pause) } });
  }
  return { accounts: due.length };
}
