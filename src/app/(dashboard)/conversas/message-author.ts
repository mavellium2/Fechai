/**
 * Quem escreveu uma mensagem da equipe e por onde (SEG-08). Mesma regra na
 * conversa e no card do CRM. `authors` traz o nome de todo autor da conversa,
 * inclusive quem já foi desativado: o histórico não perde o nome de ninguém.
 */
export type AuthoredMessage = { sentVia?: string | null; sentByUserId?: string | null };

export const SUPPORT_AUTHOR = "Suporte fechai";

export function humanMessageAuthor(message: AuthoredMessage, authors: Record<string, string>): string {
  const name = message.sentByUserId ? authors[message.sentByUserId] ?? "Pessoa da equipe" : null;
  switch (message.sentVia) {
    case "phone":
      return `${name ?? "Não identificado"} · pelo celular da clínica`;
    case "support":
      return SUPPORT_AUTHOR;
    case "broadcast":
      return name ? `Disparo · confirmado por ${name}` : "Disparo";
    case "resume":
      return name ? `${name} · retomada da pergunta` : "Equipe · retomada da pergunta";
    default:
      // Painel (e mensagens de antes do SEG-08, que não guardavam o autor).
      return name ?? "Equipe";
  }
}
