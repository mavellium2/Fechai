import { z } from "zod";
import { optionalPastDate } from "@/lib/calendar-date";
import { onlyDigits } from "@/lib/br-lead";
import { SEXES } from "@/modules/client-profile/people";
import { CONTACT_NAME_MAX } from "@/modules/crm/contact-profile-shape";

/** Informações da pessoa do contato. Sem banco: o formulário também importa. */

export { SEXES };

const text = (max: number) => z.string().trim().max(max, `Texto muito longo (máx. ${max} caracteres)`).transform((value) => value || null);

export const personalSchema = z.object({
  firstName: z.string().trim().min(1, "Informe o nome do contato"),
  lastName: z.string().trim(),
  sex: z.union([z.literal(""), z.enum(["masculino", "feminino"])]).transform((value) => value || null),
  birthDate: optionalPastDate("Data de nascimento inválida"),
  zipCode: z.string().transform(onlyDigits)
    .refine((value) => value === "" || value.length === 8, "CEP inválido: são 8 dígitos")
    .transform((value) => value || null),
  street: text(120),
  addressNumber: text(20),
  complement: text(60),
  neighborhood: text(80),
  city: text(80),
  state: z.string().trim().toUpperCase().regex(/^([A-Z]{2})?$/, "UF inválida").transform((value) => value || null),
});

export const PERSONAL_KEYS = ["lastName", "sex", "birthDate", "zipCode", "street", "addressNumber", "complement", "neighborhood", "city", "state"] as const;
export type PersonalData = Record<(typeof PERSONAL_KEYS)[number], string | null>;
export type PersonalValues = Record<"firstName" | (typeof PERSONAL_KEYS)[number], string>;

/** O que vale como nome do contato: nome e sobrenome juntos. */
export const fullName = (first: string, last: string) => `${first} ${last}`.trim().replace(/\s+/g, " ");

/** Separa o nome para o formulário. Nome trocado em outra tela não bate com o sobrenome: vai inteiro. */
export function personalValues(name: string | null, data: Partial<PersonalData>): PersonalValues {
  const full = name?.trim() ?? "";
  const last = data.lastName && full.endsWith(` ${data.lastName}`) ? data.lastName : "";
  const values = Object.fromEntries(PERSONAL_KEYS.map((key) => [key, data[key] ?? ""])) as Record<(typeof PERSONAL_KEYS)[number], string>;
  return { ...values, firstName: last ? full.slice(0, -last.length).trim() : full, lastName: last };
}

export function readPersonalForm(form: FormData): { name: string; data: PersonalData } | { error: string } {
  const parsed = personalSchema.safeParse(Object.fromEntries(["firstName", ...PERSONAL_KEYS].map((key) => [key, String(form.get(key) ?? "")])));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira as informações." };
  const { firstName, ...data } = parsed.data;
  const name = fullName(firstName, data.lastName);
  if (name.length > CONTACT_NAME_MAX) return { error: `Nome e sobrenome muito longos (máx. ${CONTACT_NAME_MAX} caracteres)` };
  return { name, data: { ...data, lastName: data.lastName || null } };
}
