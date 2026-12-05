import { z } from "zod";
import { calendarDateLabel, optionalPastDate } from "@/lib/calendar-date";
import { isValidPhone, onlyDigits } from "@/lib/br-lead";
import { TEAM_ROLE_LABELS, isTeamRoleKey } from "@/lib/permissions";
import { parseRelationship, type Relationship } from "./relationship";
import { roleKey, rolesOf, type JobRole } from "./roles";

/** Equipe do cliente: pessoas com e sem login. Importável por client component. */

export const SEXES = [
  { value: "masculino", label: "Masculino" },
  { value: "feminino", label: "Feminino" },
] as const;

export const BUYING_ROLES = [
  { value: "decisor", label: "Decisor" },
  { value: "influenciador", label: "Influenciador" },
  { value: "usuario", label: "Usuário" },
] as const;

export const PERSON_LABELS = {
  name: "Nome",
  email: "E-mail",
  phone: "Telefone",
  jobRoleIds: "Função",
  sex: "Sexo",
  birthDate: "Nascimento",
  buyingRole: "Na compra",
  contactRank: "Contato principal",
} as const;

const optional = <T extends string>(options: readonly { value: T }[]) =>
  z.union([z.literal(""), z.enum(options.map((item) => item.value) as [T, ...T[]])]).transform((value) => (value || null) as T | null);

export const personSchema = z.object({
  /** Linha já gravada; null para quem ainda não tem. */
  id: z.string().min(1).nullable(),
  userId: z.string().min(1).nullable(),
  name: z.string().trim().min(2, "Informe o nome").max(120),
  email: z.union([z.literal(""), z.string().trim().toLowerCase().email("E-mail inválido")]).transform((value) => value || null),
  phone: z.string().trim()
    .refine((value) => value === "" || isValidPhone(value), "Telefone inválido: use DDD e número")
    .transform((value) => onlyDigits(value) || null),
  jobRoleIds: z.array(z.string().min(1)).max(10, "No máximo 10 funções").transform((ids) => [...new Set(ids)]),
  sex: optional(SEXES),
  birthDate: optionalPastDate("Data de nascimento inválida"),
  buyingRole: optional(BUYING_ROLES),
  /** Posição entre os contatos principais ("1" = falar primeiro); "" = não é. */
  contactRank: z.union([z.literal(""), z.string().regex(/^[1-9]\d?$/, "Posição inválida")]).transform((value) => (value ? Number(value) : null)),
});
export type PersonInput = z.input<typeof personSchema>;
export type PersonData = z.output<typeof personSchema>;

export type Person = {
  id: string | null;
  userId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  jobRoleIds: string[];
  sex: string | null;
  birthDate: string | null;
  buyingRole: string | null;
  /** Ordem entre os contatos principais; null = não é um deles. */
  contactRank: number | null;
  relationship: Relationship;
  /** Cargo no Fechai; null = sem login. */
  access: string | null;
  active: boolean;
  /** A do login quando há; senão a do cadastro. */
  avatarUrl: string | null;
};

type Login = { id: string; name: string | null; email: string; phone: string | null; teamRole: string; active: boolean; avatarUrl?: string | null };
type Row = { id: string; userId: string | null; name: string; email: string | null; phone: string | null; jobRoleIds: string[]; sex: string | null; birthDate: string | null; buyingRole: string | null; contactRank: number | null; relationship?: unknown; avatarUrl?: string | null };

/**
 * Uma linha por pessoa: logins e cadastros se juntam pelo vínculo ou, quando a
 * pessoa ganhou login depois, pelo mesmo e-mail. Contatos principais vêm primeiro, na ordem.
 */
export function mergePeople(logins: Login[], rows: Row[]): Person[] {
  const free = rows.filter((row) => !row.userId);
  const used = new Set<string>();
  const withLogin = logins.map((login): Person => {
    const row = rows.find((item) => item.userId === login.id)
      ?? free.find((item) => !used.has(item.id) && item.email?.toLowerCase() === login.email.toLowerCase());
    if (row) used.add(row.id);
    return {
      id: row?.id ?? null,
      userId: login.id,
      name: login.name?.trim() || row?.name || login.email,
      email: login.email,
      phone: row ? row.phone : login.phone,
      jobRoleIds: row?.jobRoleIds ?? [],
      sex: row?.sex ?? null,
      birthDate: row?.birthDate ?? null,
      buyingRole: row?.buyingRole ?? null,
      contactRank: row?.contactRank ?? null,
      relationship: parseRelationship(row?.relationship),
      access: isTeamRoleKey(login.teamRole) ? TEAM_ROLE_LABELS[login.teamRole] : login.teamRole,
      active: login.active,
      avatarUrl: login.avatarUrl ?? row?.avatarUrl ?? null,
    };
  });
  const without = rows
    .filter((row) => !used.has(row.id) && !logins.some((login) => login.id === row.userId))
    .map((row): Person => ({ ...row, relationship: parseRelationship(row.relationship), userId: null, access: null, active: true, avatarUrl: row.avatarUrl ?? null }));
  return [...withLogin, ...without].sort((a, b) => (a.contactRank ?? Infinity) - (b.contactRank ?? Infinity) || a.name.localeCompare(b.name, "pt-BR"));
}

/** Primeiro nome, sem um "Dr." digitado junto: o rótulo curto da pessoa no menu. */
export const shortName = (name: string) => name.trim().split(/\s+/).find((word) => !/^(dr|dra)\.?$/i.test(word)) ?? name;

/** Os contatos principais, na ordem de abordagem. */
export const mainContacts = <T extends { contactRank: number | null }>(people: T[]) =>
  people.filter((person) => person.contactRank).sort((a, b) => a.contactRank! - b.contactRank!);

/**
 * Nova ordem dos contatos depois de pôr `target` na posição pedida (null tira da
 * lista). Quem estava dali para baixo desce uma posição.
 */
export function orderContacts<T extends { contactRank: number | null }>(others: T[], target: T, position: number | null) {
  const list = mainContacts(others);
  if (position) list.splice(Math.min(position, list.length + 1) - 1, 0, target);
  return list;
}

/** Valor de um campo da pessoa em texto, para a tela e o histórico. */
export function personText(field: keyof typeof PERSON_LABELS, value: unknown, roles: JobRole[] = []): string | null {
  if (field === "contactRank") return value ? `${value}º` : "não";
  if (field === "jobRoleIds") return rolesOf(value as string[] ?? [], roles).map((role) => role.name).join(", ") || null;
  if (!value) return null;
  if (field === "sex") return SEXES.find((item) => item.value === value)?.label ?? String(value);
  if (field === "birthDate") return calendarDateLabel(String(value));
  if (field === "buyingRole") return BUYING_ROLES.find((item) => item.value === value)?.label ?? String(value);
  return String(value);
}

const PARTICLES = new Set(["de", "da", "do", "das", "dos", "e"]);
const nameWords = (name: string) => roleKey(name).split(" ").filter((word) => word && !PARTICLES.has(word) && !/^(dr|dra)\.?$/.test(word));

/**
 * O mesmo nome, mesmo escrito de outro jeito: sem acento e caixa, ou uma versão
 * mais curta com o mesmo primeiro nome ("Calebe Junior" e "CALEBE SOUZA JUNIOR").
 */
export function samePersonName(a: string, b: string) {
  const [short, long] = [nameWords(a), nameWords(b)].sort((x, y) => x.length - y.length) as [string[], string[]];
  if (!short.length || short[0] !== long[0]) return false;
  if (short.length === 1) return long.length === 1;
  return short.every((word) => long.includes(word));
}

/** "ANA DE SOUZA" → "Ana de Souza": o cadastro da Receita vem em caixa alta. */
export const properName = (name: string) => name.toLocaleLowerCase("pt-BR").split(/\s+/).filter(Boolean)
  .map((word, index) => (index > 0 && PARTICLES.has(word) ? word : word.charAt(0).toLocaleUpperCase("pt-BR") + word.slice(1)))
  .join(" ");

/** Separa os sócios que faltam cadastrar dos que já estão na equipe. */
export function splitPartners(partners: string[], existing: string[]) {
  const add: string[] = [];
  const found: string[] = [];
  for (const partner of partners.map(properName).filter((name) => name.length >= 2)) {
    if ([...existing, ...add].some((name) => samePersonName(name, partner))) found.push(partner);
    else add.push(partner);
  }
  return { add, found };
}
