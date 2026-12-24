import { mavelliumAnswers, type GapResponders } from "@/modules/knowledge-gaps/settings";

/** `waiting` é o tempo já escrito no servidor ("há 3 dias"). */
export type QuestionRow = { id: string; question: string; agentName: string | null; askedCount: number; waiting: string; hasDraft: boolean };
export type AccountRow = { id: string; name: string; responders: GapResponders; open: number; oldestAskedAt: string | null; questions: QuestionRow[] };
export type AccountFilter = "all" | "open" | "mavellium";
export type AccountSort = "priority" | "questions_desc" | "oldest" | "name_asc";
export type AccountFilters = { search: string; situation: AccountFilter; sort: AccountSort };

export const EMPTY_ACCOUNT_FILTERS: AccountFilters = { search: "", situation: "all", sort: "priority" };

type Queue = Pick<AccountRow, "responders" | "open">;
const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const waitsMavellium = (row: Queue) => row.open > 0 && mavelliumAnswers(row.responders);

const COMPARE: Record<AccountSort, (a: AccountRow, b: AccountRow) => number> = {
  priority: (a, b) => Number(waitsMavellium(b)) - Number(waitsMavellium(a)) || b.open - a.open || Number(mavelliumAnswers(b.responders)) - Number(mavelliumAnswers(a.responders)),
  questions_desc: (a, b) => b.open - a.open,
  // Quem não tem pergunta não tem data: fica no fim.
  oldest: (a, b) => (a.oldestAskedAt ?? "9").localeCompare(b.oldestAskedAt ?? "9"),
  name_asc: () => 0,
};

export function matchesSituation(row: Queue, situation: AccountFilter): boolean {
  if (situation === "open") return row.open > 0;
  if (situation === "mavellium") return mavelliumAnswers(row.responders);
  return true;
}

/** Empresas filtradas e ordenadas. Buscar uma pergunta mostra só as que combinam; buscar a empresa mostra todas dela. */
export function visibleAccounts(rows: readonly AccountRow[], { search, situation, sort }: AccountFilters): AccountRow[] {
  const query = plain(search);
  return rows
    .filter((row) => matchesSituation(row, situation))
    .flatMap((row) => {
      if (!query || plain(row.name).includes(query)) return [row];
      const questions = row.questions.filter((question) => plain(`${question.question} ${question.agentName ?? ""}`).includes(query));
      return questions.length > 0 ? [{ ...row, questions }] : [];
    })
    .sort((a, b) => COMPARE[sort](a, b) || a.name.localeCompare(b.name, "pt-BR"));
}

export function accountTotals(rows: readonly Queue[]) {
  const sum = (list: readonly Queue[]) => list.reduce((total, row) => total + row.open, 0);
  return { open: sum(rows), companies: rows.filter((row) => row.open > 0).length, mavellium: sum(rows.filter(waitsMavellium)) };
}
