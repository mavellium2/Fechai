import { prisma } from "@/lib/prisma";
import { hasNumberedMenu } from "@/modules/agent-engine/natural-conversation";
import { conversationWhereForUnits, type UnitScope } from "@/modules/units/units";
import type { ReportRange } from "./service";

/**
 * Naturalidade das conversas: sinais objetivos lidos no texto, sem IA. Não é nota
 * de qualidade: aponta o que costuma soar robótico e quando o contato reclamou
 * de não ter sido entendido. Só contagens saem daqui, nunca o texto.
 */

export type NaturalnessMessage = { conversationId: string; role: string; sentBy: string | null; content: string };

export const NATURALNESS_SIGNALS = {
  menu: "Menu numerado",
  questions: "Mais de uma pergunta",
  long: "Mensagem longa",
  repeated: "Frase repetida na conversa",
} as const;
export type NaturalnessSignal = keyof typeof NATURALNESS_SIGNALS;

export type NaturalnessSummary = {
  replies: number;
  /** Respostas sem nenhum dos sinais. */
  natural: number;
  /** Uma resposta pode ter mais de um sinal: a soma pode passar de `replies - natural`. */
  signals: Record<NaturalnessSignal, number>;
  conversations: number;
  /** Conversas em que o contato disse que não foi entendido ou perguntou se é robô. */
  misunderstood: number;
};

export const LONG_REPLY_CHARS = 600;
/** Frase curta ("Tudo bem?", "Perfeito!") se repete em qualquer conversa entre pessoas. */
const MIN_REPEATED_CHARS = 30;
/** Teto de leitura por período: as mensagens mais recentes. */
export const NATURALNESS_MESSAGE_LIMIT = 5_000;

const GREETING_QUESTION = /(?:tudo (?:bem|bom|certo|joia)|como (?:vai|você está|vc está))(?: (?:com )?(?:você|vc|por aí))?\s*\?+/giu;
const URL = /https?:\/\/\S+/giu;

const MISUNDERSTOOD = [
  /(?:^|[^\p{L}])já (?:te |lhe )?(?:falei|disse|respondi|informei)(?! com)(?!\p{L})/iu,
  /não (?:foi|é|era) (?:isso|esse|essa) que (?:eu )?(?:perguntei|pedi|falei|disse|quero|queria)/iu,
  /(?:você|vc|vcs|vocês) não (?:me )?(?:entendeu|entendeste|entenderam|está entendendo|tá entendendo)/iu,
  /(?:é|com) (?:um |uma )?(?:robô|robo|bot)(?!\p{L})/iu,
];

const contactFeltMisunderstood = (text: string) => MISUNDERSTOOD.some((pattern) => pattern.test(text));

function questionCount(text: string): number {
  return text.replace(URL, "").replace(GREETING_QUESTION, "").match(/\?+/gu)?.length ?? 0;
}

function longSentences(text: string): string[] {
  return text.replace(URL, "").split(/[.!?\n]+/u)
    .map((sentence) => sentence.toLocaleLowerCase("pt-BR").replace(/[^\p{L}\p{N}]+/gu, " ").trim())
    .filter((sentence) => sentence.length >= MIN_REPEATED_CHARS);
}

/** Puro. Recebe as mensagens em ordem cronológica. */
export function summarizeNaturalness(messages: readonly NaturalnessMessage[]): NaturalnessSummary {
  const signals: NaturalnessSummary["signals"] = { menu: 0, questions: 0, long: 0, repeated: 0 };
  const said = new Map<string, Set<string>>();
  const misunderstood = new Set<string>();
  let replies = 0;
  let natural = 0;
  for (const { conversationId, role, sentBy, content } of messages) {
    if (role === "user") {
      // Só conta depois de uma resposta do agente: antes dela não há o que entender errado.
      if (said.has(conversationId) && contactFeltMisunderstood(content)) misunderstood.add(conversationId);
      continue;
    }
    if (role !== "assistant" || sentBy !== "agent") continue;
    const earlier = said.get(conversationId) ?? new Set<string>();
    said.set(conversationId, earlier);
    const sentences = longSentences(content);
    const found: Record<NaturalnessSignal, boolean> = {
      menu: hasNumberedMenu(content),
      questions: questionCount(content) > 1,
      long: content.length > LONG_REPLY_CHARS,
      repeated: sentences.some((sentence) => earlier.has(sentence)),
    };
    sentences.forEach((sentence) => earlier.add(sentence));
    replies++;
    const hits = (Object.keys(found) as NaturalnessSignal[]).filter((key) => found[key]);
    hits.forEach((key) => { signals[key]++; });
    if (!hits.length) natural++;
  }
  return { replies, natural, signals, conversations: said.size, misunderstood: misunderstood.size };
}

/** `null` quando o agente não respondeu ninguém no período. */
export async function loadNaturalness(tenantId: string, range: ReportRange, units?: UnitScope | null) {
  const scope = units?.ids ? conversationWhereForUnits(units) : {};
  const rows = await prisma.message.findMany({
    where: {
      conversation: { tenantId, isTest: false, AND: [scope] },
      recoveredAt: null,
      createdAt: { gte: range.from ?? undefined, lte: range.to },
      OR: [{ role: "user" }, { role: "assistant", sentBy: "agent" }],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: NATURALNESS_MESSAGE_LIMIT,
    select: { conversationId: true, role: true, sentBy: true, content: true },
  });
  const summary = summarizeNaturalness(rows.reverse());
  return summary.replies ? { ...summary, partial: rows.length === NATURALNESS_MESSAGE_LIMIT } : null;
}
