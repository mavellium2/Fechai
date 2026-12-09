import { describe, expect, it, vi } from "vitest";
import {
  enforceTenantScope,
  inSystemScope,
  systemClient,
  systemScope,
  TenantScopeError,
  tenantScopedModels,
  tenantScopeMode,
  tenantScopeProblem,
  whereHasTenant,
} from "@/lib/tenant-scope";

describe("escopo obrigatório por conta (SEG-02)", () => {
  it("lista do DMMF os modelos que têm tenantId", () => {
    const models = tenantScopedModels();
    for (const model of ["Conversation", "Lead", "User", "WhatsappInstance", "Appointment", "AuditLog"]) {
      expect(models.has(model), model).toBe(true);
    }
    for (const model of ["Tenant", "Message", "BroadcastRecipient", "AiSetting", "LoginAttempt"]) {
      expect(models.has(model), model).toBe(false);
    }
  });

  it("aceita where com tenantId, chave composta, AND e OR com escopo em todos os ramos", () => {
    expect(whereHasTenant({ tenantId: "a" })).toBe(true);
    expect(whereHasTenant({ tenantId: { in: ["a", "b"] } })).toBe(true);
    expect(whereHasTenant({ tenantId: null })).toBe(true);
    expect(whereHasTenant({ tenantId_id: { tenantId: "a", id: "x" } })).toBe(true);
    expect(whereHasTenant({ AND: [{ status: "x" }, { tenantId: "a" }] })).toBe(true);
    expect(whereHasTenant({ AND: { tenantId: "a" } })).toBe(true);
    expect(whereHasTenant({ OR: [{ tenantId: "a" }, { tenantId: "b", id: "x" }] })).toBe(true);
  });

  it("recusa where sem conta, com tenantId undefined, só pela relação ou com OR parcial", () => {
    expect(whereHasTenant(undefined)).toBe(false);
    expect(whereHasTenant({ id: "x" })).toBe(false);
    expect(whereHasTenant({ tenantId: undefined, id: "x" })).toBe(false);
    expect(whereHasTenant({ conversation: { tenantId: "a" } })).toBe(false);
    expect(whereHasTenant({ OR: [{ tenantId: "a" }, { id: "x" }] })).toBe(false);
    expect(whereHasTenant({ OR: [] })).toBe(false);
    expect(whereHasTenant({ tenantId_id: { id: "x" } })).toBe(false);
  });

  it("confere where nas leituras, alterações, exclusões e upsert", () => {
    expect(tenantScopeProblem("Conversation", "findMany", {})).toMatch(/where/);
    expect(tenantScopeProblem("Conversation", "findUnique", { where: { id: "x" } })).toMatch(/where/);
    expect(tenantScopeProblem("Conversation", "findFirst", { where: { id: "x", tenantId: "a" } })).toBeNull();
    expect(tenantScopeProblem("Conversation", "update", { where: { id: "x" }, data: {} })).toMatch(/where/);
    expect(tenantScopeProblem("Conversation", "update", { where: { id: "x", tenantId: "a" }, data: {} })).toBeNull();
    expect(tenantScopeProblem("Lead", "deleteMany", { where: { phone: "1" } })).toMatch(/where/);
    expect(tenantScopeProblem("Lead", "count", { where: { tenantId: "a" } })).toBeNull();
    expect(tenantScopeProblem("Lead", "groupBy", { by: ["status"] })).toMatch(/where/);
    expect(tenantScopeProblem("Tag", "upsert", { where: { tenantId_key: { tenantId: "a", key: "k" } } })).toBeNull();
    expect(tenantScopeProblem("Tag", "upsert", { where: { id: "x" }, create: { tenantId: "a" } })).toMatch(/where/);
  });

  it("confere data nas criações, inclusive em lote", () => {
    expect(tenantScopeProblem("Lead", "create", { data: { tenantId: "a", phone: "1" } })).toBeNull();
    expect(tenantScopeProblem("Lead", "create", { data: { tenant: { connect: { id: "a" } } } })).toBeNull();
    expect(tenantScopeProblem("Lead", "create", { data: { phone: "1" } })).toMatch(/data/);
    expect(tenantScopeProblem("Lead", "createMany", { data: [{ tenantId: "a" }, { tenantId: "b" }] })).toBeNull();
    expect(tenantScopeProblem("Lead", "createMany", { data: [{ tenantId: "a" }, { phone: "1" }] })).toMatch(/data/);
    expect(tenantScopeProblem("Lead", "createMany", { data: [] })).toMatch(/data/);
  });

  it("não confere modelos sem tenantId", () => {
    expect(tenantScopeProblem("Tenant", "findMany", {})).toBeNull();
    expect(tenantScopeProblem("Message", "findMany", { where: { conversationId: "x" } })).toBeNull();
    expect(tenantScopeProblem(undefined, "findMany", {})).toBeNull();
  });

  it("escolhe o modo pela variável e pelo ambiente", () => {
    const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;
    expect(tenantScopeMode(env({ TENANT_SCOPE_GUARD: "LOG", NODE_ENV: "test" }))).toBe("log");
    expect(tenantScopeMode(env({ TENANT_SCOPE_GUARD: "off", VITEST: "true" }))).toBe("off");
    expect(tenantScopeMode(env({ VITEST: "true", NODE_ENV: "production" }))).toBe("throw");
    // Produção registra (inventário); `off` só por escolha explícita.
    expect(tenantScopeMode(env({ NODE_ENV: "production" }))).toBe("log");
    expect(tenantScopeMode(env({ TENANT_SCOPE_GUARD: "off", NODE_ENV: "production" }))).toBe("off");
    expect(tenantScopeMode(env({ NODE_ENV: "development" }))).toBe("log");
    expect(tenantScopeMode(env({ TENANT_SCOPE_GUARD: "qualquer", NODE_ENV: "development" }))).toBe("log");
  });

  it("recusa a consulta sem escopo nos testes e deixa passar dentro do systemScope", () => {
    expect(() => enforceTenantScope("Conversation", "findMany", {})).toThrow(TenantScopeError);
    expect(() => enforceTenantScope("Conversation", "findMany", { where: { tenantId: "a" } })).not.toThrow();
    expect(() => systemScope("teste", () => enforceTenantScope("Conversation", "findMany", {}))).not.toThrow();
  });

  it("o systemScope vale nas continuações assíncronas e não vaza para fora", async () => {
    await systemScope("teste", async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      expect(() => enforceTenantScope("Lead", "findMany", {})).not.toThrow();
    });
    expect(() => enforceTenantScope("Lead", "findMany", {})).toThrow(TenantScopeError);
  });

  it("a consulta preguiçosa (como a do Prisma) roda dentro do escopo mesmo com o await do lado de fora", async () => {
    let seen: boolean | null = null;
    const lazy = {
      then(ok: (value: string) => unknown) {
        seen = inSystemScope();
        return Promise.resolve("ok").then(ok);
      },
    };
    expect(await systemScope("teste", () => lazy)).toBe("ok");
    expect(seen).toBe(true);
  });

  it("compartilha o escopo entre módulos carregados por rotas diferentes sem liberá-lo para outra requisição", async () => {
    vi.resetModules();
    const route = await import("@/lib/tenant-scope");
    expect(route.systemScope).not.toBe(systemScope);
    let finish!: () => void;
    const pending = route.systemScope("login: identificar a conta pela sessão", async () => {
      await new Promise<void>((resolve) => { finish = resolve; });
      expect(() => enforceTenantScope("User", "findUnique", { where: { email: "conta@example.test" } })).not.toThrow();
    });
    try {
      expect(() => enforceTenantScope("User", "findUnique", { where: { email: "conta@example.test" } })).toThrow(TenantScopeError);
    } finally {
      finish();
    }
    await pending;
  });

  it("o systemClient roda cada operação dos delegates e o $transaction como sistema", async () => {
    const seen: boolean[] = [];
    const lazy = () => ({
      then(ok: (value: number) => unknown, fail?: (error: unknown) => unknown) {
        seen.push(inSystemScope());
        return Promise.resolve(1).then(ok, fail);
      },
    });
    const fake = {
      conversation: { update: () => lazy() },
      $transaction: async (run: () => Promise<number>) => run(),
    };
    const db = systemClient(fake, "teste");
    expect(await db.conversation.update()).toBe(1);
    expect(await db.$transaction(async () => {
      seen.push(inSystemScope());
      return 2;
    })).toBe(2);
    expect(seen).toEqual([true, true]);
    expect(inSystemScope()).toBe(false);
  });

  it("o client do app recusa a consulta sem escopo antes de chegar ao banco", async () => {
    const { prisma } = await import("@/lib/prisma");
    await expect(prisma.conversation.findMany()).rejects.toMatchObject({ name: "TenantScopeError" });
    await expect(prisma.lead.findUnique({ where: { id: "qualquer" } })).rejects.toMatchObject({ name: "TenantScopeError" });
  });
});
