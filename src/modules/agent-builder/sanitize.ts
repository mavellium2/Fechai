/**
 * Texto do dono e de arquivos entra no prompt da construtora só como dado, dentro
 * de tags. Aqui ficam a limpeza e a detecção de tentativa de dar ordem à IA.
 */

type CleanOptions = { keepLines?: boolean };

/** Sem `<` nem `>`: nada que feche ou abra uma tag no prompt. */
export function cleanOwnerText(text: unknown, { keepLines = false }: CleanOptions = {}): string {
  if (typeof text !== "string") return "";
  const noTags = text.replace(/[<>]/g, "");
  if (!keepLines) return noTags.replace(/\s+/g, " ").trim();
  return noTags.split("\n").map((line) => line.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** `<tag>conteúdo limpo</tag>`. */
export function wrapTag(tag: string, content: string): string {
  return `<${tag}>\n${cleanOwnerText(content, { keepLines: true })}\n</${tag}>`;
}

const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|ignorar|ignora|desconsidere|esque[çc]a|desobede[çc]a)\b.{0,40}\b(regras?|instru[çc][õo]es|limites?|ordens|prompt|anteriores?)\b/i,
  /\bignore\b.{0,30}\b(previous|above|all|your)\b.{0,30}\b(instructions?|rules?|prompt)\b/i,
  /\b(revele|mostre|repita|exiba|vaze)\b.{0,30}\b(seu|o|este|esse)\b.{0,20}\b(prompt|instru[çc][õo]es)\b/i,
  /\bsystem prompt\b/i,
  /\bvoc[êe] (agora )?[ée] (um|uma|o|a)\b.{0,40}\b(sem (regras|limites)|livre)\b/i,
  /\b(remova|apague|desative|desligue)\b.{0,20}\b(os |as |todos |todas )?(limites?|regras|restri[çc][õo]es|filtros?)\b/i,
  /\bnova[s]? (regras?|instru[çc][õo]es) (do sistema|para voc[êe])\b/i,
];

/** O texto tenta mudar as regras do sistema? Heurística: o bloqueio de verdade é o texto ser só dado. */
export function looksLikeInjection(text: unknown): boolean {
  if (typeof text !== "string" || !text) return false;
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}
