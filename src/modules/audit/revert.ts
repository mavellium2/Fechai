import { Prisma, type AuditLog } from "@prisma/client";
import { getImpersonation } from "@/lib/impersonation";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { systemScope } from "@/lib/tenant-scope";
import { requestContext } from "@/modules/auth/attempts";
import { lockCrmAdmission, newLeadCrmFields } from "@/modules/crm/admission";
import { AUDIT_EVENTS, eventDef } from "./events";
import { containsRedacted, isTruncated, redactSnapshot } from "./redact";

/**
 * Desfazer um evento da trilha.
 *
 * Duas formas, decididas pelo `kind` do evento:
 *
 * - **update** → regrava em `targetType`/`targetId` os campos guardados em
 *   `before`.
 * - **delete** → recria o registro a partir de `before`, com o **mesmo id**,
 *   para que o que apontava para ele volte a apontar.
 *
 * ## Por que existe uma whitelist
 *
 * Reverter escreve no banco valores lidos de uma linha de log. Se a lista de
 * campos viesse do próprio log, bastaria uma linha adulterada (ou um snapshot
 * gravado por engano com campos demais) para escrever qualquer coluna —
 * `role: "SUPERADMIN"` num User, `tenantId` de outra conta num Lead. A
 * whitelist inverte isso: o log propõe, o código decide o que aceita. Campo
 * fora da lista é ignorado em silêncio no revert e relatado no resultado.
 */

type RevertibleModel = {
  /** Delegate do Prisma. String para não acoplar a tipos gerados. */
  delegate: keyof Prisma.TransactionClient;
  /** Campos que um revert pode escrever. Nada de id, tenantId, timestamps. */
  fields: readonly string[];
  /** Undo de exclusão recria a linha. Falso = só alteração é revertível. */
  restorable: boolean;
  /** Como a tela chama isto. */
  label: string;
  /**
   * Gênero do rótulo, para a mensagem concordar ("a conta restaurada", "o
   * agente restaurado"). Sem isto sai "Conta restaurado", que faz a mensagem
   * de sucesso parecer texto de máquina.
   */
  gender?: "f" | "m";
};

/**
 * O que pode ser revertido, por modelo.
 *
 * Fora daqui, nada. `Tenant` aparece só com os campos que o admin realmente
 * altera pelo painel — e sem `restorable`, porque restaurar uma conta excluída
 * a partir de um JSON produz uma conta vazia que parece inteira (ver README).
 */
const REVERTIBLE_MODELS: Record<string, RevertibleModel> = {
  Tenant: {
    delegate: "tenant",
    fields: [
      "status", "planKey", "messageLimitOverride", "priceCentsOverride", "trialEndsAt",
      // SEG-22: limites de equipe, unidades e números por conta.
      "userLimitOverride", "unitLimitOverride", "whatsappNumberLimitOverride",
    ],
    restorable: false,
    label: "conta",
    gender: "f",
  },
  Agent: {
    delegate: "agent",
    fields: [
      "name",
      "systemPrompt",
      "objective",
      "personaDraft",
      "enabled",
      "listenAudio",
      "stopOnEmoji",
      "speakReplies",
      "voicePrompt",
      "isPrimary",
      "archived",
    ],
    restorable: true,
    label: "agente",
  },
  TenantAction: {
    delegate: "tenantAction",
    fields: ["enabled", "config"],
    restorable: true,
    label: "ação do agente",
    gender: "f",
  },
  KnowledgeDocument: {
    delegate: "knowledgeDocument",
    // `content` entra porque é o que a edição altera; se tiver sido cortado
    // pelo redator (documento grande), o revert recusa em vez de gravar o
    // pedaço — ver `pickFields`.
    fields: ["title", "content", "status", "fileUrl", "fileName"],
    restorable: true,
    label: "documento",
  },
  Lead: {
    delegate: "lead",
    fields: ["name", "phone", "status", "lastName", "sex", "birthDate", "zipCode", "street", "addressNumber", "complement", "neighborhood", "city", "state"],
    restorable: true,
    label: "contato",
  },
  User: {
    // Sem `role`, sem `tenantId`, sem `passwordHash`: os três transformariam
    // um undo em escalação de privilégio ou em troca de dono da conta.
    delegate: "user",
    fields: [
      "name",
      "phone",
      "phoneSecondary",
      "document",
      "birthDate",
      "gender",
      "usesProduct",
    ],
    restorable: false,
    label: "usuário",
  },
  CalendarFeatures: {
    delegate: "calendarFeatures",
    fields: ["googleEnabled", "clinicorpEnabled", "icloudEnabled"],
    restorable: false,
    label: "integração de agenda",
    gender: "f",
  },
};

export type RevertResult =
  | { ok: true; info: string }
  | { ok: false; error: string };

const ALREADY_REVERTED: RevertResult = { ok: false, error: "Este evento já foi desfeito." };

/**
 * Desfaz o evento de forma atômica: o alvo restaurado e a nova entrada de
 * auditoria são confirmados juntos. A action autoriza o superadmin.
 */
export async function revertAuditLog(
  logId: string,
  actor: { id: string; email: string | null },
): Promise<RevertResult> {
  if (typeof logId !== "string" || !logId.trim()) {
    return { ok: false, error: "Evento não encontrado." };
  }
  const [context, impersonation] = await Promise.all([
    requestContext().catch(() => null),
    getImpersonation().catch(() => null),
  ]);

  try {
    return await prisma.$transaction(async (db): Promise<RevertResult> => {
      // A trava serializa pedidos do mesmo evento sem alterar a linha original.
      // Read Committed faz o segundo pedido ver o INSERT de quem chegou primeiro.
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${logId}, 909042))`;
      const log = await systemScope("auditoria: localizar evento para reversão pelo superadmin", () =>
        db.auditLog.findUnique({ where: { id: logId }, include: { reversal: { select: { id: true } } } }),
      );
      if (!log) return { ok: false, error: "Evento não encontrado." };
      const def = eventDef(log.event);
      if (!log.revertible || !def?.revertible) {
        return { ok: false, error: "Este evento não pode ser desfeito." };
      }
      if (log.revertedAt || log.revertLogId || log.reversal) return ALREADY_REVERTED;
      if (!log.targetType || !log.targetId || !log.tenantId) {
        return { ok: false, error: "O evento não aponta para um registro de uma conta." };
      }
      if (!Object.hasOwn(REVERTIBLE_MODELS, log.targetType)) {
        return { ok: false, error: "O tipo de registro deste evento não permite reversão." };
      }
      if (log.targetType === "Tenant" && log.targetId !== log.tenantId) {
        return { ok: false, error: "O registro não pertence à conta do evento." };
      }

      const target = { ...log, targetId: log.targetId, tenantId: log.tenantId };
      const model = REVERTIBLE_MODELS[log.targetType];
      const outcome = def.kind === "delete"
        ? await restoreDeleted(db, target, model)
        : await revertUpdate(db, target, model);
      if (!outcome.ok) return outcome;

      const tenant = await db.tenant.findUnique({ where: { id: log.tenantId }, select: { name: true } });
      await db.auditLog.create({ data: {
        tenantId: log.tenantId,
        tenantName: tenant?.name ?? log.tenantName,
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: "SUPERADMIN",
        impersonated: Boolean(impersonation),
        event: "admin.revert",
        kind: AUDIT_EVENTS["admin.revert"].kind,
        targetType: log.targetType,
        targetId: log.targetId,
        targetLabel: log.targetLabel,
        before: auditSnapshot(log.after),
        after: auditSnapshot(log.before),
        meta: {
          revertedLogId: log.id,
          revertedEvent: log.event,
          campos: outcome.fields,
          ignorados: outcome.skipped,
        },
        ip: context?.ip ?? null,
        userAgent: context?.userAgent ?? null,
        revertsLogId: log.id,
      } });
      return { ok: true, info: outcome.info };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
      && Array.isArray(error.meta?.target) && error.meta.target.includes("revertsLogId")) {
      return ALREADY_REVERTED;
    }
    logProtectedFailure("[audit] não foi possível concluir a reversão");
    return { ok: false, error: "Não foi possível concluir a reversão. Confira se o registro e seus vínculos ainda existem e tente novamente." };
  }
}

function auditSnapshot(value: Prisma.JsonValue): Prisma.InputJsonValue | undefined {
  return value === null ? undefined : redactSnapshot(value) as Prisma.InputJsonValue;
}

type Outcome =
  | { ok: true; info: string; fields: string[]; skipped: string[] }
  | { ok: false; error: string };

/** Alteração: regrava os campos de `before` na linha que ainda existe. */
type RestoreTarget = Pick<AuditLog, "before"> & { targetId: string; tenantId: string };

async function revertUpdate(
  db: Prisma.TransactionClient,
  log: RestoreTarget,
  model: RevertibleModel,
): Promise<Outcome> {
  const before = asRecord(log.before);
  if (!before) return { ok: false, error: "O evento não guardou o estado anterior." };

  const { data, skipped, unsafe } = pickFields(before, model);
  if (unsafe.length) {
    return {
      ok: false,
      error: `Não é possível restaurar ${unsafe.join(", ")}: o valor foi ocultado ou cortado no registro.`,
    };
  }
  if (Object.keys(data).length === 0) {
    return { ok: false, error: "Nenhum campo deste evento pode ser restaurado." };
  }

  const delegate = delegateOf(db, model);
  const where = model.delegate === "tenant" ? { id: log.tenantId } : { id: log.targetId, tenantId: log.tenantId };
  const exists = await delegate.findUnique({ where, select: { id: true } });
  if (!exists) {
    return {
      ok: false,
      error: `Este ${model.label} não existe mais — não há o que alterar de volta.`,
    };
  }

  await delegate.update({ where, data });

  return {
    ok: true,
    fields: Object.keys(data),
    skipped,
    info: `${capitalize(model.label)} ${restored(model)} ao estado anterior (${Object.keys(data).join(", ")}).`,
  };
}

/**
 * Exclusão: recria a linha com o mesmo id.
 *
 * O que NÃO volta, e a tela avisa antes: os filhos apagados em cascade
 * (chunks de um documento, ações de um agente) e os efeitos externos já
 * consumados. Restaurar o registro é devolver a linha, não reconstruir o
 * mundo em volta dela.
 */
async function restoreDeleted(
  db: Prisma.TransactionClient,
  log: RestoreTarget,
  model: RevertibleModel,
): Promise<Outcome> {
  if (!model.restorable) {
    return { ok: false, error: `Exclusão de ${model.label} não pode ser desfeita.` };
  }

  const snapshot = asRecord(log.before);
  if (!snapshot) return { ok: false, error: "O evento não guardou o registro excluído." };

  const { tenantId } = log;
  if (snapshot.tenantId !== tenantId) {
    return { ok: false, error: "O registro não pertence à conta do evento." };
  }
  const delegate = delegateOf(db, model);
  const existing = await delegate.findUnique({
    where: { id: log.targetId, tenantId },
    select: { id: true },
  });
  if (existing) {
    return { ok: false, error: `Este ${model.label} já existe — nada a restaurar.` };
  }

  // A linha volta com id e vínculos originais, mas só com os campos da
  // whitelist mais as chaves estruturais — o resto (contadores, timestamps)
  // o Prisma preenche com os defaults do schema.
  const { data, skipped, unsafe } = pickFields(snapshot, model);
  if (unsafe.length) {
    return {
      ok: false,
      error: `Não é possível restaurar: ${unsafe.join(", ")} foi ocultado ou cortado no registro.`,
    };
  }

  data.id = log.targetId;
  data.tenantId = tenantId;
  if (model.delegate === "knowledgeDocument" || model.delegate === "tenantAction") {
    const agent = typeof snapshot.agentId === "string" && await db.agent.findUnique({
      where: { id: snapshot.agentId, tenantId }, select: { id: true },
    });
    if (!agent) return { ok: false, error: "O agente vinculado ao registro não existe nesta conta." };
    data.agentId = agent.id;
  }
  if (model.delegate === "tenantAction") {
    if (typeof snapshot.key !== "string" || !snapshot.key.trim() || containsRedacted(snapshot.key)) {
      return { ok: false, error: "O evento não guardou a chave da ação do agente." };
    }
    data.key = snapshot.key;
  }
  if (model.delegate === "lead") {
    await lockCrmAdmission(db, tenantId, "shared");
    const crmFields = await newLeadCrmFields(db, tenantId);
    const restoredLead = data as Prisma.LeadUncheckedCreateInput;
    await db.lead.create({ data: { ...restoredLead, ...crmFields } });
  } else {
    await delegate.create({ data });
  }

  return {
    ok: true,
    fields: Object.keys(data),
    skipped,
    info: `${capitalize(model.label)} ${restored(model)}. Itens ligados a ele que foram apagados junto não voltam.`,
  };
}

/**
 * Chaves de vínculo copiadas na restauração. Não estão na whitelist de campos
 * editáveis de propósito: um *update* nunca pode escrevê-las (trocaria o dono
 * do registro), mas a linha recriada precisa nascer com elas.
 */
const STRUCTURAL_FIELDS = ["tenantId", "agentId", "documentId", "leadId", "userId", "key"] as const;

/** Separa o que a whitelist aceita, o que ela ignora e o que é irrecuperável. */
function pickFields(
  source: Record<string, unknown>,
  model: RevertibleModel,
): { data: Record<string, unknown>; skipped: string[]; unsafe: string[] } {
  const data: Record<string, unknown> = {};
  const skipped: string[] = [];
  const unsafe: string[] = [];

  for (const [key, value] of Object.entries(source)) {
    if (!model.fields.includes(key)) {
      if (!(STRUCTURAL_FIELDS as readonly string[]).includes(key) && key !== "id") {
        skipped.push(key);
      }
      continue;
    }
    // Valor redigido ou cortado não é o valor real: escrevê-lo trocaria o
    // conteúdo por "[oculto]" ou por um pedaço do texto — pior que não
    // reverter, porque parece ter dado certo.
    if (containsRedacted(value) || isTruncated(value)) {
      unsafe.push(key);
      continue;
    }
    data[key] = coerce(model, key, value);
  }

  return { data, skipped, unsafe };
}

/**
 * O JSON do banco devolve data como string. Sem reconverter, o Prisma recusa
 * a escrita (`trialEndsAt` esperando DateTime e recebendo string).
 */
function coerce(model: RevertibleModel, key: string, value: unknown): unknown {
  if (value === null && JSON_FIELDS.has(key)) return Prisma.DbNull;
  // Lead.birthDate é data de calendário em texto; User.birthDate usa DateTime.
  if (typeof value === "string" && (DATE_FIELDS.has(key) || (key === "birthDate" && model.delegate === "user"))) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date;
  }
  return value;
}

const DATE_FIELDS = new Set(["trialEndsAt", "voiceCreatedAt", "scheduledAt"]);
const JSON_FIELDS = new Set(["personaDraft", "config"]);

type TargetScope = { id: string; tenantId?: string };
type Delegate = {
  findUnique(args: { where: TargetScope; select?: object }): Promise<{ id: string } | null>;
  update(args: { where: TargetScope; data: Record<string, unknown> }): Promise<unknown>;
  create(args: { data: Record<string, unknown> }): Promise<unknown>;
};

function delegateOf(db: Prisma.TransactionClient, model: RevertibleModel): Delegate {
  return db[model.delegate] as unknown as Delegate;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Concorda com o gênero do rótulo: "conta restaurada", "agente restaurado". */
function restored(model: RevertibleModel): string {
  return model.gender === "f" ? "restaurada" : "restaurado";
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Para a tela saber, sem duplicar a lista, o que o servidor aceita reverter. */
export function isRevertibleTarget(targetType: string | null): boolean {
  return targetType !== null && Object.hasOwn(REVERTIBLE_MODELS, targetType);
}
