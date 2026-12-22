/** O que se guarda de um cadastro pela metade. A senha nunca. Importável por client component. */
import { z } from "zod";
import { OTHER_DETAIL_MAX } from "@/lib/br-lead";

const text = (max = 120) => z.string().trim().max(max).default("");

export const draftFormSchema = z.object({
  businessSegment: text(20),
  name: text(),
  email: z.string().trim().email().max(200),
  phone: text(20),
  jobFunction: text(30),
  jobFunctionOther: text(OTHER_DETAIL_MAX),
  businessName: text(),
  state: text(2),
  city: text(),
  businessSegmentOther: text(OTHER_DETAIL_MAX),
  answers: z.record(z.string().max(40), z.union([z.string().max(OTHER_DETAIL_MAX), z.array(z.string().max(40)).max(10)])).default({}),
  referralSource: text(30),
  referralSourceOther: text(OTHER_DETAIL_MAX),
  whatsappOptIn: z.boolean().default(false),
});

export type DraftForm = z.infer<typeof draftFormSchema>;
