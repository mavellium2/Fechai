/** Nome de cada provedor como aparece nas telas de Modelos de IA. */
export const PROVIDER_LABEL: Record<string, string> = {
  gemini: "Gemini",
  openai: "OpenAI",
  grok: "xAI (Grok)",
  groq: "Groq",
  custom: "Personalizado",
};

export function providerLabel(provider: string) {
  return PROVIDER_LABEL[provider] ?? provider;
}
