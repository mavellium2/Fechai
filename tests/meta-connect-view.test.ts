import { describe, expect, it } from "vitest";
import { manualSetupOpenByDefault, showTechnicalData } from "@/modules/whatsapp/meta-connect-view";

const base = { assistedAvailable: true, connected: false, hasCredentials: false, usesEmbeddedSignup: false };

describe("recolhível de configuração manual", () => {
  it("fica fechado quando o cadastro assistido está disponível", () => {
    expect(manualSetupOpenByDefault(base)).toBe(false);
  });
  it("abre quando não há cadastro assistido", () => {
    expect(manualSetupOpenByDefault({ ...base, assistedAvailable: false })).toBe(true);
  });
  it("abre com credenciais manuais salvas e conta desconectada", () => {
    expect(manualSetupOpenByDefault({ ...base, hasCredentials: true })).toBe(true);
  });
  it("não abre se as credenciais vieram do cadastro assistido", () => {
    expect(manualSetupOpenByDefault({ ...base, hasCredentials: true, usesEmbeddedSignup: true })).toBe(false);
  });
  it("conectado, o cartão é resumido e nada abre sozinho", () => {
    expect(manualSetupOpenByDefault({ ...base, assistedAvailable: false, connected: true, hasCredentials: true })).toBe(false);
  });
});

describe("dados técnicos", () => {
  it("só aparecem para quem configurou à mão", () => {
    expect(showTechnicalData({ ...base, connected: true, hasCredentials: true })).toBe(true);
    expect(showTechnicalData({ ...base, connected: true, hasCredentials: true, usesEmbeddedSignup: true })).toBe(false);
    expect(showTechnicalData(base)).toBe(false);
  });
});
