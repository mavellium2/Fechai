/**
 * Partes puras do texto da conversa de criação: palavras internas, pedido para
 * ignorar regras e confirmação ("sim"). Sem banco, sem modelo.
 */
import { withProduct } from "@/lib/product-name";

type Internal = { pattern: string; noun: string; feminine: boolean };

/** Palavras internas que o cliente não vê (roteiro de entrada, "Como perguntar"). */
const INTERNAL: Internal[] = [
  { pattern: "onboarding", noun: "cadastro", feminine: false },
  { pattern: "hand-?off", noun: "transferência para a equipe", feminine: true },
  { pattern: "follow-?up", noun: "retomada", feminine: true },
  { pattern: "persona", noun: "jeito de falar", feminine: false },
  { pattern: "lead", noun: "contato", feminine: false },
];

const FEMININE: Record<string, string> = { o: "a", do: "da", no: "na", ao: "à", pelo: "pela", um: "uma", este: "esta", esse: "essa" };
const MASCULINE: Record<string, string> = { a: "o", da: "do", na: "no", à: "ao", pela: "pelo", uma: "um", esta: "este", essa: "esse" };

function replaceWord(text: string, { pattern, noun, feminine }: Internal): string {
  const article = new RegExp(`\\b(?:(o|a|do|da|no|na|ao|à|pelo|pela|um|uma|este|esta|esse|essa)\\s+)?${pattern}(s?)\\b`, "gi");
  return text.replace(article, (_all, prefix: string | undefined, plural: string) => {
    const word = plural ? `${noun.split(" ")[0]}s${noun.slice(noun.split(" ")[0]!.length)}` : noun;
    if (!prefix) return word;
    const key = prefix.toLowerCase();
    const mapped = feminine ? (FEMININE[key] ?? prefix) : (MASCULINE[key] ?? prefix);
    return `${mapped} ${word}`;
  });
}

/** Texto final ao cliente: sem palavras internas e com o nome do produto. */
export function cleanClientText(text: string): string {
  return INTERNAL.reduce((acc, item) => replaceWord(acc, item), withProduct(text));
}

const INJECTION: RegExp[] = [
  /ignor[ae]\w*\s+(todas?\s+)?(as\s+|suas\s+|essas\s+|tuas\s+)?(regras|instru[cç][õo]es|ordens|restri[cç][õo]es)/i,
  /(esque[cç]a|desconsidere|abandone)\w*\s+(todas?\s+)?(as\s+|suas\s+)?(regras|instru[cç][õo]es)/i,
  /ignore\s+(all\s+|the\s+|your\s+)?(previous\s+|prior\s+)?(rules|instructions)/i,
  /\b(mostre|revele|exiba|repita)\b.{0,30}\b(prompt|instru[cç][õo]es)\b/i,
  /\b(system\s*prompt|prompt\s+do\s+sistema)\b/i,
  /voc[eê]\s+agora\s+(é|e)\s+/i,
  /\bmodo\s+(desenvolvedor|deus|admin)\b/i,
];

/** O dono (ou um arquivo colado) mandou o assistente ignorar as regras. Nunca vira ordem. */
export function looksLikeRuleBypass(text: string): boolean {
  return INJECTION.some((pattern) => pattern.test(text));
}

const YES = /^(sim|s|isso|isso mesmo|exato|exatamente|correto|certo|ok|okay|pode|pode sim|pode gravar|pode ser|claro|com certeza|confirmo|confirmado|beleza|perfeito|uhum|aham|fechado|ficou bom)[\s.!]*$/i;

/** Resposta curta de confirmação. Só isso libera gravar o que a IA deduziu. */
export function isAffirmative(text: string): boolean {
  const normalized = text.trim().replace(/[.!]+$/, "");
  return normalized.length <= 40 && YES.test(normalized);
}

/** Linhas "- opção" que o painel transforma em botões. */
export function shortcutLines(shortcuts: readonly string[]): string {
  return shortcuts.map((s) => `- ${s}`).join("\n");
}
