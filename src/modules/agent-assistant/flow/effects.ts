/** O que uma ferramenta do fluxo pede para o fim do turno (o servidor decide quando, não o modelo). */
import type { ChatEntry } from "../chat/history";

export type FlowEffects = {
  /** Reconstruir o prompt do agente. */
  rebuild?: boolean;
  /** Mostrar o teste rápido: `auto` (primeira vez), `outra` (próxima situação) ou `mesma` (depois de uma correção). */
  quickTest?: "auto" | "outra" | "mesma";
  /** O roteiro terminou: mostrar o fechamento. */
  done?: boolean;
  /** Mensagens gravadas pela própria ferramenta (ex.: a regra anotada). */
  messages?: ChatEntry[];
};

export function mergeEffects(into: FlowEffects, from: FlowEffects | undefined): void {
  if (!from) return;
  if (from.rebuild) into.rebuild = true;
  if (from.done) into.done = true;
  if (from.quickTest) into.quickTest = from.quickTest;
  if (from.messages?.length) into.messages = [...(into.messages ?? []), ...from.messages];
}
