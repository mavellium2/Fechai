import { describe, expect, it } from "vitest";
import {
  connectCopy,
  formatCountdown,
  resolveConnectView,
  type ConnectViewInput,
} from "@/app/(dashboard)/integracoes/whatsapp-connect-view";

const base: ConnectViewInput = {
  status: "disconnected",
  configured: true,
  hasQr: false,
  expired: false,
  pending: false,
  dropped: false,
};

describe("resolveConnectView", () => {
  it("conectado vence qualquer outro estado", () => {
    expect(resolveConnectView({ ...base, status: "connected", pending: true })).toBe("connected");
  });
  it("sem Evolution configurada, indisponível", () => {
    expect(resolveConnectView({ ...base, configured: false })).toBe("unavailable");
  });
  it("com código válido, aguarda a leitura mesmo gerando outro", () => {
    expect(resolveConnectView({ ...base, hasQr: true, pending: true })).toBe("waiting");
  });
  it("gerando sem código: carregando", () => {
    expect(resolveConnectView({ ...base, pending: true })).toBe("loading");
  });
  it("código vencido", () => {
    expect(resolveConnectView({ ...base, hasQr: true, expired: true })).toBe("expired");
  });
  it("queda sem código na tela", () => {
    expect(resolveConnectView({ ...base, dropped: true })).toBe("dropped");
  });
  it("primeira conexão ociosa", () => {
    expect(resolveConnectView(base)).toBe("idle");
  });
});

describe("formatCountdown", () => {
  it("formata e não fica negativo", () => {
    expect(formatCountdown(25)).toBe("0:25");
    expect(formatCountdown(5)).toBe("0:05");
    expect(formatCountdown(-3)).toBe("0:00");
    expect(formatCountdown(65)).toBe("1:05");
  });
});

describe("connectCopy", () => {
  it("queda tem Reconectar como ação principal", () => {
    const c = connectCopy("dropped", false);
    expect(c.primaryLabel).toBe("Reconectar");
    expect(c.primaryIsMain).toBe(true);
  });
  it("aguardando leitura deixa 'novo código' em segundo plano", () => {
    expect(connectCopy("waiting", false).primaryIsMain).toBe(false);
  });
  it("erro sem código convida a tentar de novo", () => {
    expect(connectCopy("idle", true).primaryLabel).toBe("Tentar de novo");
  });
});
