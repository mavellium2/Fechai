import type { ConnectionOptions } from "bullmq";
import { createProtectedQueue, createProtectedWorker } from "./protected-queue";
import { scanAuditIntegrity } from "./audit-integrity";
import { scanAndSendFollowUps } from "./scan";
import { scanAndSendReminders } from "./reminders";
import { scanAndSendClinicorpReminders } from "./clinicorp-reminders";
import { scanSatisfactionSurveys } from "./satisfaction";
import { scanRetentionPreviews } from "./retention-preview";
import { scanRetentionPurges } from "./retention-purge";
import { scanWhatsappHealth } from "../../src/modules/whatsapp/health";
import { scanBroadcasts } from "../../src/modules/broadcasts/worker";
import { touchBroadcastWorker } from "../../src/modules/broadcasts/health";
import { scanKnowledgeGaps } from "../../src/modules/knowledge-gaps/notify";
import { scanCampaignReports } from "../../src/modules/campaign-reports/send";
import { runPendingHistoryImports } from "../../src/modules/campaign-reports/history-import";
import { scanBitrixSync } from "../../src/modules/bitrix/worker";
import { scanClinicorpSync } from "../../src/modules/scheduling/clinicorp-sync";
import { scanClinicorpPatients } from "../../src/modules/scheduling/clinicorp-patients";
import { scanAttendanceColumns } from "../../src/modules/opportunities/attendance";
import { scanSignalOpportunities } from "../../src/modules/opportunities/signals";
import { scanClinicorpHistory } from "../../src/modules/scheduling/clinicorp-history";
import { scanIcloudSync } from "../../src/modules/scheduling/icloud-sync";
import { scanIcloudHealth } from "../../src/modules/scheduling/icloud-health";
import { scanWhatsappHistoryRecovery } from "../../src/modules/inbound/history-recovery-worker";
import { scanHandoffSla } from "../../src/modules/crm/handoff-sla";
import { scanAutoReturn } from "../../src/modules/agent-engine/handoff-auto-return";
import { scanBirthdayReminders } from "../../src/modules/crm/birthday-worker";
import { scanNoShows } from "../../src/modules/crm/no-show-worker";
import { scanSignupFollowUps } from "../../src/modules/signup/follow-up";
import { refreshExpiringTokens } from "../../src/modules/instagram/connection";
import { markSystemProcess } from "../../src/lib/tenant-scope";
import { logProtectedFailure } from "../../src/lib/protected-log";

// Worker de mensagens no tempo. Follow-up/lembretes rodam na cadência comercial
// configurada; a saúde do WhatsApp tem um job próprio, mais rápido:
//
// - follow-up: conversas em que o lead ficou em silêncio (ver scan.ts);
// - lembrete: consultas que estão chegando (ver reminders.ts);
// - saúde do WhatsApp: número que caiu sem ninguém perceber (ver
//   modules/whatsapp/health.ts).
//
// Continuam no mesmo processo para não criar outro deploy, mas não na mesma
// cadência: depois de um auto-restart, esperar 15 minutos para restaurar o
// webhook ainda perderia mensagens demais. Saúde roda a cada minuto por padrão.
const connection: ConnectionOptions = {
  url: process.env.REDIS_URL ?? "redis://localhost:6379",
};

const FOLLOWUP_QUEUE = "follow-up";
const REMINDER_QUEUE = "appointment-reminders";
const HEALTH_QUEUE = "whatsapp-health";
const CLINICORP_REMINDER_QUEUE = "clinicorp-reminders";
const KNOWLEDGE_GAP_QUEUE = "knowledge-gaps";
const SATISFACTION_QUEUE = "satisfaction-surveys";
const BIRTHDAY_REMINDER_QUEUE = "birthday-reminders";
const BIRTHDAY_REMINDER_EVERY_MS = 60_000;
const FOLLOWUP_EVERY_MS =
  Number(process.env.FOLLOWUP_SCAN_EVERY_MINUTES ?? 15) * 60_000;
const REMINDER_EVERY_MS =
  Number(process.env.REMINDER_SCAN_EVERY_MINUTES ?? 1) * 60_000;
const HEALTH_EVERY_MS =
  Number(process.env.WHATSAPP_HEALTH_SCAN_EVERY_MINUTES ?? 1) * 60_000;
// Cada volta relê a agenda do Clinicorp de cada conta: a cada minuto, como os
// lembretes do fechai, seriam 1.440 chamadas por dia por clínica. Cinco minutos
// de atraso num lembrete de consulta não mudam nada para o paciente.
const CLINICORP_REMINDER_EVERY_MS =
  Number(process.env.CLINICORP_REMINDER_SCAN_EVERY_MINUTES ?? 5) * 60_000;
// Perguntas sem resposta (P-87): "na hora" com até 2 min de atraso junta num
// aviso só as perguntas que chegaram juntas; o resumo diário só confere a hora.
const KNOWLEDGE_GAP_EVERY_MS =
  Number(process.env.KNOWLEDGE_GAP_SCAN_EVERY_MINUTES ?? 2) * 60_000;

// Pesquisa de satisfação: o atraso configurado é de horas, então 5 minutos de
// granularidade bastam e mantêm leve a varredura das conversas recentes.
const SATISFACTION_EVERY_MS =
  Number(process.env.SATISFACTION_SCAN_EVERY_MINUTES ?? 5) * 60_000;

// Calendário da Apple (iCloud): envia ao iPhone as consultas que ainda não foram e
// confere a senha de app/calendário. A Apple não documenta o ritmo que tolera;
// um minuto basta para o horário chegar logo depois de um iCloud que voltou, e a
// checagem de saúde tem o próprio intervalo (30 min por conta).
const ICLOUD_QUEUE = "icloud-calendar";
const ICLOUD_EVERY_MS = Math.max(15, Number(process.env.ICLOUD_SCAN_EVERY_SECONDS ?? 60)) * 1000;

// Prazo do transbordo (CRM-10): o alerta no grupo e o escalonamento saem no
// minuto em que a espera passa do limite, então a volta é de um minuto.
const HANDOFF_SLA_QUEUE = "handoff-sla";
const HANDOFF_SLA_EVERY_MS = Math.max(15, Number(process.env.HANDOFF_SLA_SCAN_EVERY_SECONDS ?? 60)) * 1000;

async function main() {
  // O worker varre todas as contas por definição: é processo de sistema para o
  // escopo obrigatório por conta (SEG-02, ver src/lib/tenant-scope.ts).
  markSystemProcess("worker");
  if (process.env.NODE_ENV === "production" || process.env.AUDIT_ALERT_WEBHOOK_URL) {
    const auditQueue = createProtectedQueue("audit-integrity", { connection });
    await auditQueue.setGlobalConcurrency(1);
    await auditQueue.upsertJobScheduler(
      "audit-integrity-daily", { pattern: "0 5 * * *", tz: "UTC" },
      { name: "audit-integrity", opts: { attempts: 3, backoff: { type: "exponential", delay: 60_000 }, removeOnComplete: 7, removeOnFail: 14 } },
    );
    const auditWorker = createProtectedWorker("audit-integrity", scanAuditIntegrity, { connection, concurrency: 1 });
    auditWorker.on("failed", () => logProtectedFailure("[audit] verificação diária falhou"));
  }
  const retentionQueue = createProtectedQueue("retention-preview", { connection });
  await retentionQueue.setGlobalConcurrency(1);
  await retentionQueue.upsertJobScheduler(
    "retention-preview-daily", { pattern: "0 6 * * *", tz: "UTC" },
    { name: "retention-preview", opts: { attempts: 3, backoff: { type: "exponential", delay: 60_000 }, removeOnComplete: 7, removeOnFail: 14 } },
  );
  const retentionWorker = createProtectedWorker("retention-preview", async () => {
    const result = await scanRetentionPreviews();
    if (result.scanned) console.log(`[retenção] contas=${result.scanned} simuladas=${result.recorded} falhas=${result.failed}`);
    const purge = await scanRetentionPurges();
    if (purge.skipped) logProtectedFailure("[retenção] política de execução divergente ou sem simulação diária");
    if (result.failed || purge.failed) throw new Error("Há verificações de retenção pendentes.");
    return { ...result, purge };
  }, { connection, concurrency: 1 });
  retentionWorker.on("failed", () => logProtectedFailure("[retenção] verificação diária falhou"));
  // Instagram: o acesso vale 60 dias; renova o que vence em até 10 (uma vez por dia).
  const instagramQueue = createProtectedQueue("instagram-token-refresh", { connection });
  await instagramQueue.setGlobalConcurrency(1);
  await instagramQueue.upsertJobScheduler(
    "instagram-token-refresh-daily", { pattern: "30 7 * * *", tz: "UTC" },
    { name: "instagram-token-refresh", opts: { attempts: 3, backoff: { type: "exponential", delay: 60_000 }, removeOnComplete: 7, removeOnFail: 14 } },
  );
  const instagramWorker = createProtectedWorker("instagram-token-refresh", async () => {
    const result = await refreshExpiringTokens();
    if (result.checked) console.log(`[instagram] tokens verificados=${result.checked} renovados=${result.refreshed} falhas=${result.failed}`);
    return result;
  }, { connection, concurrency: 1 });
  instagramWorker.on("failed", () => logProtectedFailure("[instagram] renovação de tokens falhou"));
  const historyQueue = createProtectedQueue("whatsapp-history-recovery", { connection });
  await historyQueue.setGlobalConcurrency(1);
  await historyQueue.upsertJobScheduler("history-recovery-scheduler", { every: 10_000 }, { name: "recover-history" });
  const historyWorker = createProtectedWorker("whatsapp-history-recovery", scanWhatsappHistoryRecovery, { connection, concurrency: 1 });
  historyWorker.on("failed", () => logProtectedFailure("[whatsapp histórico] A recuperação será conferida na próxima varredura."));
  const followUpQueue = createProtectedQueue(FOLLOWUP_QUEUE, { connection });
  const reminderQueue = createProtectedQueue(REMINDER_QUEUE, { connection });
  const healthQueue = createProtectedQueue(HEALTH_QUEUE, { connection });
  const clinicorpReminderQueue = createProtectedQueue(CLINICORP_REMINDER_QUEUE, { connection });
  const knowledgeGapQueue = createProtectedQueue(KNOWLEDGE_GAP_QUEUE, { connection });
  const satisfactionQueue = createProtectedQueue(SATISFACTION_QUEUE, { connection });
  // Uma varredura por vez: duas ao mesmo tempo poderiam perguntar a nota duas vezes.
  await satisfactionQueue.setGlobalConcurrency(1);
  const clinicorpSyncQueue = createProtectedQueue("clinicorp-appointment-sync", { connection });
  await clinicorpSyncQueue.setGlobalConcurrency(1);
  await clinicorpSyncQueue.upsertJobScheduler("clinicorp-sync-scheduler", { every: 30_000 }, { name: "clinicorp-sync" });
  const clinicorpSyncWorker = createProtectedWorker("clinicorp-appointment-sync", scanClinicorpSync, { connection, concurrency: 1 });
  clinicorpSyncWorker.on("failed", () => logProtectedFailure("[clinicorp envio] job falhou"));
  const icloudQueue = createProtectedQueue(ICLOUD_QUEUE, { connection });
  // Uma varredura por vez: duas ao mesmo tempo enviariam a mesma consulta duas vezes.
  await icloudQueue.setGlobalConcurrency(1);
  await icloudQueue.upsertJobScheduler("icloud-scheduler", { every: ICLOUD_EVERY_MS }, { name: "icloud-calendar" });
  const icloudWorker = createProtectedWorker(
    ICLOUD_QUEUE,
    async () => {
      const sync = await scanIcloudSync();
      const health = await scanIcloudHealth();
      // Só contagens: nunca Apple ID, senha, endereço de calendário ou título de evento.
      if (sync.sent || sync.removed || sync.failed || sync.revoked || health.revoked || health.calendarMissing) {
        console.log(
          `[icloud] contas=${sync.tenants} enviados=${sync.sent} removidos=${sync.removed} falhas=${sync.failed} senha_revogada=${sync.revoked + health.revoked} calendario_sumiu=${health.calendarMissing} checadas=${health.checked}`,
        );
      }
      return { sync, health };
    },
    { connection, concurrency: 1 },
  );
  icloudWorker.on("failed", () => logProtectedFailure("[icloud] job falhou"));
  const handoffSlaQueue = createProtectedQueue(HANDOFF_SLA_QUEUE, { connection });
  // Uma volta por vez: a marca do alerta já impede repetir, e assim nada corre em dobro.
  await handoffSlaQueue.setGlobalConcurrency(1);
  await handoffSlaQueue.upsertJobScheduler("handoff-sla-scheduler", { every: HANDOFF_SLA_EVERY_MS }, { name: "handoff-sla" });
  const handoffSlaWorker = createProtectedWorker(
    HANDOFF_SLA_QUEUE,
    async () => {
      const r = await scanHandoffSla();
      if (r.alerts || r.escalations) console.log(`[transbordo] alertas=${r.alerts} escalonados=${r.escalations}`);
      // Devolução automática para a IA (CRM-12), desligada por padrão.
      const back = await scanAutoReturn();
      if (back.returned) console.log(`[transbordo] devolvidos para a IA=${back.returned}`);
      return { ...r, ...back };
    },
    { connection, concurrency: 1 },
  );
  handoffSlaWorker.on("failed", () => logProtectedFailure("[transbordo] job falhou"));
  const birthdayReminderQueue = createProtectedQueue(BIRTHDAY_REMINDER_QUEUE, { connection });
  await birthdayReminderQueue.setGlobalConcurrency(1);
  await birthdayReminderQueue.upsertJobScheduler(
    "birthday-reminders-scheduler",
    { every: BIRTHDAY_REMINDER_EVERY_MS },
    { name: "birthday-reminders" },
  );
  const birthdayReminderWorker = createProtectedWorker(
    BIRTHDAY_REMINDER_QUEUE,
    async () => {
      const [result] = await Promise.all([
        scanBirthdayReminders(),
        scanNoShows().catch(() => logProtectedFailure("[faltas] Falha na varredura.")),
      ]);
      if (result.sent || result.unknown) {
        console.log(`[aniversariantes] contas=${result.tenants} contatos=${result.scanned} enviados=${result.sent} incertos=${result.unknown}`);
      }
      return result;
    },
    { connection, concurrency: 1 },
  );
  birthdayReminderWorker.on("failed", () => logProtectedFailure("[aniversariantes] Falha na varredura de lembretes."));
  // A cada minuto para a conta recém-conectada aparecer logo; a varredura em si
  // só relê cada conta uma vez por dia.
  const patientsQueue = createProtectedQueue("clinicorp-patients", { connection });
  await patientsQueue.setGlobalConcurrency(1);
  await patientsQueue.upsertJobScheduler("clinicorp-patients-scheduler", { every: 60_000 }, { name: "clinicorp-patients" });
  const patientsWorker = createProtectedWorker("clinicorp-patients", async () => {
    // Na mesma fila, um depois do outro: a leitura do dia e o histórico não se cruzam.
    const patients = await scanClinicorpPatients();
    const history = await scanClinicorpHistory();
    return { ...patients, history, attendance: await scanAttendanceColumns(), signals: await scanSignalOpportunities() };
  }, { connection, concurrency: 1, lockDuration: 600_000 });
  patientsWorker.on("failed", () => logProtectedFailure("[clinicorp] importação de pacientes será retomada."));
  const bitrixQueue = createProtectedQueue("bitrix-crm-sync", { connection });
  await bitrixQueue.setGlobalConcurrency(1);
  await bitrixQueue.upsertJobScheduler("bitrix-sync-scheduler", { every: 30_000 }, { name: "bitrix-sync" });
  const bitrixWorker = createProtectedWorker("bitrix-crm-sync", scanBitrixSync, { connection, concurrency: 1 });
  bitrixWorker.on("failed", () => logProtectedFailure("[bitrix] A fila será retomada na próxima varredura."));
  const broadcastQueue = createProtectedQueue("whatsapp-broadcasts", { connection });
  await broadcastQueue.setGlobalConcurrency(1);
  await broadcastQueue.upsertJobScheduler(
    "broadcast-scheduler",
    { every: 10_000 },
    { name: "broadcasts" },
  );
  const broadcastWorker = createProtectedWorker(
    "whatsapp-broadcasts",
    async () => {
      try {
        const result = await scanBroadcasts();
        await touchBroadcastWorker(true);
        return result;
      } catch (error) {
        await touchBroadcastWorker(
          true,
          "O serviço encontrou uma falha ao processar a fila.",
        ).catch(() => {});
        throw error;
      }
    },
    { connection, concurrency: 1 },
  );
  // O sinal não depende da duração da varredura. Redis indisponível não anuncia saúde.
  let checkingHeartbeat = false;
  const heartbeat = async () => {
    if (checkingHeartbeat) return;
    checkingHeartbeat = true;
    try {
      if (
        (await broadcastWorker.client).status !== "ready" ||
        !broadcastWorker.isRunning()
      )
        return;
      await broadcastQueue.getJobCounts("wait", "active");
      await touchBroadcastWorker();
    } catch {
      /* expira na tela */
    } finally {
      checkingHeartbeat = false;
    }
  };
  await heartbeat();
  setInterval(heartbeat, 15_000).unref();
  broadcastWorker.on("failed", () => logProtectedFailure("[disparos] job falhou"));

  // Filas separadas: uma varredura de follow-up demorada não pode atrasar o
  // watchdog que precisa reparar o webhook em até um minuto.
  await followUpQueue.upsertJobScheduler(
    "scan-scheduler",
    { every: FOLLOWUP_EVERY_MS },
    { name: "scan" },
  );
  await reminderQueue.upsertJobScheduler(
    "scan-scheduler",
    { every: REMINDER_EVERY_MS },
    { name: "scan-reminders" },
  );
  await healthQueue.upsertJobScheduler(
    "whatsapp-health-scheduler",
    { every: HEALTH_EVERY_MS },
    { name: "whatsapp-health" },
  );
  await clinicorpReminderQueue.upsertJobScheduler(
    "scan-scheduler",
    { every: CLINICORP_REMINDER_EVERY_MS },
    { name: "scan-clinicorp-reminders" },
  );
  await knowledgeGapQueue.upsertJobScheduler(
    "scan-scheduler",
    { every: KNOWLEDGE_GAP_EVERY_MS },
    { name: "scan-knowledge-gaps" },
  );

  await satisfactionQueue.upsertJobScheduler(
    "scan-scheduler",
    { every: SATISFACTION_EVERY_MS },
    { name: "scan-satisfaction" },
  );

  const followUpWorker = createProtectedWorker(
    FOLLOWUP_QUEUE,
    async () => {
      const result = await scanAndSendFollowUps();
      console.log(`[follow-up] scanned=${result.scanned} sent=${result.sent}`);
      // Cadastro abandonado: desligado sem SIGNUP_FOLLOWUP_TENANT_ID.
      const signups = await scanSignupFollowUps().catch(() => {
        logProtectedFailure("[cadastro] follow-up falhou");
        return 0;
      });
      if (signups) console.log(`[cadastro] lembretes de cadastro enviados=${signups}`);
      return result;
    },
    { connection },
  );
  const reminderWorker = createProtectedWorker(
    REMINDER_QUEUE,
    async () => {
      const result = await scanAndSendReminders();
      console.log(`[lembrete] scanned=${result.scanned} sent=${result.sent}`);
      return result;
    },
    { connection },
  );
  const clinicorpReminderWorker = createProtectedWorker(
    CLINICORP_REMINDER_QUEUE,
    async () => {
      const r = await scanAndSendClinicorpReminders();
      console.log(
        `[lembrete clinicorp] contas=${r.tenants} consultas=${r.scanned} sent=${r.sent} primeiro_contato_pulado=${r.firstContactSkipped} tipo_excluido=${r.typeSkipped} tipo_desconhecido=${r.unknownTypeSkipped}`,
      );
      return r;
    },
    { connection },
  );
  const knowledgeGapWorker = createProtectedWorker(
    KNOWLEDGE_GAP_QUEUE,
    async () => {
      const r = await scanKnowledgeGaps();
      if (r.notices || r.digests || r.admin) {
        console.log(`[perguntas] avisos=${r.notices} resumos=${r.digests} mavellium=${r.admin}`);
      }
      // O relatório semanal de campanhas vai ao mesmo grupo e pega a mesma volta:
      // o dia e a hora são conferidos por conta, então a cadência de 2 min basta.
      const campaigns = await scanCampaignReports().catch(() => {
        logProtectedFailure("[campanhas] varredura falhou");
        return { sent: 0, waiting: 0 };
      });
      if (campaigns.sent || campaigns.waiting) {
        console.log(`[campanhas] enviados=${campaigns.sent} aguardando=${campaigns.waiting}`);
      }
      // Importação do histórico de anúncios pedida na tela: roda em segundo plano,
      // sem segurar a volta (a leitura da Evolution leva minutos).
      const imports = await runPendingHistoryImports();
      if (imports) console.log(`[campanhas] importação do histórico iniciada`);
      return { ...r, campaigns, imports };
    },
    { connection },
  );
  const satisfactionWorker = createProtectedWorker(
    SATISFACTION_QUEUE,
    async () => {
      const r = await scanSatisfactionSurveys();
      if (r.sent || r.expired || r.classified) {
        console.log(`[pesquisa] contas=${r.tenants} conversas=${r.scanned} enviadas=${r.sent} expiradas=${r.expired} classificados=${r.classified}`);
      }
      return r;
    },
    { connection, concurrency: 1 },
  );
  const healthWorker = createProtectedWorker(
    HEALTH_QUEUE,
    async () => {
      const health = await scanWhatsappHealth();
      console.log(
        `[whatsapp health] scanned=${health.scanned} broken=${health.broken} alerted=${health.alerted}`,
      );
      return { health };
    },
    { connection },
  );

  followUpWorker.on("failed", () => logProtectedFailure("[follow-up] job falhou"));
  reminderWorker.on("failed", () => logProtectedFailure("[lembrete] job falhou"));
  healthWorker.on("failed", () => logProtectedFailure("[whatsapp health] job falhou"));
  clinicorpReminderWorker.on("failed", () => logProtectedFailure("[lembrete clinicorp] job falhou"));
  knowledgeGapWorker.on("failed", () => logProtectedFailure("[perguntas] job falhou"));
  satisfactionWorker.on("failed", () => logProtectedFailure("[pesquisa] job falhou"));
  console.log(
    `[worker] online — follow-up a cada ${FOLLOWUP_EVERY_MS / 60000} min; ` +
      `lembretes a cada ${REMINDER_EVERY_MS / 60000} min; ` +
      `lembretes do Clinicorp a cada ${CLINICORP_REMINDER_EVERY_MS / 60000} min; ` +
      `avisos de perguntas sem resposta a cada ${KNOWLEDGE_GAP_EVERY_MS / 60000} min; ` +
      `pesquisa de satisfação a cada ${SATISFACTION_EVERY_MS / 60000} min; ` +
      `Calendário da Apple a cada ${ICLOUD_EVERY_MS / 1000} s; ` +
      `prazo do transbordo a cada ${HANDOFF_SLA_EVERY_MS / 1000} s; ` +
      `lembretes de aniversário a cada ${BIRTHDAY_REMINDER_EVERY_MS / 60000} min; ` +
      `saúde do WhatsApp a cada ${HEALTH_EVERY_MS / 60000} min`,
  );
}

main().catch(() => {
  logProtectedFailure("[follow-up] fatal");
  process.exit(1);
});
