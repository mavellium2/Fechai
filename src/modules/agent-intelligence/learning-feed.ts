import type { LearningKind } from "./types";

/** Uma linha do índice: só o bastante para contar, ordenar e saber o que buscar depois. */
export type LearningRef = { kind: LearningKind; id: string; at: Date };

export const LEARNING_KINDS: readonly LearningKind[] = ["open", "answered", "taught", "fixes", "profile"];
export const LEARNING_PAGE_SIZE = 20;

export const isLearningKind = (value: string | null): value is LearningKind => LEARNING_KINDS.includes(value as LearningKind);

export function countLearnings(index: readonly LearningRef[]): Record<LearningKind, number> {
  const counts: Record<LearningKind, number> = { open: 0, answered: 0, taught: 0, fixes: 0, profile: 0 };
  for (const ref of index) counts[ref.kind]++;
  return counts;
}

/** Página da lista única, do mais novo ao mais antigo. O id desempata: sem ele, um item poderia repetir ou sumir entre páginas. */
export function pageLearnings(index: readonly LearningRef[], kind: LearningKind | null, offset: number): { refs: LearningRef[]; nextOffset: number | null } {
  const start = Math.max(0, Math.trunc(offset) || 0);
  const sorted = index
    .filter((ref) => !kind || ref.kind === kind)
    .sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id));
  const end = start + LEARNING_PAGE_SIZE;
  return { refs: sorted.slice(start, end), nextOffset: end < sorted.length ? end : null };
}

/** Junta rótulos iguais depois de tirar espaços: "Implante " e "Implante" são a mesma procura. */
export function topLabels(rows: ReadonlyArray<{ label: string | null | undefined; count: number }>, limit = 5): Array<{ label: string; count: number }> {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const label = row.label?.trim();
    if (label) totals.set(label, (totals.get(label) ?? 0) + row.count);
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([label, count]) => ({ label, count }));
}
