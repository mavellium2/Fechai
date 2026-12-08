import { describe, expect, it } from "vitest";
import { clinicorpConfirmationSkip } from "@/modules/scheduling/clinicorp-skip";

describe("motivo para não confirmar uma consulta do Clinicorp", () => {
  it("reconhece remarcou e desmarcou pela etiqueta, sem diferenciar maiúsculas e acentos", () => {
    expect(clinicorpConfirmationSkip({ tags: ["remarcou"] })).toContain("remarcou");
    expect(clinicorpConfirmationSkip({ tags: ["REMARCADA"] })).toContain("remarcou");
    expect(clinicorpConfirmationSkip({ tags: ["Desmarcou"] })).toContain("desmarcou");
    expect(clinicorpConfirmationSkip({ tags: ["Faltou"] })).toContain("faltou");
  });

  it("reconhece Faltou pelo status", () => {
    expect(clinicorpConfirmationSkip({ tags: [], statusType: "MISSED" })).toContain("Faltou");
  });

  it("deixa passar outras etiquetas e status", () => {
    expect(clinicorpConfirmationSkip({ tags: ["Inicio tratamento-Contrat"], statusType: "CONFIRMED" })).toBeNull();
    expect(clinicorpConfirmationSkip({})).toBeNull();
  });

  it("espera quando o status não pôde ser conferido", () => {
    expect(clinicorpConfirmationSkip({ statusUnchecked: true })).toContain("Não foi possível conferir");
  });
});
