import { describe, expect, it } from "vitest";
import { cpfDigits, maskCpf } from "@/lib/cpf";

describe("CPF", () => {
  it("aceita só número com dígitos verificadores certos e mostra mascarado", () => {
    expect(cpfDigits("529.982.247-25")).toBe("52998224725");
    expect(cpfDigits("52998224724")).toBeNull();
    expect(cpfDigits("111.111.111-11")).toBeNull();
    expect(cpfDigits("MG-12.345.678")).toBeNull();
    expect(maskCpf("52998224725")).toBe("***.982.247-**");
  });
});
