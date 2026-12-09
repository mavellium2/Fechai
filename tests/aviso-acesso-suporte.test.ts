import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendMail } from "@/lib/mail";
import type { Member } from "@/lib/session";
import { latestSupportNotice, notifySupportOwner } from "@/modules/audit/support-notice";

const db = vi.hoisted(() => ({ auditLog: { findFirst: vi.fn() }, user: { findMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

const startedAt = new Date("2026-12-07T17:00:00Z");
const notice = { tenantId: "clinica-1", reason: "Checar a exibição do painel", ticket: "SUP-19", startedAt };
const owner: Member = {
  tenantId: notice.tenantId,
  userId: "dono-1",
  actorUserId: "dono-1",
  teamRole: "OWNER",
  impersonating: false,
};

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("aviso de suporte no painel", () => {
  it.each<Partial<Member>>([
    { teamRole: "ADMIN" },
    { teamRole: "AGENT" },
    { impersonating: true },
    { actorUserId: "suporte" },
    { tenantId: "" },
  ])("restringe o aviso ao Dono autenticado desta conta (%o)", async (changes) => {
    await expect(latestSupportNotice({ ...owner, ...changes })).resolves.toBeNull();
    expect(db.auditLog.findFirst).not.toHaveBeenCalled();
  });

  it("busca somente o último acesso da conta ativa e expõe os campos do aviso", async () => {
    db.auditLog.findFirst.mockResolvedValue({
      createdAt: startedAt,
      meta: { reason: notice.reason, ticket: notice.ticket, accessId: "interno" },
    });

    await expect(latestSupportNotice(owner)).resolves.toEqual({
      createdAt: startedAt, reason: notice.reason, ticket: notice.ticket,
    });
    expect(db.auditLog.findFirst).toHaveBeenCalledWith({
      where: {
        tenantId: notice.tenantId,
        tenant: { status: "active" },
        event: "admin.support_access_started",
        targetType: "SupportAccess",
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { createdAt: true, meta: true },
    });
  });
});

describe("notificação do Dono por e-mail", () => {
  const configureMail = () => {
    vi.stubEnv("RESEND_API_KEY", "resend-em-teste");
    vi.stubEnv("MAIL_FROM", "fechai@example.test");
    vi.stubEnv("AUTH_URL", "https://painel.example.test");
    db.user.findMany.mockResolvedValue([{ email: "um@example.test" }, { email: "dois@example.test" }]);
  };

  it("envia o protocolo, o motivo escapado e o histórico a cada Dono ativo", async () => {
    configureMail();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const reason = `Diagnóstico do alerta <script> & "exemplo"`;

    await expect(notifySupportOwner({ ...notice, reason })).resolves.toBe(true);
    expect(db.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: notice.tenantId, role: "OWNER", usesProduct: true, active: true, teamRole: { in: ["OWNER"] } },
    }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const messages = fetchMock.mock.calls.map(([, request]) => JSON.parse(String(request?.body)));
    expect(messages.map((message) => message.to)).toEqual([["um@example.test"], ["dois@example.test"]]);
    for (const message of messages) {
      expect(message.subject).toContain("Suporte Mavellium");
      expect(message.text).toContain(reason);
      expect(message.text).toContain("7 de dezembro de 2026 às 14:00 (Brasília)");
      expect(message.html).toContain("Diagnóstico do alerta &lt;script&gt; &amp; &quot;exemplo&quot;");
      expect(message.html).toContain(notice.ticket);
      expect(message.html).toContain('href="https://painel.example.test/configuracoes/historico?evento=admin.support_access_started"');
    }
  });

  it("devolve falha parcial sem registrar o conteúdo rejeitado pelo provedor", async () => {
    configureMail();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(`${notice.reason} dois@example.test`, { status: 422 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(notifySupportOwner(notice)).resolves.toBe(false);
    expect(consoleError.mock.calls).toEqual([
      ["[mail] envio protegido recusado pelo provedor", { httpStatus: 422 }],
      ["[suporte] não foi possível completar a notificação por e-mail"],
    ]);
  });

  it("devolve falha com e-mail desconfigurado sem imprimir o aviso", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(notifySupportOwner(notice)).resolves.toBe(false);
    expect(db.user.findMany).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(consoleLog).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("simula o envio comum em desenvolvimento sem imprimir dados nem o link de redefinição", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("RESEND_API_KEY", "");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const text = "Linha sintética https://example.test/redefinir-senha/token-sintetico";

    await expect(sendMail({ to: "contato@example.test", subject: "Assunto sintético", text, html: text }))
      .resolves.toEqual({ ok: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(info.mock.calls).toEqual([["[mail] envio simulado em desenvolvimento"]]);
  });
});
