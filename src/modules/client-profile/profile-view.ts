import { roleKey, rolesOf, type JobRole } from "./roles";

/** Contas da tela Perfil. Datas de calendário em "AAAA-MM-DD"; sem Prisma. */

export const todayInBrazil = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);

const parts = (date: string) => date.split("-").map(Number) as [number, number, number];

/** Meses completos entre duas datas. */
export function monthsBetween(from: string, to: string) {
  const [fy, fm, fd] = parts(from);
  const [ty, tm, td] = parts(to);
  return Math.max(0, (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0));
}

export const yearsBetween = (from: string, to: string) => Math.floor(monthsBetween(from, to) / 12);

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "12 anos", "5 meses", "< 1 mês". */
export function durationLabel(from: string, to: string) {
  const months = monthsBetween(from, to);
  if (months >= 12) return plural(Math.floor(months / 12), "ano", "anos");
  return months ? plural(months, "mês", "meses") : "< 1 mês";
}

/** Próxima vez que o dia e mês da data se repetem. 29/02 vira 01/03 fora de ano bissexto. */
export function nextAnniversary(date: string, today: string) {
  const [year, month, day] = parts(date);
  const [currentYear] = parts(today);
  const on = (target: number) => new Date(Date.UTC(target, month - 1, day)).toISOString().slice(0, 10);
  const target = on(currentYear) >= today ? currentYear : currentYear + 1;
  const next = on(target);
  const inDays = Math.round((Date.parse(next) - Date.parse(today)) / 86_400_000);
  return { date: next, inDays, years: target - year };
}

export const ANNIVERSARY_WINDOW_DAYS = 60;

/** Aniversários de pessoas e da empresa nos próximos dias, o mais perto primeiro. */
export function upcomingDates(people: { name: string; birthDate: string | null }[], foundedOn: string | null, today: string) {
  const all = [
    ...people.flatMap((person) => (person.birthDate ? [{ name: person.name, company: false, ...nextAnniversary(person.birthDate, today) }] : [])),
    ...(foundedOn ? [{ name: "Aniversário da empresa", company: true, ...nextAnniversary(foundedOn, today) }] : []),
  ];
  return all.filter((item) => item.inDays <= ANNIVERSARY_WINDOW_DAYS && item.years > 0).sort((a, b) => a.inDays - b.inDays);
}

const OWNER_ROLES = new Set(["dono", "dona", "socio", "socia"]);

/** Dono ou sócio, pela função cadastrada. */
export const isOwnerOrPartner = (person: { jobRoleIds: string[] }, roles: JobRole[]) =>
  rolesOf(person.jobRoleIds, roles).some((role) => OWNER_ROLES.has(roleKey(role.name)));

export const initialsOf = (name: string) => {
  const words = name.trim().split(/\s+/).filter((word) => !/^(dr|dra)\.?$/i.test(word));
  return [words[0], words.length > 1 ? words.at(-1) : ""].map((word) => word?.charAt(0) ?? "").join("").toUpperCase();
};
