import { z } from "zod";
import type { Niche } from "@/modules/agent-profile/fields";
import { PERSON_REQUEST_TRIGGER, URGENCY_TRIGGER, normalize } from "./constants";
import type { AgentFunction, QuestionCode } from "./types";
import { AGENT_FUNCTIONS } from "./types";

/** Formato de cada resposta (validação estrita por código). Texto de resposta nunca sai daqui para log. */

const text = (max: number) => z.string().trim().min(1).max(max);
const list = (max: number, itemMax: number) => z.array(text(itemMax)).min(1).max(max);

const role = z.enum(AGENT_FUNCTIONS as [AgentFunction, ...AgentFunction[]]);
const tone = z.enum(["formal", "proximo", "descontraido"]);

const SCHEMAS: Record<QuestionCode, z.ZodType<unknown>> = {
  B1: z.union([role, z.object({ role, text: text(500).optional() }).strict()]),
  B2: z.object({ kind: z.enum(["todos", "publico", "numero_existente", "outro_numero"]), text: text(300).optional(), routingRule: text(500).optional() }).strict(),
  B3: list(12, 120),
  B4: z.enum(["direto", "anotar"]),
  B5: z.enum(["valor", "a_partir_de", "nao_fala", "depende"]),
  B6: list(5, 80),
  B7: z.object({ triggers: list(12, 120), who: text(120).optional() }).strict(),
  B8: z.enum(["sempre", "horario_da_empresa", "fora_do_horario"]),
  B9: z.object({ know: text(4000).optional(), never: text(4000).optional() }).strict().refine((v) => v.know || v.never, "Escreva o que ele precisa saber ou o que nunca deve dizer."),
  B10: z.object({ name: text(60), tone: tone.optional() }).strict(),
};

const dedupe = (items: string[]): string[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = normalize(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** Gatilhos que valem sempre: pedir uma pessoa em todo nicho, urgência na clínica. */
export function withFixedTriggers(triggers: string[], niche: Niche): string[] {
  const fixed = [PERSON_REQUEST_TRIGGER, ...(niche === "odontologia" ? [URGENCY_TRIGGER] : [])];
  const have = new Set(triggers.map(normalize));
  return dedupe([...triggers, ...fixed.filter((item) => !have.has(normalize(item)))]);
}

/** Valida a resposta e devolve os campos da ficha que ela preenche (sem estado: quem grava carimba). */
export function parseAnswer(code: QuestionCode, answer: unknown, niche: Niche): { ok: true; fields: Record<string, unknown> } | { ok: false; error: string } {
  const parsed = SCHEMAS[code].safeParse(answer);
  if (!parsed.success) return { ok: false, error: `Resposta fora do formato esperado para ${code}: ${parsed.error.issues[0]?.message ?? "inválida"}.` };
  const data: unknown = parsed.data;
  switch (code) {
    case "B1":
      return { ok: true, fields: typeof data === "string" ? { role: data } : { role: (data as { role: string }).role, roleText: (data as { text?: string }).text } };
    case "B2": {
      const { kind, text: audienceText, routingRule } = data as { kind: string; text?: string; routingRule?: string };
      return { ok: true, fields: { audience: { kind, ...(audienceText ? { text: audienceText } : {}) }, routingRule } };
    }
    case "B3": return { ok: true, fields: { tasks: dedupe(data as string[]) } };
    case "B4": return { ok: true, fields: { schedulingMode: data } };
    case "B5": return { ok: true, fields: { pricePolicy: data } };
    case "B6": return { ok: true, fields: { ask: dedupe(data as string[]) } };
    case "B7": {
      const { triggers, who } = data as { triggers: string[]; who?: string };
      return { ok: true, fields: { handoff: { triggers: withFixedTriggers(triggers, niche), ...(who ? { who } : {}) } } };
    }
    case "B8": return { ok: true, fields: { agentHours: data } };
    case "B9": return { ok: true, fields: { knowledge: data } };
    case "B10": {
      const { name, tone: toneValue } = data as { name: string; tone?: string };
      return { ok: true, fields: { agentName: name, tone: toneValue } };
    }
  }
}
