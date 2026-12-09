import { prisma } from "@/lib/prisma";
import { parseServiceArea, serviceAreaFormSchema, type ServiceArea } from "./service-area";
import { logProtectedFailure } from "@/lib/protected-log";

/** Área de atendimento do tenant, ou `null` se não foi configurada (ou está ilegível). Nunca lança. */
export async function getServiceArea(tenantId: string): Promise<ServiceArea | null> {
  try {
    const row = await prisma.tenantServiceArea.findUnique({ where: { tenantId }, select: { baseCity: true, cities: true } });
    return parseServiceArea(row);
  } catch {
    logProtectedFailure("[lead-insights] área de atendimento indisponível");
    return null;
  }
}

export type SaveServiceAreaResult = { ok: true; area: ServiceArea } | { ok: false; error: string };

/** Valida o formulário e grava. Quem chama já checou sessão e tenant. */
export async function saveServiceArea(tenantId: string, form: { baseCity: unknown; cities: unknown }): Promise<SaveServiceAreaResult> {
  const parsed = serviceAreaFormSchema.safeParse({ baseCity: form.baseCity ?? "", cities: form.cities ?? "" });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const { baseCity, cities } = parsed.data;
  await prisma.tenantServiceArea.upsert({
    where: { tenantId },
    create: { tenantId, baseCity, cities },
    update: { baseCity, cities },
  });
  return { ok: true, area: { baseCity, cities } };
}
