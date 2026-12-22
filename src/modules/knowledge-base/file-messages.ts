/**
 * Por que um arquivo do Cérebro não entrou na base, em palavras de quem não é
 * técnico. O Cérebro aceita .txt, .md e .pdf (não foto), por isso a saída
 * sugerida é colar o texto ou exportar o PDF de novo.
 *
 * Vem de 18/12/2026: um PDF falhou no passo a passo do onboarding e a tela só
 * disse "Não foi possível enviar. Tente novamente.", sem dizer o motivo.
 */

/** O nome vem da exceção do pdf.js, que o `extractTextFromFile` guarda em `cause`. */
export function knowledgePdfMessage(fileName: string, error: unknown): string {
  const name = error instanceof Error && error.cause instanceof Error ? error.cause.name : "";
  if (name === "PasswordException") {
    return `"${fileName}" está protegido por senha, e o sistema não abre PDF com senha. Salve uma cópia sem senha (no leitor de PDF, use Imprimir e depois Salvar como PDF) e envie de novo.`;
  }
  if (name === "InvalidPDFException" || name === "FormatError") {
    return `"${fileName}" está corrompido ou incompleto, por isso não abre. Isso costuma acontecer quando o download não terminou. Baixe ou exporte o arquivo de novo e envie outra vez.`;
  }
  return `Não consegui abrir "${fileName}": o PDF usa um formato que o leitor não reconhece. Exporte o PDF de novo pelo programa onde ele foi criado, ou cole o texto no campo de texto do Cérebro.`;
}

export const knowledgeScannedMessage = (fileName: string) =>
  `"${fileName}" é uma imagem escaneada, sem texto que o sistema consiga ler. Cole o texto no campo de texto do Cérebro, ou envie uma versão do PDF em que dê para selecionar o texto.`;

export const knowledgeEmptyTextMessage = (fileName: string) =>
  `"${fileName}" não tem texto. Confira se é o arquivo certo, ou cole o conteúdo no campo de texto do Cérebro.`;

/** O texto foi lido, mas gravar na base falhou (banco ou serviço fora do ar). */
export const KNOWLEDGE_SAVE_FAILED =
  "O arquivo foi lido, mas não consegui salvar na base agora. Nada foi perdido do seu lado: tente de novo em alguns instantes.";

/**
 * A ação nem respondeu: a conexão caiu, o servidor reiniciou ou o envio passou
 * do limite antes de chegar à ação. Do navegador não dá para saber qual.
 */
export const knowledgeSendFailedMessage = (title: string) =>
  `Não consegui enviar "${title}": a conexão com o servidor caiu antes de terminar. Confira a internet e tente novamente. Se acontecer de novo com o mesmo arquivo, tente uma versão menor do PDF.`;

/** O pdf-parse separa as páginas com "-- 1 of 3 --", mesmo quando não há texto nenhum. */
export function hasReadableText(text: string): boolean {
  return text.replace(/-- \d+ of \d+ --/g, "").trim().length >= 20;
}
