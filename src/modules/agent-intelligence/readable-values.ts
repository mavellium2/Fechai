import { PERSONA_FIELDS } from "@/modules/agent-engine/persona";

const LABELS: Record<string, string> = {
  ...Object.fromEntries(PERSONA_FIELDS.map((field) => [field.name, field.label])),
  persona: "", systemPrompt: "Instruções completas", name: "Nome", title: "Título", enabled: "Ligado", isPrimary: "Agente principal",
  reusable: "Liberado para cópias", reason: "Motivo", rejectReason: "Motivo da recusa", status: "Situação", listenAudio: "Ouve áudios",
  stopOnEmoji: "Pausa com emoji", speakReplies: "Responde em áudio", question: "Pergunta", answer: "Resposta", documentTitle: "Documento",
};

const labelOf = (key: string) => LABELS[key] ?? key.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase().replace(/^./, (letter) => letter.toUpperCase());

/** Dado gravado em formato de sistema, escrito como texto: "Tom de voz: consultivo". Uma linha por campo. */
export function readableValues(value: unknown, prefix = ""): string[] {
  if (value === null || value === undefined || value === "") return [];
  const line = (text: string) => [prefix ? `${prefix}: ${text}` : text];
  if (typeof value === "boolean") return line(value ? "sim" : "não");
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item !== "object")) return value.length > 0 ? line(value.join(", ")) : [];
    return value.flatMap((item, index) => readableValues(item, [prefix, String(index + 1)].filter(Boolean).join(" ")));
  }
  if (typeof value === "object") return Object.entries(value).flatMap(([key, item]) => readableValues(item, [prefix, labelOf(key)].filter(Boolean).join(", ")));
  return line(String(value));
}
