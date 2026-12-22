import { Calendar, Clock, Type, User } from "lucide-react";
import type { TemplateDraftErrors } from "@/modules/whatsapp/template-draft";
import type { MediaFormat } from "@/modules/whatsapp/template-media";

export type Kind = "name" | "date" | "time" | "other";
export type Slot = { kind: Kind; example: string };

export const KINDS: { kind: Kind; label: string; example: string; icon: typeof User }[] = [
  { kind: "name", label: "Nome do contato", example: "Maria", icon: User },
  { kind: "date", label: "Data", example: "16/10", icon: Calendar },
  { kind: "time", label: "Horário", example: "15:00", icon: Clock },
  { kind: "other", label: "Outro texto", example: "", icon: Type },
];
export const KIND = Object.fromEntries(KINDS.map((k) => [k.kind, k])) as Record<Kind, (typeof KINDS)[number]>;

export const EMPTY_SLOT: Slot = { kind: "other", example: "" };

export type HeaderKind = "TEXT" | MediaFormat;

/** Rodapé sugerido em promoções. */
export const OPT_OUT = "Responda SAIR para não receber mais";

const asClause = (error: string) => error.replace(/\.$/, "").toLowerCase();

/** O que falta, em frases curtas, no rodapé do botão. */
export function missingForTemplate({ body, savedName, errors }: { body: string; savedName: string; errors: TemplateDraftErrors }): string[] {
  const missing: string[] = [];
  if (!body.trim()) missing.push("escreva a mensagem");
  else if (errors.body) missing.push(asClause(errors.body));
  if (errors.examples && !errors.body) missing.push("preencha o exemplo de cada variável");
  if (errors.header) missing.push(asClause(errors.header));
  if (errors.headerHandle) missing.push("envie o arquivo de exemplo do topo");
  if (errors.footer) missing.push(asClause(errors.footer));
  if (errors.buttons) missing.push(asClause(errors.buttons));
  if (body.trim() && !savedName) missing.push("dê um nome ao modelo");
  return missing;
}
