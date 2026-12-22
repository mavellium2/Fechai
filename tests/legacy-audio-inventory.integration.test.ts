import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const databaseUrl = process.env.CRM_TEST_DATABASE_URL?.trim();
const exec = promisify(execFile);

describe.skipIf(!databaseUrl)("inventário de áudio legado em PostgreSQL", () => {
  let db: typeof import("@/lib/prisma").prisma;
  let scan: typeof import("@/modules/voice/legacy-audio-inventory").walkLegacyAudioReferences;
  let replace: typeof import("@/modules/voice/legacy-audio-inventory").replaceAudioReferences;
  let lock: typeof import("@/modules/voice/legacy-audio-inventory").withActiveAudioReference;
  const accounts: string[] = [];

  beforeAll(async () => {
    const target = new URL(databaseUrl!);
    const local = ["localhost", "127.0.0.1", "[::1]"];
    if (!local.includes(target.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(target.pathname.slice(1))) {
      throw new Error("Use um PostgreSQL descartável em loopback.");
    }
    const live = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
    if (live && local.includes(live.hostname) && (live.port || "5432") === (target.port || "5432") && live.pathname === target.pathname) {
      throw new Error("A base de teste precisa ser separada da aplicação.");
    }
    vi.stubEnv("DATABASE_URL", databaseUrl!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    db = (await import("@/lib/prisma")).prisma;
    ({ walkLegacyAudioReferences: scan, replaceAudioReferences: replace, withActiveAudioReference: lock }
      = await import("@/modules/voice/legacy-audio-inventory"));
  }, 20_000);

  afterAll(async () => {
    try {
      if (accounts.length) await db.tenant.deleteMany({ where: { id: { in: accounts } } });
    } finally {
      await db?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  async function fixture(phone: string) {
    const tenant = await db.tenant.create({ data: { name: "Clínica sintética" } });
    accounts.push(tenant.id);
    const lead = await db.lead.create({ data: { tenantId: tenant.id, phone } });
    const conversation = await db.conversation.create({ data: { tenantId: tenant.id, leadId: lead.id } });
    return { tenantId: tenant.id, conversationId: conversation.id };
  }

  it("trava a conversa durante a cópia e recusa o inventário se o expurgo a retirar primeiro", async () => {
    const target = await fixture("5511000000313");
    const value = `https://publico.example.test/voz/${target.tenantId}/${target.conversationId}/teste.ogg`;
    const reference = { ...target, value };
    const survey = await db.satisfactionSurvey.create({ data: { ...target, provider: "meta", commentAudioUrl: value } });
    await lock(reference, async () => {
      await expect(db.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${target.conversationId}
        AND "tenantId" = ${target.tenantId} FOR UPDATE SKIP LOCKED`).resolves.toEqual([]);
    });
    await db.satisfactionSurvey.updateMany({ where: { id: survey.id, tenantId: target.tenantId }, data: { commentAudioUrl: null } });
    const copy = vi.fn();
    await expect(lock(reference, copy)).rejects.toThrow("alterada");
    expect(copy).not.toHaveBeenCalled();
    await db.message.create({ data: { conversationId: target.conversationId, role: "user", content: "teste", audioUrl: value } });
    await lock(reference, copy);
    expect(copy).toHaveBeenCalledOnce();
  });

  it("troca mensagem e pesquisa da conta juntas e reverte o lote quando a contagem esperada mudou", async () => {
    const [target, outside] = await Promise.all([fixture("5511000000311"), fixture("5511000000312")]);
    const value = `https://publico.example.test/voz/${target.tenantId}/${target.conversationId}/arquivo.ogg`;
    const pending = `migrating:${"0".repeat(64)}:voz/${target.tenantId}/${target.conversationId}/arquivo.ogg`;
    for (const account of [target, outside]) {
      await db.message.create({ data: { conversationId: account.conversationId, role: "user", content: "sintético", audioUrl: value } });
      await db.satisfactionSurvey.create({ data: { ...account, provider: "meta", commentAudioUrl: value } });
    }
    await expect(replace({ ...target, value }, 1, pending)).rejects.toThrow("alterado");
    await replace({ ...target, value }, 2, pending);
    const scanned: Array<string | undefined> = [];
    await scan(target.tenantId, async (item) => { scanned.push(item?.value); });
    expect(scanned).toEqual([pending, pending]);
    await replace({ ...target, value: pending }, 2, "private:voz-v2/fixture");
    const remaining: Array<string | undefined> = [];
    for (const account of [target, outside]) {
      await scan(account.tenantId, async (item) => { remaining.push(item?.value); });
    }
    expect(remaining).toEqual([value, value]);
  });

  it("atravessa lotes, ignora áudio privado e registra vínculos inconsistentes sem expor a outra conta", async () => {
    const [target, outside] = await Promise.all([fixture("5511000000301"), fixture("5511000000302")]);
    const basePath = `https://publico.example.test/voz/${target.tenantId}/${target.conversationId}`;
    const legacy = Array.from({ length: 201 }, (_, index) => basePath + `/${index}.ogg`);
    const voice = { role: "user", content: "sintético" };
    await db.message.createMany({
      data: [
        ...legacy.map((audioUrl) => ({ ...voice, conversationId: target.conversationId, audioUrl })),
        { ...voice, conversationId: target.conversationId, audioUrl: "private:voz/fixture" },
        { ...voice, conversationId: target.conversationId },
        { ...voice, conversationId: outside.conversationId, audioUrl: "origem-sintetica-da-outra-conta" },
      ],
    });
    await db.satisfactionSurvey.createMany({ data: [
      { ...target, provider: "meta", commentAudioUrl: legacy[0] },
      { ...target, provider: "meta", commentAudioUrl: "private:voz/fixture" },
      { ...outside, provider: "meta", commentAudioUrl: "origem-sintetica-da-outra-conta" },
      { ...target, conversationId: outside.conversationId, provider: "meta", commentAudioUrl: "referencia-inconsistente" },
    ] });

    const seen: (string | null)[] = [];
    await scan(target.tenantId, async (reference) => {
      if (reference) expect(reference).toMatchObject(target);
      seen.push(reference?.value ?? null);
    });
    expect(seen).toHaveLength(203);
    expect(seen.filter((value) => value === null)).toHaveLength(1);
    expect(seen.filter((value) => value === legacy[0])).toHaveLength(2);
    expect(seen).toContain(legacy[200]);
    expect(seen).not.toContain("origem-sintetica-da-outra-conta");

    const result = await exec(process.execPath, [
      path.resolve("node_modules/tsx/dist/cli.mjs"), "scripts/migra-audios-legados.ts", "--conta", target.tenantId,
    ], {
      env: { ...process.env, DATABASE_URL: databaseUrl, BUNNY_PULL_ZONE: "publico.example.test" },
      timeout: 15_000,
    }).then(({ stdout }) => ({ stdout, exitCode: 0 })).catch((error: unknown) => {
      if (!(error instanceof Error) || !("code" in error) || error.code !== 1 || !("stdout" in error)
        || typeof error.stdout !== "string") throw error;
      return { stdout: error.stdout, exitCode: 1 };
    });
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout.trim())).toMatchObject({
      modo: "inventario", objects: 201, references: 203, duplicates: 1, invalid: 1,
    });
    expect(result.stdout).not.toContain("publico.example.test");
    expect(result.stdout).not.toContain(target.tenantId);
  }, 20_000);
});
