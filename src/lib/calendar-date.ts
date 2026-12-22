import { z } from "zod";

/** Datas de calendário ("AAAA-MM-DD"), como nascimento e abertura: sem hora nem fuso. */

/** Dia que existe no calendário, de 1900 em diante. */
export function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) && value >= "1900-01-01";
}

export function isPastDate(value: string, now = new Date()) {
  return isCalendarDate(value) && new Date(`${value}T00:00:00Z`) <= now;
}

export const optionalPastDate = (message: string) =>
  z.string().trim().refine((value) => value === "" || isPastDate(value), message).transform((value) => value || null);

/** Anos completos em `today` ("AAAA-MM-DD"). */
export function ageOn(birthDate: string, today: string) {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return today.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

/** "1980-03-12" → "12/03/1980". */
export const calendarDateLabel = (value: string) => value.split("-").reverse().join("/");
