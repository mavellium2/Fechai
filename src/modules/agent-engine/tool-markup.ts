// Alguns modelos escrevem a chamada no texto em vez de usar tool_calls.
// Nunca interprete argumentos extraídos desse texto como ações autorizadas.
export function hasToolMarkup(text: string) {
  return /[|｜]\s*[|｜]?\s*DSML|<\s*\/?\s*(?:tool_calls?|function_calls?|invoke|parameter)\b|["']tool_calls?["']\s*:/i.test(text.normalize("NFKC"));
}
