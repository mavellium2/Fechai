import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { verifyAuditRuntimeRole } from "@/modules/audit/runtime-role";

const testUrl = process.env.AUDIT_INTEGRITY_TEST_DATABASE_URL?.trim();
const fixtureRollback = new Error("rollback do ensaio de integridade");

type Report = {
  ok: boolean;
  sealed_count: bigint;
  legacy_count: bigint;
  head_sequence: bigint | null;
  head_hash: string | null;
  invalid_count: bigint;
};

async function verify(db: Prisma.TransactionClient, anchor?: { head_sequence: bigint | null; head_hash: string | null }) {
  const [result] = await db.$queryRaw<Report[]>`
    SELECT * FROM public.verify_audit_integrity(${anchor?.head_sequence ?? null}::bigint, ${anchor?.head_hash ?? null}::text)
  `;
  return result;
}

describe.skipIf(!testUrl)("proteções da trilha no PostgreSQL descartável", () => {
  let db: PrismaClient;

  beforeAll(async () => {
    const test = new URL(testUrl!);
    const local = ["localhost", "127.0.0.1", "[::1]"];
    if (!local.includes(test.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(test.pathname.slice(1))) {
      throw new Error("AUDIT_INTEGRITY_TEST_DATABASE_URL exige um PostgreSQL local de teste.");
    }
    for (const key of ["DATABASE_URL", "CRM_TEST_DATABASE_URL"] as const) {
      if (!process.env[key]) continue;
      const existing = new URL(process.env[key]);
      if (local.includes(existing.hostname) && (existing.port || "5432") === (test.port || "5432") && existing.pathname === test.pathname) {
        throw new Error("A base de integridade deve ser descartável e separada das demais.");
      }
    }
    vi.stubEnv("DATABASE_URL", testUrl);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    const { systemClient } = await import("@/lib/tenant-scope");
    db = systemClient((await import("@/lib/prisma")).prisma, "ensaios sintéticos de integridade");
    expect(await verify(db)).toMatchObject({ ok: true });
  }, 30_000);

  afterAll(async () => {
    try {
      await db?.$disconnect();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  const entry = (tenantId: string | null = null) => ({
    id: randomUUID(), tenantId, event: "auth.login", kind: "auth", actorRole: "OWNER",
  });

  it("sela inclusões concorrentes e aceita a âncora anterior depois de novas entradas", async () => {
    const base = await verify(db);
    const concurrent = await Promise.all([
      db.auditLog.create({ data: entry() }),
      db.auditLog.create({ data: entry() }),
    ]);
    const chain = concurrent.sort((a, b) => a.integritySequence! < b.integritySequence! ? -1 : 1);
    expect(chain[0].integritySequence).toBe((base.head_sequence ?? BigInt(0)) + BigInt(1));
    expect(chain[1].integritySequence).toBe(chain[0].integritySequence! + BigInt(1));
    expect(chain[1].integrityPrevHash).toBe(chain[0].integrityHash);
    expect(chain[1].integrityHash).toMatch(/^[a-f0-9]{64}$/);

    const head = await verify(db);
    await db.auditLog.create({ data: entry() });
    expect(await verify(db, head)).toMatchObject({ ok: true, sealed_count: head.sealed_count + BigInt(1) });
  });

  it("recusa a mutação direta e preserva o selo quando a FK desvincula a conta excluída", async () => {
    const tenant = await db.tenant.create({ data: { name: "Conta sintética de integridade" } });
    const event = await db.auditLog.create({ data: entry(tenant.id) });

    for (const operation of [
      () => db.$executeRaw`UPDATE public."AuditLog" SET "tenantId" = NULL WHERE "id" = ${event.id}`,
      () => db.$executeRaw`UPDATE public."AuditLog" SET "event" = 'auth.logout' WHERE "id" = ${event.id}`,
      () => db.$executeRaw`DELETE FROM public."AuditLog" WHERE "id" = ${event.id}`,
      () => db.$executeRaw`TRUNCATE TABLE public."AuditLog"`,
    ]) {
      await expect(operation()).rejects.toMatchObject({ meta: { code: "55000" } });
    }

    await db.tenant.delete({ where: { id: tenant.id } });
    expect(await db.auditLog.findUnique({ where: { id: event.id } })).toEqual({ ...event, tenantId: null });
    expect(await verify(db)).toMatchObject({ ok: true });
  });

  it("detecta modificação de conteúdo e perda do último elo com uma âncora externa", async () => {
    const event = await db.auditLog.create({ data: entry() });
    const anchor = await verify(db);

    await expect(db.$transaction(async (tx) => {
      await tx.$executeRaw`ALTER TABLE public."AuditLog" DISABLE TRIGGER audit_log_append_only_rows`;
      expect(await verify(tx)).toMatchObject({ ok: false });

      await tx.$executeRaw`UPDATE public."AuditLog" SET "event" = 'auth.logout' WHERE "id" = ${event.id}`;
      await tx.$executeRaw`ALTER TABLE public."AuditLog" ENABLE TRIGGER audit_log_append_only_rows`;
      expect(await verify(tx)).toMatchObject({ ok: false, invalid_count: BigInt(1) });

      await tx.$executeRaw`ALTER TABLE public."AuditLog" DISABLE TRIGGER audit_log_append_only_rows`;
      await tx.$executeRaw`DELETE FROM public."AuditLog" WHERE "id" = ${event.id}`;
      await tx.$executeRaw`ALTER TABLE public."AuditLog" ENABLE TRIGGER audit_log_append_only_rows`;
      expect(await verify(tx)).toMatchObject({ ok: true });
      expect(await verify(tx, anchor)).toMatchObject({ ok: false, invalid_count: BigInt(1) });
      throw fixtureRollback;
    })).rejects.toThrow(fixtureRollback.message);

    expect(await verify(db, anchor)).toMatchObject({ ok: true });
  });

  it("continua selando inclusões com uma conta de execução sem permissões de DDL ou alteração", async () => {
    const record = entry();
    await expect(db.$transaction(async (tx) => {
      await tx.$executeRaw`CREATE ROLE fechai_audit_fixture_runtime NOLOGIN`;
      await tx.$executeRaw`GRANT USAGE ON SCHEMA public TO fechai_audit_fixture_runtime`;
      await tx.$executeRaw`GRANT SELECT, INSERT ON TABLE public."AuditLog" TO fechai_audit_fixture_runtime`;
      await tx.$executeRaw`SET LOCAL ROLE fechai_audit_fixture_runtime`;
      await tx.$executeRaw`INSERT INTO public."AuditLog" ("id", "event", "kind") VALUES (${record.id}, ${record.event}, ${record.kind})`;
      expect(await verify(tx)).toMatchObject({ ok: true });
      await tx.$executeRaw`ALTER TABLE public."AuditLog" DISABLE TRIGGER audit_log_append_only_rows`;
    })).rejects.toMatchObject({ meta: { code: "42501" } });
    expect(await db.auditLog.findUnique({ where: { id: record.id } })).toBeNull();
  });

  it("valida o papel de execução e detecta concessões por coluna e por papel assumível", async () => {
    await expect(db.$transaction(async (tx) => {
      await tx.$executeRaw`CREATE ROLE fechai_audit_verify_runtime NOLOGIN`;
      await tx.$executeRaw`CREATE ROLE fechai_audit_verify_editor NOLOGIN`;
      await tx.$executeRaw`GRANT USAGE ON SCHEMA public TO fechai_audit_verify_runtime`;
      await tx.$executeRaw`GRANT SELECT, INSERT ON TABLE public."AuditLog" TO fechai_audit_verify_runtime`;

      await tx.$executeRaw`SET LOCAL ROLE fechai_audit_verify_runtime`;
      expect(await verifyAuditRuntimeRole(tx)).toMatchObject({ papelDireto: false, ok: false });
      await tx.$executeRaw`SET LOCAL ROLE NONE`;

      await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION fechai_audit_verify_runtime`;
      expect(await verifyAuditRuntimeRole(tx)).toMatchObject({
        papelDireto: true,
        leitura: true,
        insercao: true,
        podeAtualizar: false,
        podeExcluir: false,
        podeTruncar: false,
        podeAlterarProtecao: false,
        podeIgnorarGatilhos: false,
        protecoesAtivas: true,
        ok: true,
      });
      await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION DEFAULT`;

      await tx.$executeRaw`ALTER TABLE public."AuditLog" DISABLE TRIGGER audit_integrity_seal_insert`;
      await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION fechai_audit_verify_runtime`;
      expect(await verifyAuditRuntimeRole(tx)).toMatchObject({ protecoesAtivas: false, ok: false });
      await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION DEFAULT`;
      await tx.$executeRaw`ALTER TABLE public."AuditLog" ENABLE TRIGGER audit_integrity_seal_insert`;

      await tx.$executeRaw`GRANT UPDATE ("event") ON TABLE public."AuditLog" TO fechai_audit_verify_runtime`;
      await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION fechai_audit_verify_runtime`;
      expect(await verifyAuditRuntimeRole(tx)).toMatchObject({ podeAtualizar: true, ok: false });
      await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION DEFAULT`;

      await tx.$executeRaw`REVOKE UPDATE ("event") ON TABLE public."AuditLog" FROM fechai_audit_verify_runtime`;
      await tx.$executeRaw`GRANT TRUNCATE ON TABLE public."AuditLog" TO fechai_audit_verify_editor`;
      await tx.$executeRaw`GRANT fechai_audit_verify_editor TO fechai_audit_verify_runtime WITH INHERIT FALSE`;
      await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION fechai_audit_verify_runtime`;
      expect(await tx.$queryRaw`SELECT pg_catalog.has_table_privilege('public."AuditLog"', 'TRUNCATE') AS pode_truncar`)
        .toEqual([{ pode_truncar: false }]);
      expect(await verifyAuditRuntimeRole(tx)).toMatchObject({ podeAtualizar: false, podeTruncar: true, ok: false });
      await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION DEFAULT`;

      await tx.$executeRaw`REVOKE fechai_audit_verify_editor FROM fechai_audit_verify_runtime`;
      await tx.$executeRaw`GRANT SET ON PARAMETER session_replication_role TO fechai_audit_verify_runtime`;
      await tx.$executeRaw`SET LOCAL SESSION AUTHORIZATION fechai_audit_verify_runtime`;
      expect(await verifyAuditRuntimeRole(tx)).toMatchObject({ podeTruncar: false, podeIgnorarGatilhos: true, ok: false });
      throw fixtureRollback;
    })).rejects.toThrow(fixtureRollback.message);
  });
});
