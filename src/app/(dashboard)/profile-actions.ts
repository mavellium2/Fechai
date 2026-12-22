"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { payloadTooLarge } from "@/lib/rate-limit";
import { profilePrompt } from "@/modules/signup/profile-prompt";
import { personalSchema, readSurvey, tomorrow, validChoices } from "@/modules/signup/progressive-profile";

type Result = { ok: boolean; error?: string; info?: string };
export async function saveProfileAnswer(_previous: Result | null, form: FormData): Promise<Result> {
  const { member, tenantId } = await requirePermission("perfil:responder");
  const tooLarge = payloadTooLarge(form);
  if (tooLarge) return { ok: false, error: tooLarge };
  const now = Date.now();
  const current = await profilePrompt(member, now);
  const stale = { ok: false, error: "Esta pergunta mudou. Atualize a página." };
  if (!current) return stale;
  const { prompt, previous } = current;
  const later = form.get("intent") === "later";
  const nextAt = tomorrow(now);
  const equals = previous ?? Prisma.DbNull;
  if (prompt.kind === "personal") {
    if (form.get("key") !== "personal") return stale;
    // A função dita no cadastro vale: a janela não pergunta de novo.
    const parsed = personalSchema.safeParse({
      job: prompt.knownJob ?? form.get("job"), tenure: form.get("tenure"), age: form.get("age") || undefined,
    });
    if (!later && !parsed.success) {
      return { ok: false, error: prompt.knownJob ? "Escolha há quanto tempo trabalha nessa função." : "Escolha sua função e há quanto tempo trabalha nela." };
    }
    const saved = await prisma.user.updateMany({
      where: { id: member.userId, tenantId, active: true, workProfile: { equals } },
      data: { workProfile: later ? { nextAt } : { ...parsed.data, nextAt } },
    });
    if (!saved.count) return stale;
  } else {
    await requirePermission("conta:gerenciar");
    const q = prompt.question;
    if (form.get("key") !== q.key) return stale;
    const values = form.getAll("answer").map(String);
    if (!later && !validChoices(q, values)) return { ok: false, error: "Escolha uma opção válida." };
    const { answers } = readSurvey(previous);
    if (!later) answers[q.key] = values;
    const saved = await prisma.tenant.updateMany({
      where: { id: tenantId, status: "active", clinicSurvey: { equals } },
      data: { clinicSurvey: { answers, nextAt } },
    });
    if (!saved.count) return stale;
  }
  revalidatePath("/", "layout");
  return { ok: true, info: later ? "Pergunta adiada por 24 horas." : "Resposta salva." };
}
