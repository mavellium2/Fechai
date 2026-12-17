/** A seleção e o texto digitado ou transcrito compõem uma única resposta. */
export function composeAnswer(picked: string[], draft: string) {
  return [...picked, draft.trim()].filter(Boolean).join(", ");
}

export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
export const AUDIO_TYPES = ["audio/webm", "audio/mp4", "audio/x-m4a", "audio/mpeg", "audio/ogg", "audio/wav", "audio/x-wav"];
