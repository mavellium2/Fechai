import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session", () => ({ requirePermission: auth }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const url = process.env.PROFILE_TEST_DATABASE_URL;
it.skipIf(!url)("grava o próprio perfil, isola contas e restringe as perguntas da clínica ao dono", async () => {
  const target = new URL(url!);
  if (!["localhost", "127.0.0.1"].includes(target.hostname) || !target.pathname.endsWith("_test") ||
    !["postgres:", "postgresql:"].includes(target.protocol)) throw Error("Use um banco local de teste.");
  vi.stubEnv("DATABASE_URL", url!);
  const { prisma } = await import("@/lib/prisma");
  const { profilePrompt } = await import("@/modules/signup/profile-prompt");
  const { saveProfileAnswer } = await import("@/app/(dashboard)/profile-actions");
  const { getClientProfile } = await import("@/modules/client-profile/service");
  const tenantId = randomUUID();
  const second = randomUUID();
  try {
    await prisma.tenant.createMany({ data: [tenantId, second].map(id => ({ id, name: "Teste", businessSegment: "odontologia" })) });
    const user = await prisma.user.create({ data: { tenantId, email: tenantId + "@example.test", teamRole: "OWNER", jobFunction: "dono_dentista" } });
    const member = { tenantId, userId: user.id, actorUserId: user.id, teamRole: "OWNER", impersonating: false } as const;
    auth.mockResolvedValue({ member, tenantId });
    expect(await profilePrompt({ ...member, impersonating: true })).toBeNull();
    expect(await profilePrompt({ ...member, tenantId: second })).toBeNull();
    // Quem disse no cadastro que é dono não é perguntado de novo.
    expect((await profilePrompt(member))?.prompt).toEqual({ kind: "personal", knownJob: "dono" });
    const form = new FormData();
    form.set("key", "personal");
    // Sem campo de função na tela: um valor forjado não troca o que veio do cadastro.
    form.set("job", "dentista");
    form.set("tenure", "1 a 3 anos");
    form.set("tenantId", second);
    expect((await saveProfileAnswer(null, form)).ok).toBe(true);
    expect(await profilePrompt(member)).toBeNull();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 86401000);
    expect(await profilePrompt({ ...member, teamRole: "AGENT" })).toBeNull();
    const next = (await profilePrompt(member))?.prompt;
    if (next?.kind !== "clinic") throw Error("Pergunta da clínica ausente");
    expect(next.question.key).toBe("ticket");
    form.set("key", "ticket");
    form.set("intent", "later");
    expect((await saveProfileAnswer(null, form)).ok).toBe(true);
    expect(await profilePrompt(member)).toBeNull();
    vi.setSystemTime(Date.now() + 86401000);
    expect((await profilePrompt(member))?.prompt).toEqual(next);
    form.delete("intent");
    form.set("answer", next.question.options[0].value);
    expect((await saveProfileAnswer(null, form)).ok).toBe(true);
    expect((await saveProfileAnswer(null, form)).ok).toBe(false);
    const profile = await getClientProfile(tenantId);
    expect(profile?.teamProfiles[0].workProfile).toMatchObject({ job: "dono" });
    expect(profile?.tenant.clinicSurvey).toMatchObject({ answers: { ticket: [form.get("answer")] } });
    expect((await getClientProfile(second))?.tenant.clinicSurvey).toBeNull();
  } finally {
    vi.useRealTimers();
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, second] } } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  }
}, 15000);
