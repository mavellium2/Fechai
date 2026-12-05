import { z } from "zod";

/** Funções das pessoas dos clientes. Importável por client component. */

export type JobRole = { id: string; name: string; prefix: string | null; prefixFeminine: string | null };

/** Criadas quando o sistema ainda não tem nenhuma; o resto o admin cadastra. */
export const DEFAULT_ROLE_NAMES = ["Dono", "Sócio", "Gestor", "Profissional", "Recepção", "CRC"] as const;

export const roleKey = (name: string) =>
  name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

export const roleName = z.string().trim().min(2, "Informe o nome da função").max(60).transform((value) => value.replace(/\s+/g, " "));
const prefix = z.string().trim().max(20, "Prefixo com no máximo 20 caracteres").transform((value) => value || null);
export const roleSchema = z.object({ name: roleName, prefix, prefixFeminine: prefix });
export type RoleInput = z.input<typeof roleSchema>;

/** As funções de uma pessoa, na ordem em que foram escolhidas. */
export const rolesOf = (ids: string[], roles: JobRole[]) => ids.flatMap((id) => roles.find((role) => role.id === id) ?? []);

/** A primeira função com prefixo é a que aparece no nome. */
export const prefixRole = (ids: string[], roles: JobRole[]) => rolesOf(ids, roles).find((role) => role.prefix || role.prefixFeminine) ?? null;

/** Função com uma forma para cada sexo ("Dr." e "Dra."). */
export const dependsOnSex = (role: JobRole) => Boolean(role.prefix && role.prefixFeminine && role.prefix !== role.prefixFeminine);

/**
 * Nome como aparece: com o prefixo da função, sem repetir um que já foi
 * digitado. Se a forma depende do sexo e ele não foi informado, o nome fica
 * como está: melhor sem prefixo do que com o errado.
 */
export function displayName(person: { name: string; jobRoleIds: string[]; sex: string | null }, roles: JobRole[]) {
  const role = prefixRole(person.jobRoleIds, roles);
  if (!role || (dependsOnSex(role) && !person.sex)) return person.name;
  const forms = [role.prefix, role.prefixFeminine].filter((form): form is string => Boolean(form));
  const chosen = (person.sex === "feminino" ? role.prefixFeminine ?? role.prefix : role.prefix ?? role.prefixFeminine)!;
  const typed = forms.find((form) => person.name.toLowerCase().startsWith(`${form.toLowerCase()} `));
  return `${chosen} ${typed ? person.name.slice(typed.length + 1).trim() : person.name}`;
}
