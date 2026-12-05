import { z } from "zod";
import { parseMetaReminderTemplate, type MetaReminderTemplate } from "./meta-reminder";

const clinicorpReminderRuleSchema = z.object({
  enabled: z.boolean(),
  weekday: z.number().int().min(0).max(6),
  sendTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  categoryMode: z.enum(["include", "exclude"]),
  categories: z.array(z.string().trim().min(1).max(60)).min(1),
  professionals: z.array(z.object({
    id: z.string().regex(/^[1-9]\d{0,19}$/),
    label: z.string().trim().min(1).max(100),
  })).min(1).refine((items) => new Set(items.map((p) => p.id)).size === items.length),
  template: z.string().trim().min(1).max(500),
  metaTemplate: z.unknown().optional(),
});

export type ClinicorpReminderRule = Omit<z.infer<typeof clinicorpReminderRuleSchema>, "metaTemplate"> & {
  metaTemplate?: MetaReminderTemplate;
};

export function parseClinicorpReminderRule(raw: unknown): ClinicorpReminderRule | undefined {
  const parsed = clinicorpReminderRuleSchema.safeParse(raw);
  if (!parsed.success) return;
  const { metaTemplate: rawTemplate, ...rule } = parsed.data;
  const metaTemplate = parseMetaReminderTemplate(rawTemplate, true);
  if (rawTemplate != null && !metaTemplate) return;
  return { ...rule, ...(metaTemplate ? { metaTemplate } : {}) };
}
