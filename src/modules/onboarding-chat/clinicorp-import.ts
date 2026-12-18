import { prisma } from "@/lib/prisma";
import { readClinicorpClinic } from "@/modules/scheduling/clinicorp";
import { treatmentsOf, type ClinicorpClinic } from "@/modules/scheduling/clinicorp-profile";
import { fieldByKey, type FieldKey, type ProfileView } from "@/modules/agent-profile/fields";
import { getProfile, setProfileField } from "@/modules/agent-profile/service";
import { nextQuestion } from "./discovery";
import { toChatMessage, type ChatMessage } from "./session";

/** Só preenche o que está vazio: o que a pessoa já respondeu vale mais. */
export async function fillFromClinic(tenantId: string, clinic: ClinicorpClinic): Promise<FieldKey[]> {
  const found: [FieldKey, unknown][] = [
    ["address", clinic.address],
    ["businessHours", Object.keys(clinic.hours).length ? clinic.hours : null],
    ["services", clinic.specialties],
    ["treatments", treatmentsOf(clinic.specialties)],
    ["dentists", clinic.dentists],
  ];
  const before = await getProfile(tenantId);
  const filled: FieldKey[] = [];
  for (const [field, value] of found) {
    if (before.values[field] !== undefined || !value || (Array.isArray(value) && !value.length)) continue;
    if ((await setProfileField(tenantId, { field, value, origin: "clinicorp", confirmed: false })).ok) filled.push(field);
  }
  return filled;
}

export type ImportResult = { ok: true; message: ChatMessage; profile: ProfileView } | { ok: false; error: string };

/** Lê a clínica conectada, preenche a ficha e diz na conversa o que achou. */
export async function importClinicorp(tenantId: string, sessionId: string): Promise<ImportResult> {
  const clinic = await readClinicorpClinic(tenantId);
  if (!clinic) return { ok: false, error: "Não consegui ler o Clinicorp conectado. Confira em Integrações." };

  const filled = await fillFromClinic(tenantId, clinic);
  const profile = await getProfile(tenantId);
  const next = nextQuestion(profile);
  const labels = filled.map((key) => fieldByKey(key, "odontologia")!.label.toLowerCase());
  const summary = labels.length
    ? `Puxei do Clinicorp: ${labels.join(", ")}. Está marcado como “A confirmar” para você conferir.`
    : "Não achei no Clinicorp nada que já não estivesse na ficha, então seguimos pela conversa.";
  const saved = await prisma.onboardingMessage.create({
    data: { tenantId, sessionId, role: "assistant", content: `${summary}\n\n${next.content}`, options: next.options ?? undefined },
  });
  return { ok: true, message: toChatMessage(saved), profile };
}
