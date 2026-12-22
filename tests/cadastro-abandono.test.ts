import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  signupDraft: { deleteMany: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() },
  whatsappInstance: { findFirst: vi.fn() },
  user: { findUnique: vi.fn() },
  invitation: { findFirst: vi.fn() },
}));
const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/mail", () => ({ isMailConfigured: () => false, sendMail: vi.fn() }));
vi.mock("@/lib/app-url", () => ({ appBaseUrl: async () => "https://app.test" }));
vi.mock("@/modules/whatsapp", () => ({ getWhatsAppProvider: () => ({ sendMessage: send }) }));

import { draftToken, readDraft } from "@/modules/signup/draft";
import { draftFormSchema } from "@/modules/signup/draft-form";
import { scanSignupFollowUps } from "@/modules/signup/follow-up";
import { signupBlock } from "@/modules/signup/gate";
import { checkAnswers, SIGNUP_FLOWS } from "@/modules/signup/questions";

const noon = new Date("2026-12-09T15:00:00Z"); // 12h em São Paulo
const draft = { id: "d1", email: "ana@exemplo.test", name: "Ana Souza", phone: "(11) 98765-4321" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("AUTH_SECRET", "segredo-de-teste");
  vi.stubEnv("AUTH_URL", "https://app.test");
  db.signupDraft.findMany.mockResolvedValue([draft]);
  db.signupDraft.updateMany.mockResolvedValue({ count: 1 });
  db.whatsappInstance.findFirst.mockResolvedValue({ externalId: "plataforma" });
  db.user.findUnique.mockResolvedValue(null);
  db.invitation.findFirst.mockResolvedValue(null);
});

describe("quem não abre empresa nova", () => {
  it("quem tem conta, quem foi convidado e a recepção", async () => {
    expect(await signupBlock("ana@exemplo.test", "gerente")).toBeNull();
    expect(await signupBlock("ana@exemplo.test", "recepcao")).toBe("needs_invite");
    db.invitation.findFirst.mockResolvedValue({ id: "i", tenantId: "t", tenant: { name: "Aurora" } });
    expect(await signupBlock("ana@exemplo.test", "recepcao")).toBe("invited_no_mail");
    db.user.findUnique.mockResolvedValue({ id: "u" });
    expect(await signupBlock("ana@exemplo.test", "gerente")).toBe("has_account");
  });
});

describe("cadastro pela metade", () => {
  it("o token só abre o rascunho que assinou", async () => {
    await readDraft(draftToken("d1"));
    expect(db.signupDraft.findUnique).toHaveBeenCalledWith({ where: { id: "d1" } });
    expect(await readDraft("d2.assinatura")).toBeNull();
  });

  it("nunca guarda a senha", () => {
    expect(draftFormSchema.parse({ email: "ana@exemplo.test", password: "x" })).not.toHaveProperty("password");
  });

  it("o follow-up fica desligado sem a conta configurada", async () => {
    expect(await scanSignupFollowUps(noon)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("manda uma vez, com o link para retomar, e não de madrugada", async () => {
    vi.stubEnv("SIGNUP_FOLLOWUP_TENANT_ID", "plataforma");
    expect(await scanSignupFollowUps(new Date("2026-12-09T05:00:00Z"))).toBe(0);
    expect(await scanSignupFollowUps(noon)).toBe(1);
    expect(send).toHaveBeenCalledWith("plataforma", "5511987654321", expect.stringContaining(`/cadastro?retomar=${draftToken("d1")}`));
    db.signupDraft.updateMany.mockResolvedValue({ count: 0 });
    expect(await scanSignupFollowUps(noon)).toBe(0);
  });
});

describe("tela 4 da clínica", () => {
  it("obriga só quem responde o WhatsApp e a maior dor", () => {
    expect(Object.keys(checkAnswers(SIGNUP_FLOWS.odontologia.routine, {}).errors)).toEqual(["whatsappOwner", "pains"]);
  });
});
