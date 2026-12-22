import { describe, expect, it } from "vitest";
import { EMPTY_FORM, validateStep, type FormState } from "@/app/(auth)/(guest)/cadastro/signup-form";

const complete: FormState = {
  ...EMPTY_FORM,
  email: "dono@clinica.com.br", password: "Mv7!kQz9#Lr", passwordConfirm: "Mv7!kQz9#Lr",
  document: "11222333000181", phone: "11987654321",
  zipCode: "13010-000", street: "Rua A", addressNumber: "9", neighborhood: "Centro", state: "SP", city: "Campinas",
  businessSegment: "saude", referralSource: "google",
};
const keys = (patch: Partial<FormState>, step: 1 | 2 | 3) => Object.keys(validateStep({ ...complete, ...patch }, step));

describe("Cadastro · regras de cada passo", () => {
  it("formulário completo passa nos três", () => {
    for (const step of [1, 2, 3] as const) expect(validateStep(complete, step)).toEqual({});
  });

  it("acesso: e-mail, senha forte e confirmação igual", () => {
    expect(keys({ email: "dono@" }, 1)).toEqual(["email"]);
    expect(keys({ password: "abc", passwordConfirm: "abc" }, 1)).toEqual(["password"]);
    expect(keys({ passwordConfirm: "outra" }, 1)).toEqual(["passwordConfirm"]);
  });

  it("empresa: o segundo telefone é opcional, mas precisa ser válido", () => {
    expect(keys({ document: "11222333000180" }, 2)).toEqual(["document"]);
    expect(keys({ phoneSecondary: "119" }, 2)).toEqual(["phoneSecondary"]);
  });

  it("negócio: \"Outro\" exige o detalhe e ao menos um uso da conta", () => {
    expect(keys({ businessSegment: "outro" }, 3)).toEqual(["businessSegmentOther"]);
    expect(keys({ referralSource: "outro" }, 3)).toEqual(["referralSourceOther"]);
    expect(keys({ roles: [] }, 3)).toEqual(["roles"]);
  });
});
