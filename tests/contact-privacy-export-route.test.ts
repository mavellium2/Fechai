import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

const mocks = vi.hoisted(() => ({
  requireProductAccess: vi.fn(),
  requirePermission: vi.fn(),
  prepareContactPrivacyExport: vi.fn(),
  tryRecordAudit: vi.fn(),
  renderContactPrivacyPdf: vi.fn(),
  chunks: vi.fn(),
}));

vi.mock("@/lib/require-product", () => ({ requireProductAccess: mocks.requireProductAccess }));
vi.mock("@/lib/session", () => ({
  requirePermission: mocks.requirePermission,
  PermissionDeniedError: class PermissionDeniedError extends Error {},
}));
vi.mock("@/modules/contacts/privacy-export", () => ({ prepareContactPrivacyExport: mocks.prepareContactPrivacyExport }));
vi.mock("@/modules/contacts/privacy-export-pdf", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/modules/contacts/privacy-export-pdf")>(),
  renderContactPrivacyPdf: mocks.renderContactPrivacyPdf,
}));
vi.mock("@/modules/audit/log", () => ({ tryRecordAudit: mocks.tryRecordAudit }));

import { POST } from "@/app/api/contatos/[id]/privacidade/exportar/route";
import { PermissionDeniedError } from "@/lib/session";
import { ContactPrivacyPdfLimitError } from "@/modules/contacts/privacy-export-pdf";

const site = "https://fechai.example.test";
const contactId = "contato-de-teste";
const member: Member = {
  tenantId: "clinica-de-teste", userId: "operador", actorUserId: "operador",
  teamRole: "ADMIN", impersonating: false,
};
const context = { params: Promise.resolve({ id: contactId }) };
const url = "http://localhost:3001/api/contatos/" + contactId + "/privacidade/exportar";

function post(body = "identityVerification=titular", origin: string | null = site) {
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      ...(origin && { Origin: origin }),
    },
    body,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("AUTH_URL", "");
  vi.stubEnv("NEXTAUTH_URL", site);
  mocks.requirePermission.mockResolvedValue({ tenantId: member.tenantId, member });
  mocks.prepareContactPrivacyExport.mockResolvedValue({ chunks: mocks.chunks });
  mocks.tryRecordAudit.mockResolvedValue(true);
  mocks.chunks.mockImplementation(async function* () {
    yield '{"completed":true}';
  });
});

afterEach(() => vi.unstubAllEnvs());

describe("POST de exportação individual", () => {
  it.each([null, "https://outro.example.test"])("recusa origem %s antes de abrir os dados", async (origin) => {
    expect((await POST(post(undefined, origin), context)).status).toBe(403);
    expect(mocks.requirePermission).not.toHaveBeenCalled();
    expect(mocks.prepareContactPrivacyExport).not.toHaveBeenCalled();
    expect(mocks.tryRecordAudit).not.toHaveBeenCalled();
  });

  it.each(["", "identityVerification=desconhecido", "identityVerification=titular&identityVerification=titular",
    "identityVerification=titular&format=pdf&format=json", "identityVerification=titular&format=html", "x=" + "a".repeat(520)])(
    "exige confirmação explícita em formulário curto",
    async (body) => {
      const result = await POST(post(body), context);
      expect(result.status).toBe(303);
      expect(result.headers.get("location")).toBe(`/contatos/${contactId}?secao=privacidade&exportacao=invalida`);
      expect(mocks.prepareContactPrivacyExport).not.toHaveBeenCalled();
      expect(mocks.tryRecordAudit).not.toHaveBeenCalled();
    },
  );

  it("recusa quem não tem a permissão de LGPD", async () => {
    mocks.requirePermission.mockRejectedValue(new PermissionDeniedError("pacientes:lgpd"));
    expect((await POST(post(), context)).status).toBe(403);
    expect(mocks.prepareContactPrivacyExport).not.toHaveBeenCalled();
  });

  it("recusa personificação e exige acesso de leitura do contato", async () => {
    mocks.requirePermission.mockResolvedValueOnce({ tenantId: member.tenantId, member: { ...member, impersonating: true } });
    expect((await POST(post(), context)).status).toBe(403);
    mocks.requirePermission.mockResolvedValueOnce({ tenantId: member.tenantId, member: { ...member, teamRole: "NONE" } });
    expect((await POST(post(), context)).status).toBe(403);
    expect(mocks.prepareContactPrivacyExport).not.toHaveBeenCalled();
  });

  it("não abre o stream nem registra solicitação para contato fora do recorte", async () => {
    mocks.prepareContactPrivacyExport.mockResolvedValue(null);
    expect((await POST(post(), context)).status).toBe(404);
    expect(mocks.tryRecordAudit).not.toHaveBeenCalled();
    expect(mocks.chunks).not.toHaveBeenCalled();
  });

  it("bloqueia o download quando a auditoria está indisponível", async () => {
    mocks.tryRecordAudit.mockResolvedValue(false);
    const result = await POST(post(), context);
    expect(result.status).toBe(303);
    expect(result.headers.get("location")).toContain("exportacao=indisponivel");
    expect(mocks.chunks).not.toHaveBeenCalled();
  });

  it.each(["titular", "representante"])("audita e entrega o JSON para %s", async (verification) => {
    const result = await POST(post(`identityVerification=${verification}`), context);

    expect(mocks.requirePermission).toHaveBeenCalledWith("pacientes:lgpd");
    expect(mocks.prepareContactPrivacyExport).toHaveBeenCalledWith(member.tenantId, member, contactId);
    expect(mocks.tryRecordAudit).toHaveBeenCalledExactlyOnceWith({
      event: "contacts.privacy_export_requested",
      tenantId: member.tenantId,
      actor: { id: member.actorUserId, role: member.teamRole },
      target: { type: "Lead", id: contactId },
      meta: { verification },
    });
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(result.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(result.headers.get("content-disposition")).toMatch(/^attachment; filename="fechai-dados-do-contato-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(await result.json()).toEqual({ completed: true });
  });

  it("audita antes de renderizar e responde com PDF privado", async () => {
    mocks.renderContactPrivacyPdf.mockImplementation(async (chunks: AsyncIterable<string>) => {
      expect(mocks.tryRecordAudit).toHaveBeenCalledOnce();
      const records = [];
      for await (const chunk of chunks) records.push(chunk);
      expect(records).toEqual(['{"completed":true}']);
      return Buffer.from("%PDF-1.7");
    });
    const result = await POST(post("identityVerification=titular&format=pdf"), context);
    expect(result.status).toBe(200);
    expect(result.headers.get("content-type")).toBe("application/pdf");
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(result.headers.get("content-disposition")).toMatch(/\.pdf"$/);
    expect(await result.text()).toBe("%PDF-1.7");
    expect(mocks.tryRecordAudit).toHaveBeenCalledWith(expect.objectContaining({ meta: { verification: "titular", format: "pdf" } }));
  });

  it("orienta baixar o JSON quando o histórico excede o limite", async () => {
    mocks.renderContactPrivacyPdf.mockRejectedValueOnce(new ContactPrivacyPdfLimitError());
    const result = await POST(post("identityVerification=titular&format=pdf"), context);
    expect(result.status).toBe(303);
    expect(result.headers.get("location")).toContain("exportacao=arquivo-grande");
  });
});
