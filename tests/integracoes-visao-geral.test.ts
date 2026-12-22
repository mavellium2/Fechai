import { describe, expect, it } from "vitest";
import { buildOverview, type OverviewFacts } from "@/modules/integrations/overview";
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
