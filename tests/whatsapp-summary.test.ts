import { describe, expect, it } from "vitest";
import { buildWhatsappSummary, type WhatsappSummaryFacts } from "@/modules/integrations/whatsapp-summary";

const base: WhatsappSummaryFacts = {
  evolutionEnabled: true,
  metaEnabled: false,
  evolutionRow: null,
  metaRow: null,
  inboundLast7: 0,
  agentEnabled: true,
};

describe("buildWhatsappSummary", () => {
  it("QR conectado: agente respondendo por 1 número", () => {
    const s = buildWhatsappSummary({
      ...base,
      evolutionRow: { status: "connected", externalId: "x" },
      inboundLast7: 128,
    });
    expect(s.tone).toBe("success");
    expect(s.headline).toBe("Seu agente está respondendo por 1 número · 128 mensagens recebidas nos últimos 7 dias");
    expect(s.problems).toEqual([]);
  });

  it("singular de mensagem e dois números", () => {
    const s = buildWhatsappSummary({
      ...base,
      metaEnabled: true,
      evolutionRow: { status: "connected", externalId: "x" },
      metaRow: { status: "connected" },
      inboundLast7: 1,
    });
    expect(s.headline).toContain("2 números");
    expect(s.headline).toContain("1 mensagem recebida nos");
  });

  it("nada conectado, nunca usou: convida a conectar", () => {
    const s = buildWhatsappSummary({ ...base, evolutionRow: { status: "disconnected", externalId: null } });
    expect(s.tone).toBe("neutral");
    expect(s.headline).toBe("Nenhum número conectado — conecte um abaixo para o agente atender");
    expect(s.problems).toEqual([]);
  });

  it("QR que já conectou e caiu: problema com âncora", () => {
    const s = buildWhatsappSummary({ ...base, evolutionRow: { status: "disconnected", externalId: "x" } });
    expect(s.tone).toBe("warn");
    expect(s.problems).toHaveLength(1);
    expect(s.problems[0]).toMatchObject({ id: "qr", href: "#whatsapp-qr" });
  });

  it("Meta com linha sem conexão: problema com âncora da Meta", () => {
    const s = buildWhatsappSummary({
      ...base,
      evolutionEnabled: false,
      metaEnabled: true,
      metaRow: { status: "disconnected" },
    });
    expect(s.problems[0]).toMatchObject({ id: "meta", href: "#whatsapp-meta" });
  });

  it("Meta liberada sem linha não é problema", () => {
    const s = buildWhatsappSummary({ ...base, evolutionEnabled: false, metaEnabled: true });
    expect(s.problems).toEqual([]);
  });

  it("um conectado e outro caído: segue respondendo, mas avisa", () => {
    const s = buildWhatsappSummary({
      ...base,
      metaEnabled: true,
      evolutionRow: { status: "connected", externalId: "x" },
      metaRow: { status: "disconnected" },
    });
    expect(s.tone).toBe("warn");
    expect(s.headline).toContain("respondendo por 1 número");
    expect(s.problems.map((p) => p.id)).toEqual(["meta"]);
  });

  it("QR desativado pelo admin não conta como conectado nem como queda", () => {
    const s = buildWhatsappSummary({
      ...base,
      evolutionEnabled: false,
      metaEnabled: true,
      evolutionRow: { status: "connected", externalId: "x" },
    });
    expect(s.connectedCount).toBe(0);
    expect(s.problems).toEqual([]);
  });

  it("agente pausado com número conectado avisa que ninguém responde", () => {
    const s = buildWhatsappSummary({
      ...base,
      agentEnabled: false,
      evolutionRow: { status: "connected", externalId: "x" },
    });
    expect(s.tone).toBe("warn");
    expect(s.headline).toContain("Agente pausado");
  });

  it("nenhuma conexão liberada orienta o suporte", () => {
    const s = buildWhatsappSummary({ ...base, evolutionEnabled: false });
    expect(s.headline).toContain("fale com o suporte");
  });
});
