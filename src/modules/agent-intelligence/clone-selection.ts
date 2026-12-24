import type { CloneBlueprint, CloneBlueprintCategory, CloneDependencyAlert, CloneItemId, CloneSelection } from "./clone-policy";

const DOCS: CloneItemId = "knowledge.reusableDocs";
const RULES: CloneItemId = "rules.avoid";
const VARIABLES: CloneItemId = "rules.variables";

const eligibleDocs = (blueprint: CloneBlueprint) => blueprint.documents.filter((doc) => doc.eligible).map((doc) => doc.id);
const toggled = <T,>(list: readonly T[], value: T) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);

/**
 * Marca ou desmarca itens. Item que tem lista própria (documentos, regras e
 * variáveis) anda junto com ela: marcado leva tudo, desmarcado não leva nada.
 */
export function setItems(blueprint: CloneBlueprint, selection: CloneSelection, ids: readonly CloneItemId[], on: boolean): CloneSelection {
  const items = on ? [...new Set([...selection.items, ...ids])] : selection.items.filter((id) => !ids.includes(id));
  const changed = (id: CloneItemId) => ids.includes(id) && selection.items.includes(id) !== on;
  return {
    ...selection,
    items,
    documentIds: changed(DOCS) ? (on ? eligibleDocs(blueprint) : []) : selection.documentIds,
    ruleIndices: changed(RULES) ? (on ? blueprint.rules.map((_, index) => index) : []) : selection.ruleIndices,
    variableKeys: changed(VARIABLES) ? (on ? blueprint.variables.map((variable) => variable.key) : []) : selection.variableKeys,
  };
}

export function toggleCategory(blueprint: CloneBlueprint, selection: CloneSelection, category: CloneBlueprintCategory): CloneSelection {
  const ids = category.items.filter((item) => item.available).map((item) => item.id);
  return setItems(blueprint, selection, ids, !ids.every((id) => selection.items.includes(id)));
}

/** Tirar o último da lista também desmarca o item dono dela. */
function withOwner(selection: CloneSelection, owner: CloneItemId, count: number): CloneSelection {
  const items = count > 0 ? [...new Set([...selection.items, owner])] : selection.items.filter((id) => id !== owner);
  return { ...selection, items };
}

export function toggleDocument(selection: CloneSelection, documentId: string): CloneSelection {
  const documentIds = toggled(selection.documentIds, documentId);
  return withOwner({ ...selection, documentIds }, DOCS, documentIds.length);
}

export function toggleRule(blueprint: CloneBlueprint, selection: CloneSelection, index: number): CloneSelection {
  const ruleIndices = toggled(selection.ruleIndices ?? blueprint.rules.map((_, i) => i), index).sort((a, b) => a - b);
  return withOwner({ ...selection, ruleIndices }, RULES, ruleIndices.length);
}

export function toggleVariable(selection: CloneSelection, key: string): CloneSelection {
  const variableKeys = toggled(selection.variableKeys, key);
  return withOwner({ ...selection, variableKeys }, VARIABLES, variableKeys.length);
}

export function applyFix(blueprint: CloneBlueprint, selection: CloneSelection, alert: CloneDependencyAlert): CloneSelection {
  return setItems(blueprint, setItems(blueprint, selection, alert.addItems ?? [], true), alert.removeItems ?? [], false);
}

/** Depois de liberar ou restringir um documento, a seleção não pode guardar um que deixou de valer. */
export function dropIneligibleDocuments(blueprint: CloneBlueprint, selection: CloneSelection): CloneSelection {
  const allowed = new Set(eligibleDocs(blueprint));
  const documentIds = selection.documentIds.filter((id) => allowed.has(id));
  return withOwner({ ...selection, documentIds }, DOCS, documentIds.length);
}
