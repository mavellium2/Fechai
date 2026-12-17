import { renderBroadcast } from "@/modules/broadcasts/template";
import { z } from "zod";
import { isCalendarDate } from "@/modules/scheduling/config";
import { sanitizeUnresolvedPlaceholders } from "./reply-sanitizer";

// Configuração do agente, fora do catálogo de habilidades e da cota do plano.
export const RECESSES_KEY = "recesses";
export const RECESS_MODES = {
  pause: "Pausar marcações e remarcações até a volta",
  outside: "Aceitar reservas para depois do recesso",
  normal: "Manter a agenda normal",
};

const date = z.string().refine(isCalendarDate, "Escolha uma data válida.");
const noticeTemplate = z.object({
  id: z.string().min(1), name: z.string().min(1), language: z.string().min(1),
  body: z.string().min(1), header: z.string(), footer: z.string(),
  parameterCount: z.number().int().min(0).max(20),
  values: z.array(z.string().min(1).max(200).regex(/\S/).regex(/^[^\r\n\t]+$/)),
});
export type RecessTemplate = z.infer<typeof noticeTemplate>;
export function previewNotice(template: RecessTemplate) {
  return renderBroadcast(template, template.values).trim();
}

const fields = z.object({
  name: z.string().trim().max(80),
  start: date,
  end: date,
  template: noticeTemplate.optional(),
  message: z.string().trim().max(4096).refine(
    text => sanitizeUnresolvedPlaceholders(text) === text,
    "Escreva o aviso sem variáveis, como ele deve chegar ao contato.",
  ),
  instructions: z.string().trim().max(1000),
  mode: z.enum(["pause", "outside", "normal"]),
});
const entry = fields.extend({ id: z.uuid(), canceled: z.boolean() });
export type Recess = z.infer<typeof entry>;
export type RecessFields = z.infer<typeof fields>;
export type RecessChange = { action: "save"; fields: RecessFields } | { action: "cancel" };
export const recessBook = z.object({ revision: z.uuid(), items: z.array(entry) });
export type RecessBook = z.infer<typeof recessBook>;

export function recessRange({ start, end }: RecessFields) {
  const format = (day: string) => day.split("-").reverse().join("/");
  return start === end ? format(start) : `${format(start)} a ${format(end)}`;
}

export function recessStatus(item: Recess, today: string) {
  if (item.canceled) return "Cancelado";
  if (item.end < today) return "Encerrado";
  return item.start > today ? "Programado" : "Em andamento";
}

export function changeRecess(
  items: Recess[], id: string | null, change: RecessChange, today: string,
): { error: string } | { items: Recess[] } {
  const previous = items.find(item => item.id === id);
  if (id !== null && (!previous || previous.canceled || previous.end < today)) {
    return { error: "Este recesso não está disponível para edição." };
  }
  if (change?.action === "cancel" && previous) {
    return { items: items.map(item => item.id === id ? { ...item, canceled: true } : item) };
  }
  const parsed = fields.safeParse(change?.action === "save" ? change.fields : null);
  if (!parsed.success) return { error: parsed.error.issues[0]?.code === "custom"
    ? parsed.error.issues[0].message : "Confira os campos do recesso." };
  const data = parsed.data;
  if (data.template) {
    if (data.template.parameterCount !== data.template.values.length ||
        data.message !== previewNotice(data.template)) return { error: "Confira os campos e a prévia do modelo." };
  } else if (data.message.length > 1000) return { error: "O aviso aceita até 1.000 caracteres." };
  if (data.end < data.start) return { error: "A data final deve ser igual ou posterior à inicial." };
  if (data.end < today) return { error: "O período já terminou. Escolha uma data final a partir de hoje." };
  if (data.mode === "normal" && !data.message && !data.instructions) {
    return { error: "Escreva um aviso ou uma orientação para o agente durante o recesso." };
  }
  const others = items.filter(item => item.id !== id);
  if (others.some(item => !item.canceled && item.start <= data.end && data.start <= item.end)) {
    return { error: "Já existe um recesso em pelo menos um dos dias escolhidos." };
  }
  return { items: [...others, { ...data, id: id ?? crypto.randomUUID(), canceled: false }]
    .sort((a, b) => a.start.localeCompare(b.start)) };
}

export function activeRecessSummary(items: Recess[], today: string) {
  const active = items.find(item => !item.canceled && item.start <= today && today <= item.end);
  if (!active) return null;
  // Períodos consecutivos mantêm o atendimento em recesso até o fim do último.
  const nextDay = (end: string) => {
    const day = new Date(end + "T00:00:00Z");
    day.setUTCDate(day.getUTCDate() + 1);
    return day.toISOString().slice(0, 10);
  };
  let back = nextDay(active.end);
  for (const item of items) {
    if (!item.canceled && item.start === back) back = nextDay(item.end);
  }
  const rule = {
    pause: "Marcações e remarcações pausadas",
    outside: "Reservas apenas para depois do recesso",
    normal: "Agenda funcionando normalmente",
  }[active.mode];
  return { name: active.name, rule, returnDate: back.split("-").reverse().join("/") };
}

export function recessPolicy(items: Recess[], today: string) {
  const current = items.find(item => !item.canceled && item.start <= today && today <= item.end);
  const closed = items.filter(item => !item.canceled && item.end >= today && item.mode !== "normal");
  const paused = current?.mode === "pause";
  const prompt = [
    current && `Recesso em andamento (${recessRange(current)}). ${current.instructions}`,
    current?.message && "O sistema cuida do aviso de recesso. Responda à pergunta sem repetir o aviso.",
    paused && "Mesmo em campanhas, não ofereça horários, agende ou remarque durante o recesso, nem para datas posteriores.",
    closed.length > 0 && `Não ofereça, marque ou remarque horários nestas datas, inclusive em campanhas: ${closed.slice(0, 12).map(recessRange).join(", ")}.`,
  ].filter(Boolean).join("\n");
  return { current, paused, prompt, closed };
}

export type RecessPolicy = ReturnType<typeof recessPolicy>;

export function isBookingTool(name: string) {
  return ["schedule_meeting", "reschedule_meeting", "list_available_slots"].includes(name);
}

export function closedForRecess(policy: RecessPolicy | undefined, date: string) {
  return policy?.paused || policy?.closed.some(item => item.start <= date && date <= item.end) || false;
}
