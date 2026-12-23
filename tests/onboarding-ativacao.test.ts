import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  session: { id: "s1", status: "conectando" },
  tenant: { name: "Clínica Exemplo", status: "active", onboardingCompleted: false, metaWhatsappEnabled: false, evolutionWhatsappEnabled: true },
  agent: { id: "a1", name: "Agente", enabled: true },
  channels: [] as Record<string, unknown>[],
  live: { status: "connected", exists: true, reachable: true },
  permission: true,
}));

const prisma = vi.hoisted(() => ({
  onboardingSession: {
    findUnique: vi.fn(async () => ({ ...db.session })),
    updateMany: vi.fn(async ({ data }: { data: { status?: string } }) => {
      if (data.status) db.session.status = data.status;
      return { count: 1 };
    }),
  },
  onboardingMessage: { create: vi.fn(async ({ data }: { data: object }) => ({ id: "m1", options: null, ...data })) },
  tenant: {
    findUnique: vi.fn(async () => ({ ...db.tenant })),
    update: vi.fn(async ({ data }: { data: object }) => Object.assign(db.tenant, data)),
  },
  agent: {
    findFirst: vi.fn(async () => ({ ...db.agent })),
    update: vi.fn(async ({ data }: { data: object }) => Object.assign(db.agent, data)),
  },
  whatsappInstance: { findFirst: vi.fn(async () => null) },
  $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
}));

const sendMail = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
const recordAudit = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("@/lib/mail", () => ({ sendMail }));
vi.mock("@/modules/audit/log", () => ({ recordAudit }));
vi.mock("@/modules/auth/email-verification", () => ({ pendingEmailOwner: vi.fn(async () => null) }));
vi.mock("@/modules/whatsapp", () => ({ getWhatsAppProvider: () => ({ isConfigured: () => true }) }));
vi.mock("@/modules/whatsapp/meta-config", () => ({
  WHATSAPP_PROVIDER_SELECT: {},
  getWhatsAppProviderForInstance: () => ({ isConfigured: () => true, getConnectionState: async () => db.live }),
}));
vi.mock("@/modules/whatsapp/instances", async (original) => ({
  ...(await original<typeof import("@/modules/whatsapp/instances")>()),
  listWhatsappChannels: vi.fn(async () => db.channels),
}));
vi.mock("@/modules/onboarding-chat/session", () => ({
  chatOnboardingEnabled: () => process.env.ONBOARDING_CHAT !== "0",
  toChatMessage: (m: object) => m,
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: vi.fn(async () => ({ allowed: true })) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", () => {
  class PermissionDeniedError extends Error {}
  return {
    PermissionDeniedError,
    requirePermission: vi.fn(async () => {
      if (!db.permission) throw new PermissionDeniedError("Sem permissão para esta ação.");
      return { tenantId: "t1", member: { impersonating: false } };
    }),
  };
});

import { POST } from "@/app/api/onboarding/whatsapp/route";
import { requirePermission } from "@/lib/session";

const post = async (action: string) => {
  const res = await POST(
    new Request("http://teste.local/api/onboarding/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }),
  );
  return { status: res.status, body: await res.json() };
};

const qrChannel = { id: "w1", provider: "evolution", status: "connected", externalId: "instancia-teste", agentReplies: true };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ONBOARDING_CHAT", "1");
  vi.stubEnv("ONBOARDING_ALERT_EMAIL", "alerta@exemplo.test");
  db.session.status = "conectando";
  db.tenant.status = "active";
  db.tenant.onboardingCompleted = false;
  db.tenant.metaWhatsappEnabled = false;
  db.agent.enabled = true;
  db.channels = [];
  db.live = { status: "connected", exists: true, reachable: true };
  db.permission = true;
});

describe("porteira da rota", () => {
  it("some com a chave desligada e recusa quem não gerencia a conta", async () => {
    vi.stubEnv("ONBOARDING_CHAT", "0");
    expect((await post("activate")).status).toBe(404);
    vi.stubEnv("ONBOARDING_CHAT", "1");
    db.permission = false;
    expect((await post("activate")).status).toBe(403);
    expect(requirePermission).toHaveBeenCalledWith("conta:gerenciar");
    expect(prisma.agent.update).not.toHaveBeenCalled();
  });
});

describe("conexão", () => {
  it("mantém o agente desligado enquanto se conecta", async () => {
    const res = await post("sync");
    expect(res.body.state).toMatchObject({ status: "conectando", connected: false });
    expect(db.agent.enabled).toBe(false);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("conectar passa para 'conectado', avisa a Mavellium uma vez e não ativa", async () => {
    db.channels = [qrChannel];
    expect((await post("sync")).body.state).toMatchObject({ status: "conectado", connected: true });
    await post("sync");
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(db.agent.enabled).toBe(false);
    expect(db.tenant.onboardingCompleted).toBe(false);
  });

  it("o agente fica desligado até ativar, mesmo com a descoberta concluída (onboardingCompleted não conta)", async () => {
    db.tenant.onboardingCompleted = true;
    await post("sync");
    expect(db.agent.enabled).toBe(false);
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ event: "agent.updated", after: { enabled: false } }));
  });

  it("não olha o agente de outra conta: a busca leva o tenantId", async () => {
    await post("sync");
    expect(prisma.agent.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "t1", archived: false } }));
    expect(prisma.agent.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "a1", tenantId: "t1" } }));
  });
});

describe("ativação", () => {
  beforeEach(() => {
    db.session.status = "conectado";
    db.agent.enabled = false;
    db.channels = [qrChannel];
  });

  it("liga o agente, conclui e registra", async () => {
    expect((await post("activate")).status).toBe(200);
    expect(db.agent.enabled).toBe(true);
    expect(db.session.status).toBe("ativo");
    expect(db.tenant.onboardingCompleted).toBe(true);
    expect(prisma.onboardingSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ tenantId: "t1" }), data: expect.objectContaining({ completedAt: expect.any(Date) }) }),
    );
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ event: "agent.updated", after: { enabled: true } }));
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("recusa antes de o agente estar configurado", async () => {
    db.session.status = "testando";
    expect((await post("activate")).status).toBe(409);
    expect(db.agent.enabled).toBe(false);
  });

  it("recusa sem número, com número caído no provedor ou com a Meta não liberada", async () => {
    db.channels = [];
    expect((await post("activate")).status).toBe(409);
    db.channels = [qrChannel];
    db.live = { status: "disconnected", exists: true, reachable: true };
    expect((await post("activate")).status).toBe(409);
    db.live = { status: "connected", exists: true, reachable: true };
    db.channels = [{ ...qrChannel, provider: "meta" }];
    expect((await post("activate")).status).toBe(409);
    expect(db.agent.enabled).toBe(false);
    expect(db.tenant.onboardingCompleted).toBe(false);
  });

  it("recusa conta suspensa e não religa o agente num clique repetido", async () => {
    db.tenant.status = "suspended";
    expect((await post("activate")).status).toBe(409);
    db.tenant.status = "active";
    db.session.status = "ativo";
    expect((await post("activate")).status).toBe(200);
    expect(db.agent.enabled).toBe(false);
  });
});

describe("depois e ajuda", () => {
  it("'Conectar depois' adia com o agente desligado, sem depender de onboardingCompleted", async () => {
    db.tenant.onboardingCompleted = true;
    expect((await post("later")).status).toBe(200);
    expect(db.agent.enabled).toBe(false);
    expect(db.session.status).toBe("conectando");
    expect(prisma.onboardingSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ tenantId: "t1" }), data: { completedAt: expect.any(Date) } }),
    );
  });

  it("'Conectar depois' também vale logo depois do teste", async () => {
    db.session.status = "testando";
    expect((await post("later")).status).toBe(200);
    expect(db.session.status).toBe("testando");
    expect(prisma.onboardingSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { completedAt: expect.any(Date) } }));
  });

  it("'Conectar depois' não mexe em quem já ativou, nem em sessão ainda na descoberta", async () => {
    db.agent.enabled = true;
    db.session.status = "ativo";
    expect((await post("later")).status).toBe(200);
    expect(db.agent.enabled).toBe(true);
    expect(prisma.onboardingSession.updateMany).not.toHaveBeenCalled();
    db.session.status = "coletando";
    expect((await post("later")).status).toBe(409);
  });

  it("ativar depois de adiar funciona e não exige onboardingCompleted antes", async () => {
    db.session.status = "conectado";
    db.channels = [qrChannel];
    db.agent.enabled = false;
    db.tenant.onboardingCompleted = true;
    await post("later");
    expect((await post("activate")).status).toBe(200);
    expect(db.agent.enabled).toBe(true);
    expect(db.session.status).toBe("ativo");
  });

  it("pedido de ajuda fica na conversa e avisa a Mavellium", async () => {
    const res = await post("help");
    expect(res.body.message).toMatchObject({ tenantId: "t1", sessionId: "s1", role: "assistant" });
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: "alerta@exemplo.test" }));
  });
});
