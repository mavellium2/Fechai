import { prisma } from "@/lib/prisma";
import { fieldByKey, parseFieldValue, type BusinessHours, type Service } from "@/modules/agent-profile/fields";
import { nicheOfTenant, setProfileField, valuesOf, type Origin } from "@/modules/agent-profile/service";
import type { BusinessFacts, BusinessFactsPatch, BusinessProfileService, FactsOrigin } from "./types";

/** Origem da ficha para cada origem dos fatos. Só o material lido de arquivo/site entra "a confirmar". */
const ORIGIN: Record<FactsOrigin, { origin: Origin; confirmed: boolean }> = {
  dono: { origin: "form", confirmed: true },
  assistente: { origin: "chat", confirmed: true },
  material: { origin: "fonte", confirmed: false },
  migracao: { origin: "form", confirmed: true },
};

const FACT_KEYS = ["address", "services", "payment", "insurances", "businessHours"] as const;

export const EMPTY_FACTS: BusinessFacts = { address: null, services: [], payment: [], insurances: [], businessHours: {} };

/** Aceita só o que a ficha aceitaria; valor inválido vira vazio em vez de derrubar a leitura. */
function tolerant<T>(key: (typeof FACT_KEYS)[number], raw: unknown, niche: Awaited<ReturnType<typeof nicheOfTenant>>, empty: T): T {
  const field = fieldByKey(key, niche);
  if (!field || raw == null) return empty;
  const parsed = parseFieldValue(field, raw, true);
  return parsed.ok ? (parsed.value as T) : empty;
}

export async function getBusinessFacts(tenantId: string): Promise<BusinessFacts> {
  const [row, niche] = await Promise.all([prisma.agentProfile.findUnique({ where: { tenantId } }), nicheOfTenant(tenantId)]);
  if (!row) return { ...EMPTY_FACTS };
  const values = valuesOf(row, niche);
  return {
    address: tolerant<string | null>("address", values.address, niche, null),
    services: tolerant<Service[]>("services", values.services, niche, []),
    payment: tolerant<string[]>("payment", values.payment, niche, []),
    insurances: tolerant<string[]>("insurances", values.insurances, niche, []),
    businessHours: tolerant<BusinessHours>("businessHours", values.businessHours, niche, {}),
  };
}

const isEmpty = (value: unknown) =>
  value == null || (Array.isArray(value) && value.length === 0) || (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0) || value === "";

export async function saveBusinessFacts(
  tenantId: string,
  patch: BusinessFactsPatch,
  origin: FactsOrigin,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { origin: profileOrigin, confirmed } = ORIGIN[origin];
  for (const key of FACT_KEYS) {
    const value = patch[key];
    if (value === undefined) continue;
    // Só o dono apaga (a ficha só aceita `null` com a origem dele).
    if (isEmpty(value) && origin !== "dono") return { ok: false, error: `Só o dono pode esvaziar "${key}".` };
    const result = await setProfileField(tenantId, { field: key, value: isEmpty(value) ? null : value, origin: profileOrigin, confirmed, custom: origin === "dono" });
    if (!result.ok) return { ok: false, error: `Não gravei "${fieldByKey(key, await nicheOfTenant(tenantId))?.label ?? key}": ${result.error}` };
  }
  return { ok: true };
}

export async function agentsReadingProfile(tenantId: string): Promise<{ id: string; name: string }[]> {
  return prisma.agent.findMany({
    where: { tenantId, archived: false },
    select: { id: true, name: true },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
}

export const businessProfileService: BusinessProfileService = { getBusinessFacts, saveBusinessFacts, agentsReadingProfile };
