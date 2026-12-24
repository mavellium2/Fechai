import { z } from "zod";
import type { VariableDefinition } from "@/modules/crm/variable-definitions";

export type CloneCategoryId =
  | "identity"
  | "personality"
  | "prompts"
  | "rules"
  | "voice"
  | "flows"
  | "tools"
  | "integrations"
  | "knowledge"
  | "automations";

/** Nome curto de cada categoria, para resumos e histórico. */
export const CLONE_CATEGORY_LABEL: Record<CloneCategoryId, string> = {
  identity: "Identidade", personality: "Personalidade", prompts: "Instruções", rules: "Regras", voice: "Voz",
  flows: "Mensagens de retorno", tools: "Habilidades", integrations: "Lembretes de consulta", knowledge: "Documentos", automations: "Automações",
};

/** Origem do documento em palavras de quem usa o painel. */
export const DOCUMENT_SOURCE_LABEL: Record<string, string> = {
  manual: "Escrito no painel", file: "Arquivo enviado", knowledge_gap: "Resposta a um contato",
  campaign_merge: "Vindo de campanha", clone: "Vindo de uma cópia", onboarding: "Cadastro da conta",
};

export type CloneItemId =
  | "identity.name"
  | "identity.sector"
  | "personality.tone"
  | "personality.writingStyle"
  | "personality.listenAudio"
  | "personality.stopOnEmoji"
  | "prompts.objective"
  | "prompts.offer"
  | "prompts.systemPrompt"
  | "rules.avoid"
  | "rules.variables"
  | "voice.catalogVoice"
  | "voice.style"
  | "voice.prompt"
  | "voice.blocklist"
  | "voice.speakReplies"
  | "flows.followUpNoReply"
  | "flows.followUpDeclined"
  | "flows.followUpWindow"
  | "tools.schedule_meeting"
  | "tools.follow_up"
  | "tools.handoff_human"
  | "tools.disqualify_lead"
  | "integrations.schedulingPreferences"
  | "knowledge.reusableDocs"
  | "automations.birthday"
  | "automations.noShow";

export const ALL_CLONE_ITEM_IDS: readonly CloneItemId[] = [
  "identity.name", "identity.sector",
  "personality.tone", "personality.writingStyle", "personality.listenAudio", "personality.stopOnEmoji",
  "prompts.objective", "prompts.offer", "prompts.systemPrompt",
  "rules.avoid", "rules.variables",
  "voice.catalogVoice", "voice.style", "voice.prompt", "voice.blocklist", "voice.speakReplies",
  "flows.followUpNoReply", "flows.followUpDeclined", "flows.followUpWindow",
  "tools.schedule_meeting", "tools.follow_up", "tools.handoff_human", "tools.disqualify_lead",
  "integrations.schedulingPreferences",
  "knowledge.reusableDocs",
  "automations.birthday", "automations.noShow",
] as const;

export const cloneSelectionSchema = z.object({
  items: z.array(z.enum(ALL_CLONE_ITEM_IDS as [CloneItemId, ...CloneItemId[]])).max(50),
  documentIds: z.array(z.string().min(1).max(64)).max(500).default([]),
  variableKeys: z.array(z.string().min(1).max(60)).max(20).default([]),
  ruleIndices: z.array(z.number().int().min(0).max(200)).max(200).optional(),
  sanitizeBusinessReferences: z.boolean().default(true),
});

export type CloneSelection = z.infer<typeof cloneSelectionSchema>;

export type CloneBlueprintItem = {
  id: CloneItemId;
  categoryId: CloneCategoryId;
  label: string;
  description: string;
  available: boolean;
  unavailableReason?: string;
  sanitizedNote?: string;
  preview: string;
  dependsOn?: CloneItemId[];
  consumesActionSlot?: boolean;
};

export type CloneBlueprintDocument = {
  id: string;
  title: string;
  preview: string;
  charCount: number;
  chunkCount: number;
  status: string;
  sourceKind: string;
  createdAt: string;
  retrievalCount: number;
  reusable: boolean;
  eligible: boolean;
  /** Dá para liberar ou restringir pela tela. Arquivo e resposta a contato não dão. */
  canClassify: boolean;
  blockReason?: string;
};

export type CloneBlockedEntity = {
  key: string;
  label: string;
  count: number;
  reason: string;
  category: "privacy" | "credentials" | "learning" | "operational";
};

export type CloneBlueprintCategory = {
  id: CloneCategoryId;
  label: string;
  description: string;
  items: CloneBlueprintItem[];
};

export type CloneBlueprint = {
  sourceAgent: {
    id: string;
    name: string;
    tenantId: string;
    tenantName: string;
    enabled: boolean;
    isPrimary: boolean;
    businessName: string;
    createdAt: string;
    updatedAt: string;
  };
  categories: CloneBlueprintCategory[];
  variables: VariableDefinition[];
  rules: string[];
  documents: CloneBlueprintDocument[];
  blockedItems: CloneBlockedEntity[];
  promptMentionsBusiness: boolean;
  hasCatalogVoice: boolean;
  hasRecordedVoice: boolean;
};

export type CloneDependencyAlert = {
  id: string;
  severity: "warning" | "info";
  title: string;
  detail: string;
  fixLabel?: string;
  addItems?: CloneItemId[];
  removeItems?: CloneItemId[];
};

export type ClonePresetKey = "full_safe" | "essential" | "persona_only";

const ESSENTIAL_ITEMS: readonly CloneItemId[] = [
  "identity.name", "identity.sector",
  "personality.tone", "personality.writingStyle", "personality.listenAudio", "personality.stopOnEmoji",
  "prompts.objective", "prompts.offer", "prompts.systemPrompt",
  "rules.avoid", "rules.variables",
  "tools.schedule_meeting", "tools.handoff_human",
];

const PERSONA_ITEMS: readonly CloneItemId[] = [
  "identity.name", "identity.sector",
  "personality.tone", "personality.writingStyle",
  "prompts.objective", "prompts.offer", "prompts.systemPrompt",
  "rules.avoid", "voice.style", "voice.prompt", "voice.blocklist",
];

/** Cria seleção pronta respeitando disponibilidade e segurança. */
export function buildPresetSelection(blueprint: CloneBlueprint, preset: ClonePresetKey): CloneSelection {
  const availableIds = new Set(
    blueprint.categories.flatMap((c) => c.items).filter((item) => item.available).map((item) => item.id),
  );
  const base = preset === "full_safe"
    ? [...availableIds]
    : (preset === "essential" ? ESSENTIAL_ITEMS : PERSONA_ITEMS).filter((id) => availableIds.has(id));

  const items = base.filter((id) => !(id === "voice.speakReplies" && !availableIds.has("voice.catalogVoice")));
  const eligibleDocs = preset === "full_safe" ? blueprint.documents.filter((doc) => doc.eligible).map((doc) => doc.id) : [];

  return {
    items,
    documentIds: eligibleDocs,
    variableKeys: items.includes("rules.variables") ? blueprint.variables.map((v) => v.key) : [],
    ruleIndices: items.includes("rules.avoid") ? blueprint.rules.map((_, idx) => idx) : [],
    sanitizeBusinessReferences: true,
  };
}

export function emptyCloneSelection(): CloneSelection {
  return { items: [], documentIds: [], variableKeys: [], ruleIndices: [], sanitizeBusinessReferences: true };
}

function checkActionLimitAlert(
  blueprint: CloneBlueprint,
  selected: Set<CloneItemId>,
  destinationMaxActions?: number,
): CloneDependencyAlert | null {
  if (destinationMaxActions === undefined) return null;
  const actionIds: CloneItemId[] = ["tools.schedule_meeting", "tools.follow_up", "tools.handoff_human", "tools.disqualify_lead"];
  const allItems = blueprint.categories.flatMap((c) => c.items);
  const activeCount = actionIds.filter((id) => selected.has(id) && allItems.find((i) => i.id === id)?.consumesActionSlot).length;
  if (activeCount <= destinationMaxActions) return null;
  const excess = activeCount - destinationMaxActions;
  return {
    id: "plan-action-limit",
    severity: "info",
    title: `O plano da empresa de destino permite ${destinationMaxActions} ${destinationMaxActions === 1 ? "habilidade ligada" : "habilidades ligadas"}`,
    detail: excess === 1 ? "Uma das escolhidas vai chegar desligada." : `${excess} das escolhidas vão chegar desligadas.`,
  };
}

/** Avalia dependências entre itens selecionados e limites do plano de destino. */
export function analyzeCloneDependencies(
  blueprint: CloneBlueprint,
  selection: CloneSelection,
  destinationMaxActions?: number,
): CloneDependencyAlert[] {
  const selected = new Set(selection.items);
  const alerts: CloneDependencyAlert[] = [];

  const hasFlow = selected.has("flows.followUpNoReply") || selected.has("flows.followUpDeclined") || selected.has("flows.followUpWindow");
  if (hasFlow && !selected.has("tools.follow_up")) {
    alerts.push({
      id: "dep-follow-up", severity: "warning",
      title: "As mensagens de retorno não vão ser enviadas",
      detail: "Elas só funcionam com a habilidade Mandar mensagens de retorno.",
      fixLabel: "Incluir habilidade", addItems: ["tools.follow_up"],
    });
  }
  if (selected.has("integrations.schedulingPreferences") && !selected.has("tools.schedule_meeting")) {
    alerts.push({
      id: "dep-scheduling", severity: "warning",
      title: "Os lembretes não vão ser enviados",
      detail: "Eles só funcionam com a habilidade Agendar horário.",
      fixLabel: "Incluir habilidade", addItems: ["tools.schedule_meeting"],
    });
  }
  if (selected.has("voice.speakReplies") && !selected.has("voice.catalogVoice")) {
    alerts.push({
      id: "dep-voice", severity: "warning",
      title: "A resposta em áudio vai chegar desligada",
      detail: blueprint.hasRecordedVoice
        ? "A voz de origem foi gravada por uma pessoa e não pode ser copiada. Escolha outra voz na cópia."
        : "Ela precisa de uma voz pronta do catálogo.",
      fixLabel: blueprint.hasCatalogVoice ? "Incluir voz" : "Não copiar resposta em áudio",
      ...(blueprint.hasCatalogVoice ? { addItems: ["voice.catalogVoice"] } : { removeItems: ["voice.speakReplies"] }),
    });
  }
  if (selected.has("prompts.systemPrompt") && blueprint.promptMentionsBusiness && !selection.sanitizeBusinessReferences) {
    alerts.push({
      id: "warn-business-ref", severity: "warning",
      title: "As instruções citam o nome da empresa",
      detail: `O texto menciona "${blueprint.sourceAgent.businessName || blueprint.sourceAgent.tenantName}". Ligue a opção de tirar o nome da empresa para trocar esse trecho.`,
    });
  }
  const limitAlert = checkActionLimitAlert(blueprint, selected, destinationMaxActions);
  if (limitAlert) alerts.push(limitAlert);
  return alerts;
}

/**
 * Regra de ferro de elegibilidade de documento para clonagem.
 * Executada tanto na montagem do blueprint quanto na gravação no backend.
 */
export function evaluateDocumentCloneEligibility(
  doc: { id: string; title: string; reusable: boolean; sourceKind: string; fileUrl: string | null },
  gapDocumentIds: ReadonlySet<string>,
): { eligible: true } | { eligible: false; reason: string } {
  if (doc.sourceKind === "knowledge_gap" || gapDocumentIds.has(doc.id) || doc.title.startsWith("Pergunta respondida:")) {
    return { eligible: false, reason: "Veio de conversas com contatos desta empresa." };
  }
  if (doc.fileUrl) {
    return { eligible: false, reason: "Arquivo enviado pela empresa." };
  }
  if (!doc.reusable) {
    return { eligible: false, reason: "Marcado como só desta empresa." };
  }
  return { eligible: true };
}

export function selectedCategoriesFromItems(items: readonly CloneItemId[]): CloneCategoryId[] {
  return [...new Set(items.map((id) => id.split(".")[0] as CloneCategoryId))];
}
