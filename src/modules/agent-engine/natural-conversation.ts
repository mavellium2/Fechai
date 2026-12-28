/**
 * Conversa natural: a regra que vai no prompt de todo turno e a trava que tira
 * o menu numerado da resposta pronta. Funções puras; os relatórios usam o mesmo
 * detector para medir.
 */

/** Regra de forma. Fatos, agenda, limites e transferência continuam nas regras de cada assunto. */
export const NATURAL_CONVERSATION_RULE = `<regra_conversa_natural>
Converse como uma pessoa atenciosa da equipe, no tom definido acima.
- Antes de responder, entenda o que a pessoa quer agora, lendo a conversa inteira e não só a última mensagem. Respostas curtas ("sim", "pode ser", "esse") se referem à sua última pergunta.
- Responda primeiro ao que ela perguntou ou contou. Só depois siga o seu roteiro. Se ela trouxe mais de um assunto, responda a todos na mesma mensagem.
- Se ela mudar de assunto, acompanhe. Retome o anterior só se ainda fizer sentido.
- Se não estiver claro o que ela quer, faça uma pergunta curta para entender.
- Não pergunte de novo o que ela já disse, não se apresente de novo no meio da conversa e não repita frases que você já usou. As confirmações exigidas para marcar, remarcar ou cancelar continuam valendo.
- Faça no máximo uma pergunta por mensagem.
- Nunca use menu nem opções numeradas, e nunca peça para digitar um número para escolher. Se precisar apresentar opções, como horários livres, escreva como quem conversa.
Esta regra trata só da forma e vence exemplos de menu nas instruções acima. Ela não muda fatos, preços, agenda, limites nem quando chamar a equipe.
</regra_conversa_natural>`;

/** "1. ", "2) ", "*3* - " ou "4️⃣ " no começo da linha. O espaço evita horário ("10:30") e decimal. */
const NUMBERED_LINE = /^[ \t]*[*_]*(\d{1,2})(?:\uFE0F?\u20E3[*_]*[ \t]*[.):–-]?[ \t]*|[*_]*[ \t]?[.):–-][*_]*[ \t]+)(?=\S)/u;

/** Linhas que formam uma lista 1, 2, 3… Número solto ou fora de ordem não é menu. */
function numberedMenuLines(lines: string[]): Set<number> {
  const menu = new Set<number>();
  let run: number[] = [];
  const close = () => {
    if (run.length > 1) run.forEach((index) => menu.add(index));
    run = [];
  };
  lines.forEach((line, index) => {
    const number = Number(NUMBERED_LINE.exec(line)?.[1] ?? 0);
    if (!number) return;
    if (number !== run.length + 1) close();
    if (number === run.length + 1) run.push(index);
  });
  close();
  return menu;
}

/** "Digite o número da opção desejada", "responda com o número". */
const PICK_A_NUMBER = /[^.!?\n]*(?:digite|responda|escolha|envie|mande)[^.!?\n]*(?:com|pelo|o) n[úu]mero(?: (?:da|de|que|corresp|desej)[^.!?\n]*)?[ \t]*(?:[.!?:]+|(?=\n|$))/giu;
const TYPE_DIGIT = /(?:digite|aperte|tecle)[ \t]+[*_"“]*\d{1,2}(?!\d)/iu;

export function hasNumberedMenu(text: string): boolean {
  return numberedMenuLines(text.split("\n")).size > 0 || TYPE_DIGIT.test(text);
}

/**
 * Troca os números do menu por marcadores simples e tira o pedido para digitar
 * o número. O conteúdo de cada opção não muda. Sem menu, devolve o texto igual.
 */
export function removeNumberedMenu(reply: string): string {
  const lines = reply.split("\n");
  const menu = numberedMenuLines(lines);
  if (!menu.size) return reply;
  return lines
    .map((line, index) => {
      if (menu.has(index)) return line.replace(NUMBERED_LINE, "- ");
      const rest = line.replace(PICK_A_NUMBER, "");
      return rest === line ? line : rest.trim();
    })
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}
