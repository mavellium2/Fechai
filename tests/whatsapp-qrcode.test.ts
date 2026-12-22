import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Testes do fluxo de gerar o QR de conexão do WhatsApp.
 *
 * Vêm de um erro que só aparecia NO CELULAR — "não foi possível conectar o
 * dispositivo, tente novamente mais tarde" — enquanto a tela mostrava um
 * código aparentemente válido, com contador correndo. Duas causas somadas:
 *
 * - a tela exibia um QR já invalidado (o WhatsApp gira o código a cada ~20s e o
 *   poll descartava o código novo que vinha na resposta);
 * - a Evolution corta a sessão ao atingir `QRCODE_LIMIT` QRs gerados e passa a
 *   recusar TODA leitura. Esse contador só zera com um logout de verdade — e o
 *   nosso estava quebrado, então nunca zerava.
 *
 * Os dois modos de falha são silenciosos do lado do painel: nada na tela
 * denuncia um código morto. Por isso estão travados aqui.
 */

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  updateMany: vi.fn(),
  upsert: vi.fn(),
  update: vi.fn(),
  convCount: vi.fn(),
  remove: vi.fn(),
  disconnect: vi.fn(),
  getQrCode: vi.fn(),
  createInstance: vi.fn(),
  ensureWebhook: vi.fn(),
  isConfigured: vi.fn(() => true),
  getConnectionState: vi.fn(),
  /** Provedor com estado vivo (a Evolution de hoje). Desligado = provedor sem essa leitura. */
  full: { on: false },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const emailBlock = vi.hoisted(() => vi.fn(async (): Promise<string | null> => null));
vi.mock("@/modules/auth/email-verification", () => ({ whatsappEmailBlock: emailBlock }));
vi.mock("@/lib/session", async () => (await import("./helpers/session-mock")).withPermissions({ requireTenant: vi.fn(async () => ({ tenantId: "tenant-1" })) }));
// SEG-07: a conta tem só a unidade principal.
vi.mock("@/modules/units/units", async () => (await import("./helpers/units-mock")).unitsMock());
vi.mock("@/modules/billing/team-limits", () => ({ teamLimitProblem: vi.fn(async () => null) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    whatsappInstance: {
      findUnique: mocks.findUnique,
      findMany: mocks.findMany,
      upsert: mocks.upsert,
      update: mocks.update,
      delete: mocks.remove,
    },
    // QR liberado pelo admin: é o estado de toda conta que não foi bloqueada.
    tenant: { findUnique: vi.fn(async () => ({ evolutionWhatsappEnabled: true })) },
    conversation: { updateMany: mocks.updateMany, count: mocks.convCount },
    agent: { findFirst: vi.fn(async () => null) },
    lead: { findFirst: vi.fn(async () => null) },
    clinicorpIntegration: { updateMany: vi.fn() },
  },
}));
vi.mock("@/lib/rate-limit", () => ({ payloadTooLarge: vi.fn(() => null) }));
vi.mock("@/modules/whatsapp", () => ({
  getWhatsAppProvider: () => ({
    isConfigured: mocks.isConfigured,
    disconnect: mocks.disconnect,
    getQrCode: mocks.getQrCode,
    createInstance: mocks.createInstance,
    ensureWebhook: mocks.ensureWebhook,
    ...(mocks.full.on ? { getConnectionState: mocks.getConnectionState } : {}),
  }),
}));
vi.mock("@/lib/widget/deploy", () => ({}));
vi.mock("@/lib/bunny", () => ({}));
vi.mock("@/modules/audit/log", () => ({ recordAudit: vi.fn(), recordChange: vi.fn() }));
vi.mock("@/modules/scheduling/google", () => ({}));
vi.mock("@/modules/scheduling/features", () => ({}));
vi.mock("@/modules/scheduling/clinicorp", () => ({}));
vi.mock("@/lib/crypto", () => ({ isEncryptionConfigured: () => true }));

import { cancelWhatsappNumber, connectWhatsapp } from "@/app/(dashboard)/integracoes/actions";

/** Instância existente na conta, no estado indicado. */
function instancia(status: string) {
  mocks.findUnique.mockResolvedValue({
    id: "inst-1",
    externalId: "tenant_tenant-1",
    status,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.full.on = false;
  mocks.isConfigured.mockReturnValue(true);
  mocks.getQrCode.mockResolvedValue({ status: "pending_qr", qrCode: "data:image/png;base64,AAA" });
  mocks.createInstance.mockResolvedValue({
    externalId: "tenant_tenant-1",
    status: "pending_qr",
    qrCode: "data:image/png;base64,AAA",
  });
  mocks.ensureWebhook.mockResolvedValue(true);
  mocks.upsert.mockResolvedValue({});
  mocks.findMany.mockResolvedValue([]);
  mocks.updateMany.mockResolvedValue({ count: 0 });
});

describe("Gerar o QR de conexão (connectWhatsapp)", () => {
  it("sessão fechada: pede o código sem deslogar antes", async () => {
    // A Evolution recusa logout de sessão fechada (400) — era o que aparecia
    // nos logs a cada clique, sem efeito nenhum.
    instancia("disconnected");

    const res = await connectWhatsapp();

    expect(mocks.disconnect).not.toHaveBeenCalled();
    expect(mocks.getQrCode).toHaveBeenCalledWith("tenant_tenant-1");
    expect(res).toMatchObject({ ok: true, qrCode: "data:image/png;base64,AAA" });
  });

  it("código que não veio: tenta mais uma vez", async () => {
    // Aos 30 códigos a Evolution encerra a sessão e zera o contador; o pedido
    // seguinte já recebe código novo.
    vi.useFakeTimers();
    instancia("pending_qr");
    mocks.getQrCode
      .mockResolvedValueOnce({ status: "disconnected" })
      .mockResolvedValueOnce({ status: "pending_qr", qrCode: "data:image/png;base64,BBB" });

    const pending = connectWhatsapp();
    await vi.runAllTimersAsync();
    const res = await pending;
    vi.useRealTimers();

    expect(mocks.getQrCode).toHaveBeenCalledTimes(2);
    expect(res).toMatchObject({ ok: true, qrCode: "data:image/png;base64,BBB" });
  });

  it("NÃO desloga um número que está atendendo", async () => {
    // Sem estado vivo do provedor, vale o banco: conectado é tratado como
    // aberto, e nem o `connect` (que reinicia o socket) é chamado.
    instancia("connected");

    const res = await connectWhatsapp();

    expect(mocks.disconnect).not.toHaveBeenCalled();
    expect(mocks.getQrCode).not.toHaveBeenCalled();
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/não gerei código novo/);
  });

  it("não desloga quando ainda não existe instância", async () => {
    mocks.findUnique.mockResolvedValue(null);

    await connectWhatsapp();

    expect(mocks.disconnect).not.toHaveBeenCalled();
    // A unidade principal mantém o nome de instância de sempre (sem `unitKey`).
    expect(mocks.createInstance).toHaveBeenCalledWith("tenant-1", {});
  });

});

describe("Sessão aberta e limite de códigos (18/12/2026)", () => {
  // Em produção: o número conectou, um clique em "Conectar" com a sessão aberta
  // passou por logout e `connect`, o WhatsApp respondeu 401 e o número caiu.
  // Depois o contador de códigos chegou a 30 e a Evolution recusou a sessão.
  beforeEach(() => {
    mocks.full.on = true;
  });

  it("sessão aberta no provedor: não desloga nem pede código", async () => {
    instancia("pending_qr");
    mocks.getConnectionState.mockResolvedValue({ status: "connected", exists: true, reachable: true });

    const res = await connectWhatsapp();

    expect(res).toEqual({ ok: true, status: "connected" });
    expect(mocks.disconnect).not.toHaveBeenCalled();
    expect(mocks.getQrCode).not.toHaveBeenCalled();
    expect(mocks.createInstance).not.toHaveBeenCalled();
    // O banco estava atrasado: passa a dizer conectado.
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "connected" } }));
  });

  it("sessão fechada: não apaga a instância, que guarda o histórico", async () => {
    // Apagar a instância na Evolution apaga em cascata mensagens, conversas e
    // contatos dela (recuperação de histórico, origem do anúncio).
    instancia("connected");
    mocks.getConnectionState.mockResolvedValue({ status: "disconnected", exists: true, reachable: true, cause: "logout" });

    const res = await connectWhatsapp();

    expect(mocks.disconnect).not.toHaveBeenCalled();
    expect(mocks.createInstance).not.toHaveBeenCalled();
    expect(mocks.getQrCode).toHaveBeenCalledWith("tenant_tenant-1");
    expect(res).toMatchObject({ ok: true, qrCode: "data:image/png;base64,AAA" });
    // Diz em português o que houve com a sessão anterior.
    expect(res.notice).toMatch(/desconectado este número/);
  });

  it("instância sumiu do provedor: cria de novo", async () => {
    instancia("disconnected");
    mocks.getConnectionState.mockResolvedValue({ status: "disconnected", exists: false, reachable: true });

    await connectWhatsapp();

    expect(mocks.createInstance).toHaveBeenCalledWith("tenant-1", {});
  });

  it("erro do provedor vira frase, não código", async () => {
    instancia("disconnected");
    mocks.getConnectionState.mockResolvedValue({ status: "disconnected", exists: true, reachable: true });
    mocks.getQrCode.mockRejectedValue(new Error("Evolution connect falhou (500)"));

    const res = await connectWhatsapp();

    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Não consegui falar com o servidor do WhatsApp/);
    expect(res.error).not.toMatch(/500|Evolution/);
  });
});

describe("vários números por QR code na mesma unidade", () => {
  it("o segundo número usa a própria posição e a própria instância na Evolution", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.findMany.mockResolvedValue([{ provider: "evolution" }]);

    await connectWhatsapp(undefined, 1);

    const key = { tenantId_provider_unitId_slot: { tenantId: "tenant-1", provider: "evolution", unitId: "unit-1", slot: 1 } };
    expect(mocks.findUnique).toHaveBeenCalledWith({ where: key });
    expect(mocks.createInstance).toHaveBeenCalledWith("tenant-1", { slot: 1 });
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: key, create: expect.objectContaining({ slot: 1 }) }),
    );
  });

  it("posição inválida vinda da tela cai no primeiro número", async () => {
    instancia("disconnected");

    await connectWhatsapp(undefined, -3);

    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { tenantId_provider_unitId_slot: { tenantId: "tenant-1", provider: "evolution", unitId: "unit-1", slot: 0 } },
    });
  });
});

describe("cancelar um número que ainda não leu o código", () => {
  it("tira a linha, sem mexer na instância da Evolution", async () => {
    mocks.findUnique.mockResolvedValue({ id: "inst-2", status: "pending_qr", externalId: "tenant_tenant-1_n1" });
    mocks.convCount.mockResolvedValue(0);

    const res = await cancelWhatsappNumber(undefined, 1);

    expect(res.ok).toBe(true);
    expect(mocks.remove).toHaveBeenCalledWith({ where: { id: "inst-2" } });
    expect(mocks.disconnect).not.toHaveBeenCalled();
  });

  it("número conectado ou com conversas não é removido", async () => {
    mocks.findUnique.mockResolvedValue({ id: "inst-2", status: "connected", externalId: "x" });
    expect((await cancelWhatsappNumber(undefined, 1)).ok).toBe(false);

    mocks.findUnique.mockResolvedValue({ id: "inst-2", status: "pending_qr", externalId: "x" });
    mocks.convCount.mockResolvedValue(3);
    expect((await cancelWhatsappNumber(undefined, 1)).ok).toBe(false);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});

describe("QR com a API oficial da Meta também conectada", () => {
  it("olha só a linha da Evolution, e grava só nela", async () => {
    // A conta pode ter uma linha por provedor. Ler "a linha da conta" pegaria a
    // da Meta (ou o contrário) e o QR sairia sobre o número errado.
    instancia("disconnected");

    await connectWhatsapp();

    const key = { tenantId_provider_unitId_slot: { tenantId: "tenant-1", provider: "evolution", unitId: "unit-1", slot: 0 } };
    expect(mocks.findUnique).toHaveBeenCalledWith({ where: key });
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: key,
        create: expect.objectContaining({ provider: "evolution" }),
      }),
    );
  });

  it("não recusa o QR só porque a Meta está conectada", async () => {
    // Antes: "Selecione Evolution antes de gerar o código QR."
    mocks.findUnique.mockResolvedValue(null);
    mocks.findMany.mockResolvedValue([{ provider: "meta" }]);

    const res = await connectWhatsapp();

    expect(res).toMatchObject({ ok: true, qrCode: "data:image/png;base64,AAA" });
  });

  it("conta que só tinha a Meta: as conversas antigas ficam com a Meta antes da segunda conexão nascer", async () => {
    // Sem isto, uma conversa anterior à coluna ficaria sem canal e, com as duas
    // conexões de pé, cairia no padrão (a Evolution) — o paciente que só
    // conhece o número oficial receberia o follow-up por outro número.
    mocks.findUnique.mockResolvedValue(null);
    mocks.findMany.mockResolvedValue([{ provider: "meta" }]);

    await connectWhatsapp();

    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { whatsappProvider: "meta" } }),
    );
    expect(mocks.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.upsert.mock.invocationCallOrder[0],
    );
  });

  it("religar a Evolution que já existe não mexe nas conversas", async () => {
    instancia("disconnected");

    await connectWhatsapp();

    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
});

describe("E-mail por confirmar", () => {
  it("não gera QR enquanto a conta não confirma o e-mail", async () => {
    emailBlock.mockResolvedValueOnce("Confirme seu e-mail.");
    expect(await connectWhatsapp()).toEqual({ ok: false, error: "Confirme seu e-mail." });
  });
});
