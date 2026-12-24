import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { logProtectedFailure } from "@/lib/protected-log";
import { planOf } from "@/modules/billing/plans";
import { ingestDocument } from "@/modules/knowledge-base/repository";
import { parseVariableDefinitions } from "@/modules/crm/variables";
import { catalogVoiceByReferenceId } from "@/modules/voice/catalog";
import { ACTION_CATALOG, isActionAvailable } from "@/modules/agent-engine/actions";
import { composeSystemPrompt, type PersonaAnswers } from "@/modules/agent-engine/persona";
import { RECESSES_KEY } from "@/modules/agent-engine/recesses";
import {
  cloneSelectionSchema,
  evaluateDocumentCloneEligibility,
  selectedCategoriesFromItems,
  type CloneItemId,
  type CloneSelection,
} from "./clone-policy";
import {
  parsePersonaDraftSafe,
  sanitizeBirthdayConfigForClone,
  sanitizeBusinessText,
  sanitizeFollowUpConfigForClone,
  sanitizeHandoffConfigForClone,
  sanitizeNoShowConfigForClone,
  sanitizeScheduleConfigForClone,
  splitPersonaRules,
} from "./clone-sanitizers";

export type CustomCloneResult =
  | {
      ok: true;
      agentId: string;
      name: string;
      recordId: string;
      warnings: string[];
      transferredCount: number;
      sanitizedFields: string[];
      blockedCount: number;
    }
  | { ok: false; error: string };

type SourceLoaded = NonNullable<Awaited<ReturnType<typeof loadSourceForClone>>>;

async function loadSourceForClone(sourceAgentId: string) {
  return systemScope("admin: leitura de origem para clonagem seletiva", async () => {
    const agent = await prisma.agent.findFirst({
      where: { id: sourceAgentId, archived: false },
      select: {
        id: true, tenantId: true, name: true, systemPrompt: true, objective: true,
        personaDraft: true, variableDefinitions: true, birthdayReminderConfig: true,
        noShowConfig: true, listenAudio: true, stopOnEmoji: true, speakReplies: true,
        voiceId: true, voiceSource: true, voiceStyle: true, voicePrompt: true, speechBlocklist: true,
        tenant: { select: { name: true } },
        actions: { where: { key: { not: RECESSES_KEY } }, select: { key: true, enabled: true, config: true } },
        knowledgeDocs: {
          orderBy: { createdAt: "asc" },
          select: { id: true, title: true, content: true, reusable: true, sourceKind: true, fileUrl: true },
        },
      },
    });
    if (!agent) return null;
    const gapDocs = await prisma.knowledgeGap.findMany({
      where: { tenantId: agent.tenantId, documentId: { not: null } },
      select: { documentId: true },
    });
    return { agent, gapDocIds: new Set(gapDocs.map((g) => g.documentId).filter((id): id is string => Boolean(id))) };
  });
}

function pushUnique(list: string[], message: string) {
  if (!list.includes(message)) list.push(message);
}

function pickClonedRules(rawAvoid: string, selected: Set<CloneItemId>, ruleIndices: number[] | undefined): string[] {
  if (!selected.has("rules.avoid")) return [];
  const allRules = splitPersonaRules(rawAvoid);
  if (!ruleIndices) return allRules;
  return ruleIndices.map((i) => allRules[i]).filter((r): r is string => Boolean(r));
}

function composeClonedPersona(
  source: SourceLoaded["agent"],
  destinationTenantId: string,
  destinationTenantName: string,
  selected: Set<CloneItemId>,
  selection: CloneSelection,
  sanitizedFields: string[],
) {
  const crossTenant = source.tenantId !== destinationTenantId;
  const raw = parsePersonaDraftSafe(source.personaDraft);
  const sourceNames = [source.tenant.name, raw.businessName].filter((s) => s.trim().length >= 3);
  const shouldSanitize = selection.sanitizeBusinessReferences || crossTenant;
  const clean = (value: string) => (shouldSanitize ? sanitizeBusinessText(value, sourceNames, destinationTenantName) : value);
  const chosenRules = pickClonedRules(raw.avoid, selected, selection.ruleIndices);

  const nextPersona: PersonaAnswers = {
    agentName: selected.has("identity.name") ? raw.agentName : "",
    businessName: destinationTenantName,
    sector: selected.has("identity.sector") ? raw.sector : "",
    tone: selected.has("personality.tone") ? raw.tone : "",
    writingStyle: selected.has("personality.writingStyle") ? raw.writingStyle : "",
    offer: selected.has("prompts.offer") ? clean(raw.offer) : "",
    avoid: chosenRules.map(clean).join("\n"),
    objective: selected.has("prompts.objective") ? clean(raw.objective || source.objective) : "",
  };
  if (crossTenant && raw.businessName) pushUnique(sanitizedFields, "Nome comercial da empresa de origem substituído");

  const hasFields = [nextPersona.agentName, nextPersona.sector, nextPersona.tone, nextPersona.writingStyle, nextPersona.offer, nextPersona.avoid].some(Boolean);
  let systemPrompt = hasFields ? composeSystemPrompt(nextPersona) : "";
  if (selected.has("prompts.systemPrompt") && source.systemPrompt.trim()) {
    systemPrompt = clean(source.systemPrompt);
    if (systemPrompt !== source.systemPrompt) pushUnique(sanitizedFields, "Nome da empresa de origem nas instruções");
  }
  return { nextPersona, systemPrompt, objective: nextPersona.objective, sourceNames, shouldSanitize, clean };
}

function sanitizeActionConfig(
  key: string,
  rawConfig: unknown,
  selected: Set<CloneItemId>,
  sourceNames: string[],
  shouldSanitize: boolean,
  sanitizedFields: string[],
): Prisma.InputJsonValue | undefined {
  if (key === "handoff_human") {
    pushUnique(sanitizedFields, "Grupo de WhatsApp que recebia os avisos");
    return sanitizeHandoffConfigForClone(rawConfig, sourceNames, shouldSanitize) as unknown as Prisma.InputJsonValue;
  }
  if (key === "schedule_meeting") {
    pushUnique(sanitizedFields, "Endereço, datas bloqueadas e ligações da agenda");
    const includePrefs = selected.has("integrations.schedulingPreferences");
    return sanitizeScheduleConfigForClone(rawConfig, includePrefs, sourceNames, shouldSanitize) as unknown as Prisma.InputJsonValue;
  }
  if (key === "follow_up") {
    return sanitizeFollowUpConfigForClone(
      rawConfig,
      { noReply: selected.has("flows.followUpNoReply"), declined: selected.has("flows.followUpDeclined"), window: selected.has("flows.followUpWindow") },
      sourceNames, shouldSanitize,
    ) as unknown as Prisma.InputJsonValue;
  }
  return undefined;
}

function buildClonedActions(params: {
  sourceActions: SourceLoaded["agent"]["actions"];
  destinationTenantId: string;
  maxActiveActions: number;
  selected: Set<CloneItemId>;
  sourceNames: string[];
  shouldSanitize: boolean;
  warnings: string[];
  sanitizedFields: string[];
}) {
  const byKey = new Map(params.sourceActions.map((a) => [a.key, a]));
  let enabledCount = 0;
  let throttled = 0;

  const actions = ACTION_CATALOG.map((def) => {
    const isChosen = params.selected.has(`tools.${def.key}` as CloneItemId);
    const source = byKey.get(def.key);
    const wanted = Boolean(isChosen && source?.enabled && isActionAvailable(def.key));
    const enabled = wanted && enabledCount < params.maxActiveActions;
    if (enabled) enabledCount++;
    else if (wanted) throttled++;
    const config = isChosen && source
      ? sanitizeActionConfig(def.key, source.config, params.selected, params.sourceNames, params.shouldSanitize, params.sanitizedFields)
      : undefined;
    return { tenantId: params.destinationTenantId, key: def.key, enabled, config };
  });

  if (throttled > 0) params.warnings.push(throttled === 1 ? "Uma habilidade ficou desligada pelo limite do plano." : `${throttled} habilidades ficaram desligadas pelo limite do plano.`);
  return actions;
}

function selectEligibleDocs(
  sourceDocs: SourceLoaded["agent"]["knowledgeDocs"],
  gapDocIds: ReadonlySet<string>,
  selected: Set<CloneItemId>,
  requestedIds: Set<string>,
) {
  const docsToClone: { id: string; title: string; content: string }[] = [];
  const rejectedDocs: { id: string; reason: string }[] = [];
  for (const doc of sourceDocs) {
    const check = evaluateDocumentCloneEligibility(doc, gapDocIds);
    if (!check.eligible) {
      if (requestedIds.has(doc.id)) rejectedDocs.push({ id: doc.id, reason: check.reason });
      continue;
    }
    if (selected.has("knowledge.reusableDocs") && requestedIds.has(doc.id)) {
      docsToClone.push({ id: doc.id, title: doc.title, content: doc.content });
    }
  }
  return { docsToClone, rejectedDocs };
}

function buildVoiceAndAutomationFields(
  source: SourceLoaded["agent"],
  destinationName: string,
  selected: Set<CloneItemId>,
  sourceNames: string[],
  shouldSanitize: boolean,
  warnings: string[],
  sanitizedFields: string[],
) {
  const catalogVoice = selected.has("voice.catalogVoice") && source.voiceSource === "catalog"
    ? catalogVoiceByReferenceId(source.voiceId)
    : undefined;
  const speakReplies = Boolean(selected.has("voice.speakReplies") && catalogVoice);
  if (selected.has("voice.speakReplies") && !catalogVoice) {
    warnings.push("A resposta em áudio ficou desligada porque falta escolher uma voz do catálogo.");
  }

  const birthdayReminderConfig = selected.has("automations.birthday") && source.birthdayReminderConfig
    ? (sanitizeBirthdayConfigForClone(source.birthdayReminderConfig, sourceNames, shouldSanitize) as unknown as Prisma.InputJsonValue)
    : undefined;
  if (birthdayReminderConfig) pushUnique(sanitizedFields, "Desconto e modelo da mensagem de aniversário, que chegou desligada");

  const noShowConfig = selected.has("automations.noShow") && source.noShowConfig
    ? (sanitizeNoShowConfigForClone(source.noShowConfig, sourceNames, shouldSanitize) as unknown as Prisma.InputJsonValue)
    : undefined;
  if (noShowConfig) pushUnique(sanitizedFields, "Modelo da mensagem para quem faltou, que chegou desligada");

  const voicePrompt = !selected.has("voice.prompt")
    ? ""
    : shouldSanitize
      ? sanitizeBusinessText(source.voicePrompt, sourceNames, destinationName)
      : source.voicePrompt;

  return {
    birthdayReminderConfig, noShowConfig, speakReplies, voicePrompt,
    voiceId: catalogVoice?.referenceId ?? null,
    voiceLabel: catalogVoice?.name ?? null,
    voiceSource: catalogVoice ? "catalog" : null,
    voiceCreatedAt: catalogVoice ? new Date() : null,
    voiceStyle: selected.has("voice.style") ? source.voiceStyle : "neutra",
    speechBlocklist: selected.has("voice.blocklist") ? source.speechBlocklist : "",
  };
}

/**
 * Executa a clonagem personalizada com garantia absoluta de isolamento no backend.
 * Qualquer dado privado, credencial ou documento não reutilizável é rejeitado no servidor.
 */
export async function cloneAgentWithSelection(input: {
  sourceAgentId: string;
  destinationTenantId: string;
  name?: string;
  selection: unknown;
  actor: { id: string; email: string | null };
}): Promise<CustomCloneResult> {
  const parsed = cloneSelectionSchema.safeParse(input.selection);
  if (!parsed.success) return { ok: false, error: "Confira o que foi marcado para copiar." };
  const selection = parsed.data;
  const selected = new Set<CloneItemId>(selection.items);

  const destination = await prisma.tenant.findUnique({
    where: { id: input.destinationTenantId },
    select: { id: true, name: true, planKey: true, _count: { select: { agents: { where: { archived: false } } } } },
  });
  if (!destination) return { ok: false, error: "Empresa de destino não encontrada." };

  const plan = planOf(destination.planKey);
  if (destination._count.agents >= plan.maxAgents) {
    return { ok: false, error: `A empresa de destino já atingiu o limite de ${plan.maxAgents} agente(s) do plano.` };
  }

  const loaded = await loadSourceForClone(input.sourceAgentId);
  if (!loaded) return { ok: false, error: "Agente de origem não encontrado." };

  const { agent: source, gapDocIds } = loaded;
  const warnings: string[] = [];
  const sanitizedFields: string[] = [];
  const { docsToClone, rejectedDocs } = selectEligibleDocs(source.knowledgeDocs, gapDocIds, selected, new Set(selection.documentIds));
  if (rejectedDocs.length > 0) warnings.push(rejectedDocs.length === 1 ? "Um documento não foi copiado porque é só da empresa de origem." : `${rejectedDocs.length} documentos não foram copiados porque são só da empresa de origem.`);

  const personaData = composeClonedPersona(source, destination.id, destination.name, selected, selection, sanitizedFields);
  const allowedVarKeys = new Set(selection.variableKeys);
  const clonedVariables = selected.has("rules.variables")
    ? parseVariableDefinitions(source.variableDefinitions).filter((v) => allowedVarKeys.has(v.key))
    : [];
  const actions = buildClonedActions({
    sourceActions: source.actions, destinationTenantId: destination.id, maxActiveActions: plan.maxActiveActions,
    selected, sourceNames: personaData.sourceNames, shouldSanitize: personaData.shouldSanitize, warnings, sanitizedFields,
  });
  const extras = buildVoiceAndAutomationFields(source, destination.name, selected, personaData.sourceNames, personaData.shouldSanitize, warnings, sanitizedFields);
  const finalName = (input.name?.trim() || (selected.has("identity.name") ? source.name : `Agente ${destination.name}`)).slice(0, 60);

  let createdId: string | null = null;
  try {
    const created = await prisma.agent.create({
      data: {
        tenantId: destination.id, name: finalName, systemPrompt: personaData.systemPrompt, objective: personaData.objective,
        personaDraft: personaData.nextPersona as unknown as Prisma.InputJsonValue, variableDefinitions: clonedVariables,
        isPrimary: false, enabled: false, clonedFromAgentId: source.id,
        listenAudio: selected.has("personality.listenAudio") ? source.listenAudio : true,
        stopOnEmoji: selected.has("personality.stopOnEmoji") ? source.stopOnEmoji : true,
        ...extras, actions: { create: actions },
      },
      select: { id: true, name: true },
    });
    createdId = created.id;

    let unindexed = 0;
    for (const doc of docsToClone) {
      const copy = await ingestDocument({
        tenantId: destination.id, agentId: created.id, title: personaData.clean(doc.title), content: personaData.clean(doc.content),
        sourceKind: "clone", reusable: true,
      });
      if (copy?.status === "failed" || copy?.status === "no_embeddings") unindexed++;
    }
    if (unindexed > 0) warnings.push(`${unindexed === 1 ? "Um documento foi copiado, mas ainda não aparece" : `${unindexed} documentos foram copiados, mas ainda não aparecem`} nas respostas. Abra o Cérebro da cópia e salve de novo.`);

    const blockedCount = source.knowledgeDocs.length - docsToClone.length;
    const record = await prisma.agentCloneRecord.create({
      data: {
        tenantId: destination.id, sourceTenantId: source.tenantId, sourceTenantName: source.tenant.name,
        sourceAgentId: source.id, sourceAgentName: source.name, targetAgentId: created.id, targetAgentName: created.name,
        selectedCategories: selectedCategoriesFromItems(selection.items),
        selectedSummary: { items: selection.items, documentsCloned: docsToClone.length, variablesCloned: clonedVariables.length, sanitizedFields },
        blockedSummary: { rejectedDocuments: rejectedDocs.length, alwaysBlocked: ["conversations", "leads", "memories", "learnings", "credentials", "appointments", "recorded_voice"] },
        warnings, actorId: input.actor.id, actorEmail: input.actor.email,
      },
      select: { id: true },
    });

    return { ok: true, agentId: created.id, name: created.name, recordId: record.id, warnings, transferredCount: selection.items.length + docsToClone.length, sanitizedFields, blockedCount };
  } catch {
    if (createdId) await prisma.agent.deleteMany({ where: { id: createdId, tenantId: destination.id } });
    logProtectedFailure("[agent-clone] falha ao executar clonagem seletiva");
    return { ok: false, error: "Não foi possível criar a cópia. Nada foi alterado. Tente de novo." };
  }
}
