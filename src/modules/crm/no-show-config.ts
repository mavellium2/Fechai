import { z } from "zod";
import { birthdayReminderConfigSchema } from "./birthday-config";

export const noShowReasons = ["Esquecimento", "Transporte", "Horário", "Medo ou ansiedade", "Financeiro", "Desistência", "Outro"] as const;
export const noShowDetails = z.object({
  reason: z.union([z.enum(noShowReasons), z.literal("")]).transform(value => value || null),
  note: z.string().trim().max(300).transform(value => value || null),
});

export const recoverySchema = z.object({
  enabled: z.boolean(),
  hours: z.number().int().min(1).max(48),
  ask: z.boolean(),
  offer: z.boolean(),
  text: z.string().trim().min(1).max(300).refine(text => !/[{}]/.test(text.replaceAll("{{nome}}", ""))),
  since: z.string().datetime().optional(),
  channel: birthdayReminderConfigSchema,
}).refine(c => !c.channel.discount && (c.channel.metaTemplate?.parameterCount ?? 0) <= 1 &&
  (!c.enabled || !c.channel.metaTemplate || c.channel.metaConsentConfirmed));

export type RecoveryConfig = z.infer<typeof recoverySchema>;
export function recoveryConfig(value: unknown): RecoveryConfig {
  return recoverySchema.safeParse(value).data ?? {
    enabled: false, hours: 2, ask: true, offer: true,
    text: "Oi, {{nome}}! Sentimos sua falta na consulta. Está tudo bem?",
    channel: birthdayReminderConfigSchema.parse({ enabled: false, text: "Contato após falta", metaTemplate: null, metaConsentConfirmed: false }),
  };
}
export function recoveryText(config: RecoveryConfig, known: boolean) {
  return [config.text, config.ask && !known && "Se quiser, pode contar o que impediu sua vinda?",
    config.offer && "Quer que eu procure outro horário para você?"].filter(Boolean).join("\n");
}
