import {
  firstName,
  hasName,
  MAX_RECIPIENTS,
  nameSlots,
  type ListContact,
  type NamelessMode,
  type VariableSource,
} from "@/modules/broadcasts/contacts";
import type { ColumnMapping, ImportedRecipient } from "@/modules/broadcasts/import";
import { findNamelessVersion, type BroadcastTemplate } from "@/modules/whatsapp/template";
import type { CampaignMedia, UploadedMedia } from "@/modules/whatsapp/template-media";

export type Review = {
  id: string;
  name: string;
  template: BroadcastTemplate;
  /** Versão para quem não tem nome, quando o disparo usa. */
  namelessTemplate?: BroadcastTemplate | null;
  /** Contatos sem nome que ficaram de fora ("não enviar"). */
  skippedNameless?: number;
  /** Arquivo do topo, quando a mensagem tem mídia. */
  media?: CampaignMedia | null;
  recipients: ImportedRecipient[];
  duplicates: number;
  recentPhones: string[];
};

export type Source = "list" | "paste" | "file";
export type Issue = { row: number; error: string; label?: string };
export type Step = 1 | 2 | 3;

/** O que a pessoa montou na etapa "Para quem". */
export type Audience = {
  source: Source;
  listContacts: ListContact[];
  variables: VariableSource[];
  media: UploadedMedia | null;
  /** O arquivo do topo vem do link de cada linha da planilha. */
  mediaFromColumn: boolean;
  file: File | null;
  columns: string[];
  mapping: ColumnMapping;
};

export type SendSchedule = {
  start: "now" | "scheduled";
  date: string;
  time: string;
  timezone: string;
  windowStart: string;
  windowEnd: string;
};

/**
 * Agendado: o horário de início também é o início da faixa de cada dia — o
 * que não couber até o "último envio" continua no dia seguinte no mesmo horário.
 */
export const dailyStartOf = ({ start, time, windowStart }: SendSchedule) =>
  start === "scheduled" && time ? time : windowStart;

/** Associa as colunas da planilha pelos nomes mais comuns. */
export function autoMapping(available: string[], count: number): ColumnMapping {
  return {
    phone: ["telefone", "phone", "whatsapp", "celular"].find((c) => available.includes(c)) ?? "",
    name: ["nome", "name"].find((c) => available.includes(c)) ?? "",
    parameters: Array.from({ length: count }, (_, i) => (available.includes(`var_${i + 1}`) ? `var_${i + 1}` : "")),
    media:
      ["link_arquivo", "link", "arquivo", "midia", "url", "imagem", "video", "documento"].find((c) =>
        available.includes(c),
      ) ?? "",
  };
}

/** O que aparece em cada espaço da prévia; na planilha, cada espaço vem de uma coluna. */
export function previewValuesFor(source: Source, variables: VariableSource[], sample: ListContact | null) {
  if (source === "file") return undefined;
  return variables.map((v) => {
    if (v.source === "text") return v.text.trim() || null;
    const value = v.source === "firstName" ? firstName(sample?.name) : sample?.name?.trim();
    return value || (v.source === "firstName" ? "[primeiro nome]" : "[nome completo]");
  });
}

/**
 * Quem não tem nome: só importa quando a mensagem usa o nome e os contatos
 * não vêm de planilha (na planilha, cada espaço vem de uma coluna).
 */
export function namelessPlan({ source, variables, listContacts, template, templates, choice, chosenAlt }: {
  source: Source;
  variables: VariableSource[];
  listContacts: ListContact[];
  template: BroadcastTemplate | null;
  templates: BroadcastTemplate[] | null;
  /** O que a pessoa escolheu; `null` = a sugestão da tela. */
  choice: NamelessMode | null;
  chosenAlt: string | null;
}) {
  const slots = source === "file" ? [] : nameSlots(variables);
  const count = slots.length ? listContacts.filter((c) => !hasName(c)).length : 0;
  const alternatives =
    template && templates && slots.length
      ? templates.filter(
          (t) =>
            t.id !== template.id &&
            t.parameterCount === variables.length - slots.length &&
            (t.mediaFormat ?? null) === (template.mediaFormat ?? null),
        )
      : [];
  const suggested =
    template && templates ? findNamelessVersion(template, templates, slots) : undefined;
  const mode: NamelessMode = choice ?? (suggested ? "template" : "text");
  const altId = chosenAlt ?? suggested?.id ?? "";
  const fallback = slots.length ? variables[slots[0] - 1].text : "";
  return { slots, count, alternatives, mode, altId, fallback };
}
export type NamelessPlan = ReturnType<typeof namelessPlan>;

function missingMedia(template: BroadcastTemplate, audience: Audience): string[] {
  if (!template.mediaFormat) return [];
  if (!audience.mediaFromColumn) return audience.media ? [] : ["escolha o arquivo do topo da mensagem"];
  return audience.columns.length && !audience.mapping.media ? ["escolha a coluna com o link do arquivo"] : [];
}

function missingFile({ file, columns, mapping }: Audience): string[] {
  if (!file) return ["escolha o arquivo"];
  if (!columns.length) return ["aguarde a leitura do arquivo"];
  return !mapping.phone || mapping.parameters.some((p) => !p) ? ["associe o telefone e os espaços às colunas"] : [];
}

function missingContacts({ listContacts, variables }: Audience, nameless: NamelessPlan): string[] {
  const missing: string[] = [];
  if (!listContacts.length) missing.push("escolha os contatos");
  if (listContacts.length > MAX_RECIPIENTS) missing.push(`use até ${MAX_RECIPIENTS} contatos`);
  if (variables.some((v) => v.source === "text" && !v.text.trim()))
    missing.push("preencha os textos dos espaços");
  if (nameless.count > 0 && nameless.mode === "template" && !nameless.alternatives.some((t) => t.id === nameless.altId))
    missing.push("escolha a mensagem para quem não tem nome");
  if (nameless.count > 0 && nameless.mode === "text" && !nameless.fallback.trim())
    missing.push("escreva o que vai no lugar do nome");
  return missing;
}

/** Etapa 2: o que falta antes de montar a revisão. */
export function missingAudience(template: BroadcastTemplate, audience: Audience, nameless: NamelessPlan): string[] {
  return [
    ...missingMedia(template, audience),
    ...(audience.source === "file" ? missingFile(audience) : missingContacts(audience, nameless)),
  ];
}

/** Etapa 3: o que falta antes de enviar ou agendar. */
export function missingConfirmation({ name, schedule, recent, acknowledge, consent }: {
  name: string;
  schedule: SendSchedule;
  recent: string[];
  acknowledge: boolean;
  consent: boolean;
}): string[] {
  const { start, date, time, windowEnd } = schedule;
  const dailyStart = dailyStartOf(schedule);
  const missing: string[] = [];
  if (!name.trim()) missing.push("dê um nome ao disparo");
  if (start === "scheduled" && (!date || !time)) missing.push("escolha a data e a hora de início");
  if (!dailyStart || !windowEnd) missing.push("defina o horário de envio");
  else if (dailyStart >= windowEnd)
    missing.push(
      start === "scheduled"
        ? "o último envio precisa ser depois do horário de início"
        : "o fim do horário precisa ser depois do início",
    );
  if (recent.length && !acknowledge) missing.push("confirme o aviso de envios recentes");
  if (!consent) missing.push("confirme a autorização dos contatos");
  return missing;
}

/** O formulário do disparo por planilha, como a action espera. */
export function spreadsheetForm({ name, template, campaignId, draftId, audience }: {
  name: string;
  template: BroadcastTemplate;
  campaignId?: string;
  draftId?: string;
  audience: Audience;
}): FormData {
  const { file, mapping, media, mediaFromColumn } = audience;
  const form = new FormData();
  form.set("name", name);
  form.set("templateId", template.id);
  if (campaignId) form.set("campaignId", campaignId);
  form.set("file", file!);
  form.set("mapping", JSON.stringify(mapping));
  if (template.mediaFormat)
    form.set(
      "media",
      JSON.stringify(
        mediaFromColumn
          ? { format: template.mediaFormat, mode: "column", column: mapping.media ?? "" }
          : media,
      ),
    );
  if (draftId) form.set("draftId", draftId);
  return form;
}
