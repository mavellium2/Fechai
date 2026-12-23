import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { fieldByKey, fieldsFor, isFilled, nicheOf, parseFieldValue, discoveryProgress, type FieldDef, type Niche, type ProfileValues, type ProfileView } from "./fields";

export type Origin = "chat" | "form" | "cadastro" | "clinicorp" | "fonte";

/** Em `imported`, o que veio de site ou arquivo leva este prefixo (sem coluna nova). */
const FROM_SOURCE = "fonte:";

type ProfileRow = Prisma.AgentProfileGetPayload<object>;

export function valuesOf(row: ProfileRow | null, niche: Niche): ProfileValues {
  if (!row) return {};
  const stored = (row.nicheFields ?? {}) as Record<string, unknown>;
  const values: ProfileValues = {};
  for (const field of fieldsFor(niche)) {
    const value = field.niche ? stored[field.key] : (row as unknown as Record<string, unknown>)[field.key];
    if (isFilled(value)) values[field.key] = value;
  }
  return values;
}

function viewOf(row: ProfileRow | null, niche: Niche): ProfileView {
  const values = valuesOf(row, niche);
  const unconfirmed = row?.unconfirmed ?? [];
  const marks = row?.imported ?? [];
  return {
    niche,
    values,
    unconfirmed,
    progress: discoveryProgress(values, unconfirmed, niche),
    imported: marks.filter((key) => !key.startsWith(FROM_SOURCE)),
    fromSource: marks.filter((key) => key.startsWith(FROM_SOURCE)).map((key) => key.slice(FROM_SOURCE.length)),
  };
}

/** O roteiro sai do segmento escolhido no cadastro. */
export async function nicheOfTenant(tenantId: string): Promise<Niche> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { businessSegment: true } });
  return nicheOf(tenant?.businessSegment);
}

export async function getProfile(tenantId: string): Promise<ProfileView> {
  const [row, niche] = await Promise.all([prisma.agentProfile.findUnique({ where: { tenantId } }), nicheOfTenant(tenantId)]);
  return viewOf(row, niche);
}

export type SetResult = { ok: true; profile: ProfileView; field: FieldDef } | { ok: false; error: string };

/**
 * Única porta de escrita da ficha. Valida, protege o que o cliente editou à mão,
 * grava e deixa a trilha. `value: null` apaga (só pela ficha).
 */
export async function setProfileField(
  tenantId: string,
  input: { field: string; value: unknown; origin: Origin; confirmed: boolean; custom?: boolean },
): Promise<SetResult> {
  const niche = await nicheOfTenant(tenantId);
  const field = fieldByKey(input.field, niche);
  if (!field) return { ok: false, error: `Campo desconhecido: ${input.field}.` };

  const erase = input.value === null && input.origin === "form";
  const parsed = erase ? ({ ok: true, value: null } as const) : parseFieldValue(field, input.value, input.custom || input.origin === "form");
  if (!parsed.ok) return parsed;

  if (input.origin === "chat" && field.sensitive && !input.confirmed) {
    return { ok: false, error: `"${field.label}" é sensível: pergunte ao cliente e só grave com confirmed: true depois que ele confirmar.` };
  }

  // Conteúdo de terceiro (site, arquivo) nunca decide campo sensível nem se dá por confirmado.
  if (input.origin === "fonte" && (field.sensitive || input.confirmed)) {
    return { ok: false, error: `"${field.label}" não pode ser preenchido por site ou arquivo.` };
  }

  const row = await prisma.agentProfile.upsert({ where: { tenantId }, create: { tenantId }, update: {} });
  if (input.origin === "fonte" && valuesOf(row, niche)[field.key] !== undefined) {
    return { ok: false, error: `"${field.label}" já está preenchido.` };
  }
  if (input.origin !== "form" && row.manual.includes(field.key) && !input.confirmed) {
    return { ok: false, error: `O cliente editou "${field.label}" à mão. Pergunte antes de mudar e grave com confirmed: true.` };
  }

  const confirmed = input.origin === "form" || input.confirmed;
  const unconfirmed = row.unconfirmed.filter((key) => key !== field.key);
  if (!confirmed) unconfirmed.push(field.key);
  const manual = row.manual.filter((key) => key !== field.key);
  if (input.origin === "form" && !erase) manual.push(field.key);
  const imported = (row.imported ?? []).filter((key) => key !== field.key && key !== FROM_SOURCE + field.key);
  if (input.origin === "clinicorp" && !confirmed) imported.push(field.key);
  if (input.origin === "fonte") imported.push(FROM_SOURCE + field.key);

  const before = valuesOf(row, niche)[field.key];
  const column: Record<string, unknown> = {};
  if (field.niche) {
    const niche = { ...((row.nicheFields ?? {}) as Record<string, unknown>) };
    if (erase) delete niche[field.key];
    else niche[field.key] = parsed.value;
    column.nicheFields = niche;
  } else {
    column[field.key] = erase ? (field.kind === "text" || field.kind === "choice" ? null : Prisma.DbNull) : parsed.value;
  }

  const json = (value: unknown) => (value == null ? Prisma.DbNull : (value as Prisma.InputJsonValue));
  const [updated] = await prisma.$transaction([
    prisma.agentProfile.update({ where: { tenantId }, data: { ...column, unconfirmed, manual, imported, version: { increment: 1 } } }),
    prisma.agentProfileChange.create({
      data: { tenantId, field: field.key, before: json(before), after: json(parsed.value), origin: input.origin, confirmed },
    }),
  ]);

  const profile = viewOf(updated, niche);
  await prisma.onboardingSession.updateMany({ where: { tenantId }, data: { progress: profile.progress } });
  return { ok: true, profile, field };
}
