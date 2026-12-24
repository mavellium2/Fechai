/** Lê uma fonte, preenche o que está vazio na ficha e diz na conversa o que achou. */
import { logProtectedFailure } from "@/lib/protected-log";
import { prisma } from "@/lib/prisma";
import { isAiError } from "@/modules/ai";
import { fieldByKey, type FieldKey, type Niche, type ProfileView } from "@/modules/agent-profile/fields";
import { getProfile, nicheOfTenant, setProfileField } from "@/modules/agent-profile/service";
import { nextQuestion } from "./discovery";
import { toChatMessage, type ChatMessage } from "./session";
import { SourceError } from "./source-error";
import { extractFields, type Proposal } from "./source-extract";
import { fetchSite, parsePublicUrl } from "./source-fetch";
import { readSourceFile, type SourceContent } from "./source-files";
import { htmlToText } from "./source-text";

export const MAX_SOURCES = 20;
/** Abaixo disto a mensagem pede conferência com mais atenção (SDD). */
const SURE = 0.8;

export type SourceInput = { url: string } | { fileName: string; data: Uint8Array<ArrayBuffer> };
export type SourceResult = { ok: true; message: ChatMessage; profile: ProfileView } | { ok: false; error: string };

/** Só preenche o que está vazio, sempre "a confirmar". */
export async function fillFromSource(tenantId: string, proposals: Proposal[]): Promise<FieldKey[]> {
  const filled: FieldKey[] = [];
  for (const { field, value } of proposals) {
    if ((await setProfileField(tenantId, { field, value, origin: "fonte", confirmed: false })).ok) filled.push(field);
  }
  return filled;
}

async function load(input: SourceInput): Promise<SourceContent> {
  if (!("url" in input)) return readSourceFile(input.data);
  const text = htmlToText((await fetchSite(input.url)).html);
  if (text.length < 40) throw new SourceError("Não achei texto nesse site. Mande um arquivo ou me conte no chat.");
  return { kind: "site", text };
}

/** Sem a query: link colado costuma trazer token ou rastreio. */
function sourceName(input: SourceInput): string {
  if (!("url" in input)) return input.fileName.slice(0, 120);
  const url = parsePublicUrl(input.url);
  return `${url.host}${url.pathname}`.slice(0, 200);
}

const kindOf = (input: SourceInput) => ("url" in input ? "site" : /\.pdf$/i.test(input.fileName) ? "pdf" : "imagem");

const labelList = (keys: FieldKey[], niche: Niche) => keys.map((key) => fieldByKey(key, niche)!.label.toLowerCase()).join(", ");

/**
 * Falha que não é do arquivo: diz o que aconteceu e o que fazer, sem código.
 * O detalhe técnico fica no log.
 */
export function readFailureMessage(error: unknown): string {
  const name = error instanceof Error ? `${error.name} ${error.cause instanceof Error ? error.cause.name : ""}` : "";
  if (/Timeout|Abort/i.test(name)) {
    return "A leitura passou do tempo limite, porque o material é grande. Mande só as páginas com serviços, preços e horários, ou uma foto delas.";
  }
  if (isAiError(error)) {
    if (error.code === "rate_limit" || error.code === "provider") {
      return "A inteligência artificial que lê o material está sobrecarregada agora. O seu arquivo não tem problema: tente de novo em um ou dois minutos.";
    }
    if (error.code === "quota_exceeded") {
      return "A leitura de materiais está pausada porque atingimos o limite de uso da inteligência artificial por hoje. O seu arquivo não tem problema. Enquanto isso, me conte as informações aqui no chat.";
    }
    return "A leitura de materiais está fora do ar por um problema de configuração do nosso lado, não do seu arquivo. Enquanto isso, me conte as informações aqui no chat.";
  }
  return "Tive um erro inesperado do nosso lado ao ler o material. O seu arquivo não tem problema: tente de novo em instantes ou me conte as informações aqui no chat.";
}

export async function processSource(tenantId: string, sessionId: string, input: SourceInput): Promise<SourceResult> {
  let name: string;
  try {
    name = sourceName(input);
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    return { ok: false, error: error.message };
  }
  const source = await prisma.onboardingSource.create({ data: { tenantId, sessionId, kind: kindOf(input), name } });
  const finish = (data: { status: "lido" | "falhou"; kind?: string; extracted?: object; error?: string }) =>
    prisma.onboardingSource.updateMany({ where: { id: source.id, tenantId }, data });

  try {
    const niche = await nicheOfTenant(tenantId);
    const content = await load(input);
    const { proposals, tokens } = await extractFields(content, niche, tenantId);
    if (tokens) {
      await prisma.onboardingSession.updateMany({ where: { id: sessionId, tenantId }, data: { llmTokens: { increment: tokens } } });
    }
    const filled = await fillFromSource(tenantId, proposals);
    await finish({
      status: "lido",
      kind: content.kind,
      extracted: JSON.parse(JSON.stringify({ proposals, filled })),
    });

    const profile = await getProfile(tenantId);
    const next = nextQuestion(profile);
    const unsure = proposals.filter((p) => p.confidence < SURE && filled.includes(p.field)).map((p) => p.field);
    const summary = filled.length
      ? [
          `Li o que você mandou e puxei: ${labelList(filled, niche)}. Está marcado como “A confirmar” para você conferir.`,
          unsure.length ? `Olhe com mais atenção: ${labelList(unsure, niche)}.` : "",
        ].filter(Boolean).join(" ")
      : "Li o que você mandou, mas não achei nada que já não estivesse na ficha, então seguimos pela conversa.";
    const saved = await prisma.onboardingMessage.create({
      data: { tenantId, sessionId, role: "assistant", content: `${summary}\n\n${next.content}`, options: next.options ?? undefined },
    });
    return { ok: true, message: toChatMessage(saved), profile };
  } catch (error) {
    if (!(error instanceof SourceError)) logProtectedFailure("[onboarding] leitura de fonte falhou");
    const message = error instanceof SourceError ? error.message : readFailureMessage(error);
    await finish({ status: "falhou", error: message });
    return { ok: false, error: message };
  }
}
