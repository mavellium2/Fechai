import { z } from "zod";
import type { BroadcastTemplate } from "@/modules/broadcasts/template";
import { renderReminder } from "@/modules/scheduling/config";

export const DEFAULT_BIRTHDAY_MESSAGE =
  "Feliz aniversário! Desejamos um dia especial e um novo ciclo cheio de saúde e alegria. 🎉";
export const MAX_BIRTHDAY_MESSAGE_LENGTH = 500;
export const MAX_BIRTHDAY_DISCOUNT_LENGTH = 200;
export const MAX_BIRTHDAY_DAY_OFFSET = 365;
export const DEFAULT_BIRTHDAY_SEND_TIME = "09:00";
export const BIRTHDAY_NAME_TOKEN = "{{nome}}";
export const BIRTHDAY_DISCOUNT_TOKEN = "{{desconto}}";

const metaParameter = z.enum(["nome", "desconto"]);
export type BirthdayMetaParameter = z.infer<typeof metaParameter>;

export function defaultBirthdayMetaParameters(
  template: Pick<BroadcastTemplate, "parameterCount"> | null | undefined,
): BirthdayMetaParameter[] {
  if (template?.parameterCount === 2) return ["nome", "desconto"];
  return template?.parameterCount === 1 ? ["nome"] : [];
}

const birthdayMetaTemplateSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(512),
  language: z.string().min(1).max(20),
  body: z.string().min(1).max(4096),
  header: z.string().max(1024),
  footer: z.string().max(1024),
  parameterCount: z.number().int().min(0).max(2),
}).strict();

export function isBirthdayMetaTemplate(template: BroadcastTemplate): boolean {
  return birthdayMetaTemplateSchema.safeParse(template).success;
}

export const birthdayReminderConfigSchema = z.object({
  enabled: z.boolean(),
  dayOffset: z.number({ error: "Informe uma quantidade de dias válida." })
    .int("Informe uma quantidade inteira de dias.")
    .min(-MAX_BIRTHDAY_DAY_OFFSET, `Use até ${MAX_BIRTHDAY_DAY_OFFSET} dias antes do aniversário.`)
    .max(MAX_BIRTHDAY_DAY_OFFSET, `Use até ${MAX_BIRTHDAY_DAY_OFFSET} dias depois do aniversário.`)
    .default(0),
  sendTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Informe um horário válido.").default(DEFAULT_BIRTHDAY_SEND_TIME),
  discount: z.string().trim().max(MAX_BIRTHDAY_DISCOUNT_LENGTH, "A descrição do desconto está muito longa.")
    .refine((value) => !/[\r\n\t]| {5}/.test(value), "Descreva a oferta em uma linha, sem espaços em excesso.")
    .default(""),
  text: z.string().trim()
    .min(1, "Escreva a mensagem de aniversário.")
    .max(MAX_BIRTHDAY_MESSAGE_LENGTH, "A mensagem de aniversário está muito longa.")
    .refine((text) => !/{{|}}/.test(text.replaceAll(BIRTHDAY_NAME_TOKEN, "").replaceAll(BIRTHDAY_DISCOUNT_TOKEN, "")), {
      message: "Use apenas {{nome}} e {{desconto}} para personalizar a mensagem.",
    }),
  metaTemplate: birthdayMetaTemplateSchema.nullable(),
  metaConsentConfirmed: z.boolean(),
  metaParameters: z.array(metaParameter).max(2).optional(),
}).transform((config) => ({
  ...config,
  metaParameters: config.metaParameters ?? defaultBirthdayMetaParameters(config.metaTemplate),
})).superRefine((config, context) => {
  if (config.metaParameters.length !== (config.metaTemplate?.parameterCount ?? 0)) {
    context.addIssue({ code: "custom", path: ["metaParameters"], message: "Escolha o conteúdo de cada variável do modelo da Meta." });
  }
  if (!config.discount && (config.text.includes(BIRTHDAY_DISCOUNT_TOKEN) || config.metaParameters.includes("desconto"))) {
    context.addIssue({ code: "custom", path: ["discount"], message: "Preencha a oferta usada na mensagem." });
  }
  const template = config.metaTemplate;
  if (template && config.discount && !config.metaParameters.includes("desconto") &&
      ![template.header, template.body, template.footer].some((text) => text.toLowerCase().includes(config.discount.toLowerCase()))) {
    context.addIssue({ code: "custom", path: ["metaParameters"],
      message: "Escolha Oferta de aniversário em uma variável da Meta ou selecione um modelo que já contenha a oferta." });
  }
});

export type BirthdayReminderConfig = z.infer<typeof birthdayReminderConfigSchema>;

export function parseBirthdayReminderConfig(raw: unknown): BirthdayReminderConfig {
  const parsed = birthdayReminderConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : {
    enabled: false,
    dayOffset: 0,
    sendTime: DEFAULT_BIRTHDAY_SEND_TIME,
    discount: "",
    text: DEFAULT_BIRTHDAY_MESSAGE,
    metaTemplate: null,
    metaConsentConfirmed: false,
    metaParameters: [],
  };
}

export function renderBirthdayReminder(text: string, name: string | null | undefined, discount = ""): string {
  const message = renderReminder(text, { nome: name ?? "", data: "", hora: "", extras: { desconto: discount.trim() } });
  return discount.trim() && !text.includes(BIRTHDAY_DISCOUNT_TOKEN)
    ? [message, discount.trim()].filter(Boolean).join("\n\n")
    : message;
}

export function birthdayMetaParameters(
  template: Pick<BroadcastTemplate, "parameterCount">,
  name: string | null | undefined,
  discount = "",
  mapping = defaultBirthdayMetaParameters(template),
): string[] | null {
  if (mapping.length !== template.parameterCount) return null;
  const values = { nome: name?.trim() ?? "", desconto: discount.trim() };
  const parameters = mapping.map((key) => values[key]);
  return parameters.every((value) => value && !/[\r\n\t]| {5}/.test(value)) ? parameters : null;
}
