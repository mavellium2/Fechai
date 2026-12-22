import { describe, expect, it } from "vitest";
import { buildOverview, daysUntil, type OverviewFacts } from "@/modules/integrations/overview";
import { INTEGRATION_ROUTES, legacyRedirect } from "@/modules/integrations/routes";

const base: OverviewFacts = {
  evolutionEnabled: true,
  metaEnabled: false,
  evolutionRow: null,
  metaRow: null,
  widgetEnabled: false,
  google: { featureEnabled: false, serverConfigured: true, connected: false },
  apple: { featureEnabled: false, serverConfigured: true, connected: false, hasError: false },
  clinicorp: { featureEnabled: false, serverConfigured: true, connected: false, hasError: false },
  instagram: { serverConfigured: true, status: null, expiresInDays: null },
  bitrix: null,
};
const facts = (over: Partial<OverviewFacts>): OverviewFacts => ({ ...base, ...over });

describe("buildOverview", () => {
  it("conta nova: tudo desconectado e sem alerta", () => {
    const o = buildOverview(base);
    expect(o.alerts).toEqual([]);
    expect(o.cards.qr.state).toBe("disconnected");
    expect(o.cards.google).toMatchObject({ state: "disabled", actionable: true });
    expect(o.cards.meta).toMatchObject({ state: "disabled", actionable: false });
  });

  it("QR nunca conectado aguardando leitura não gera alerta", () => {
    const o = buildOverview(facts({ evolutionRow: { status: "pending_qr", externalId: null } }));
    expect(o.cards.qr).toMatchObject({ state: "disconnected", detail: "Aguardando leitura" });
    expect(o.alerts).toEqual([]);
  });

  it("QR que já conectou e caiu gera alerta para o WhatsApp", () => {
    const o = buildOverview(facts({ evolutionRow: { status: "disconnected", externalId: "x" } }));
    expect(o.cards.qr.state).toBe("attention");
    expect(o.alerts).toEqual([expect.objectContaining({ id: "qr", href: INTEGRATION_ROUTES.whatsapp })]);
  });

  it("QR conectado não alerta; QR desligado pelo admin vence a linha conectada", () => {
    expect(buildOverview(facts({ evolutionRow: { status: "connected", externalId: "x" } })).alerts).toEqual([]);
    const off = buildOverview(
      facts({ evolutionEnabled: false, evolutionRow: { status: "connected", externalId: "x" } }),
    );
    expect(off.cards.qr).toMatchObject({ state: "disabled", actionable: false });
    expect(off.alerts).toEqual([]);
  });

  it("Meta com linha mas não conectada alerta; sem linha só desconectada", () => {
    expect(buildOverview(facts({ metaEnabled: true, metaRow: { status: "disconnected" } })).alerts[0]?.id).toBe("meta");
    const none = buildOverview(facts({ metaEnabled: true }));
    expect(none.cards.meta.state).toBe("disconnected");
    expect(none.alerts).toEqual([]);
    expect(buildOverview(facts({ metaEnabled: true, metaRow: { status: "connected" } })).cards.meta.state).toBe("connected");
  });

  it("Clinicorp e Apple com erro alertam; sem erro, conectado", () => {
    const o = buildOverview(
      facts({
        apple: { featureEnabled: true, serverConfigured: true, connected: true, hasError: true },
        clinicorp: { featureEnabled: true, serverConfigured: true, connected: true, hasError: true },
      }),
    );
    expect(o.alerts.map((a) => a.id)).toEqual(["apple", "clinicorp"]);
    const ok = buildOverview(
      facts({ apple: { featureEnabled: true, serverConfigured: true, connected: true, hasError: false } }),
    );
    expect(ok.cards.apple.state).toBe("connected");
    expect(ok.alerts).toEqual([]);
  });

  it("calendário sem configuração no servidor fica indisponível, sem botão", () => {
    const o = buildOverview(facts({ google: { featureEnabled: true, serverConfigured: false, connected: false } }));
    expect(o.cards.google).toMatchObject({ state: "disabled", actionable: false });
  });

  it("Bitrix com erros ou envios incertos alerta; limpo não", () => {
    const err = buildOverview(facts({ bitrix: { connected: true, enabled: true, errors: ["x"], uncertain: [] } }));
    expect(err.alerts[0]).toMatchObject({ id: "bitrix24", href: INTEGRATION_ROUTES.bitrix24 });
    const unc = buildOverview(facts({ bitrix: { connected: true, enabled: true, errors: [], uncertain: [{}] } }));
    expect(unc.alerts).toHaveLength(1);
    const ok = buildOverview(facts({ bitrix: { connected: true, enabled: true, errors: [], uncertain: [] } }));
    expect(ok.cards.bitrix24.state).toBe("connected");
    expect(ok.alerts).toEqual([]);
  });
});

describe("legacyRedirect", () => {
  it("mapeia os links antigos", () => {
    expect(legacyRedirect({ aba: "canais" })).toBe("/integracoes/whatsapp");
    expect(legacyRedirect({ unidade: "u 1" })).toBe("/integracoes/whatsapp?unidade=u%201");
    expect(legacyRedirect({ aba: "calendarios" })).toBe("/integracoes#agenda");
    expect(legacyRedirect({ aba: "crm" })).toBe("/integracoes/bitrix24");
    expect(legacyRedirect({})).toBeNull();
    expect(legacyRedirect({ aba: "lixo" })).toBeNull();
  });
});

describe("buildOverview — Instagram Direct", () => {
  const ig = (over: Partial<OverviewFacts["instagram"]>) =>
    buildOverview(facts({ instagram: { ...base.instagram, ...over } }));

  it("nunca conectou: desconectado, com botão, sem alerta", () => {
    const o = ig({});
    expect(o.cards.instagram).toMatchObject({ state: "disconnected", actionable: true });
    expect(o.alerts).toEqual([]);
  });

  it("servidor sem configuração: indisponível e sem botão", () => {
    expect(ig({ serverConfigured: false }).cards.instagram).toMatchObject({
      state: "disabled",
      detail: "Indisponível nesta instalação",
      actionable: false,
    });
  });

  it("conectado com acesso longe de vencer: sem alerta", () => {
    const o = ig({ status: "connected", expiresInDays: 40 });
    expect(o.cards.instagram.state).toBe("connected");
    expect(o.alerts).toEqual([]);
  });

  it("acesso vence em até 10 dias: atenção e alerta para a tela do Instagram", () => {
    const o = ig({ status: "connected", expiresInDays: 10 });
    expect(o.cards.instagram).toMatchObject({ state: "attention", detail: "O acesso vence em 10 dias" });
    expect(o.alerts).toEqual([expect.objectContaining({ id: "instagram", href: INTEGRATION_ROUTES.instagram })]);
    expect(ig({ status: "connected", expiresInDays: 1 }).cards.instagram.detail).toBe("O acesso vence em 1 dia");
    expect(ig({ status: "connected", expiresInDays: 0 }).cards.instagram.detail).toBe("O acesso venceu — reconecte");
  });

  it("status error: atenção e alerta, mesmo sem data", () => {
    const o = ig({ status: "error" });
    expect(o.cards.instagram.state).toBe("attention");
    expect(o.alerts).toHaveLength(1);
  });

  it("desconectado depois de ter conectado volta a ser desconectado", () => {
    expect(ig({ status: "disconnected" }).cards.instagram.state).toBe("disconnected");
  });
});

describe("daysUntil", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  it("arredonda para cima e aceita vencido", () => {
    expect(daysUntil(null, now)).toBeNull();
    expect(daysUntil(new Date("2026-12-23T00:00:00Z"), now)).toBe(1);
    expect(daysUntil(new Date("2026-12-22T11:00:00Z"), now)).toBeLessThanOrEqual(0);
  });
});
