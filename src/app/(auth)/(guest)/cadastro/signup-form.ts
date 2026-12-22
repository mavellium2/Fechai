import { OTHER_VALUE, isValidCep, isValidCnpj, isValidPhone } from "@/lib/br-lead";
import { firstPasswordIssue, isStrongPassword } from "@/lib/password";

export type Role = "cliente" | "afiliado";
export type StepNumber = 1 | 2 | 3;

export type FormState = {
  name: string;
  email: string;
  password: string;
  passwordConfirm: string;
  document: string;
  phone: string;
  phoneSecondary: string;
  zipCode: string;
  street: string;
  addressNumber: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  businessSegment: string;
  /** Preenchido só quando `businessSegment` é "outro" — ver OTHER_VALUE. */
  businessSegmentOther: string;
  referralSource: string;
  /** Mesma regra do segmento: só existe quando a escolha foi "Outro". */
  referralSourceOther: string;
  /**
   * Como a pessoa vai usar o fechai. Não é exclusivo: dá para ser cliente,
   * afiliado, ou os dois — e "os dois" é o caso que mais interessa ao produto.
   */
  roles: Role[];
};

export const EMPTY_FORM: FormState = {
  name: "",
  email: "",
  password: "",
  passwordConfirm: "",
  document: "",
  phone: "",
  phoneSecondary: "",
  zipCode: "",
  street: "",
  addressNumber: "",
  complement: "",
  neighborhood: "",
  city: "",
  state: "",
  businessSegment: "",
  businessSegmentOther: "",
  referralSource: "",
  referralSourceOther: "",
  roles: ["cliente"],
};

export type FormErrors = Partial<Record<keyof FormState, string>>;
export type SetField = <K extends keyof FormState>(key: K, value: FormState[K]) => void;

function accessErrors(form: FormState): FormErrors {
  const e: FormErrors = {};
  if (!/.+@.+\..+/.test(form.email.trim())) e.email = "Informe um e-mail válido.";
  if (!isStrongPassword(form.password)) {
    // A checklist abaixo do campo já mostra tudo o que falta; aqui vai só
    // a primeira pendência, para o erro não repetir a lista inteira.
    e.password = form.password
      ? `Falta: ${firstPasswordIssue(form.password)?.toLowerCase()}.`
      : "Crie uma senha.";
  }
  if (form.passwordConfirm !== form.password)
    e.passwordConfirm = "As senhas não são iguais.";
  return e;
}

function companyErrors(form: FormState): FormErrors {
  const e: FormErrors = {};
  if (!isValidCnpj(form.document)) e.document = "CNPJ inválido — confira os números.";
  if (!isValidPhone(form.phone)) e.phone = "Telefone inválido — inclua o DDD.";
  if (form.phoneSecondary && !isValidPhone(form.phoneSecondary))
    e.phoneSecondary = "Telefone secundário inválido — inclua o DDD.";
  return e;
}

function businessErrors(form: FormState): FormErrors {
  const e: FormErrors = {};
  if (!isValidCep(form.zipCode)) e.zipCode = "Informe um CEP válido (8 dígitos).";
  if (!form.street.trim()) e.street = "Informe o logradouro.";
  if (!form.addressNumber.trim()) e.addressNumber = "Informe o número.";
  if (!form.neighborhood.trim()) e.neighborhood = "Informe o bairro.";
  if (!form.state) e.state = "Selecione o estado.";
  if (!form.city.trim()) e.city = "Selecione a cidade.";
  if (!form.businessSegment) e.businessSegment = "Selecione o segmento.";
  else if (form.businessSegment === OTHER_VALUE && !form.businessSegmentOther.trim())
    e.businessSegmentOther = "Conte qual é o segmento.";
  if (!form.referralSource) e.referralSource = "Selecione uma opção.";
  else if (form.referralSource === OTHER_VALUE && !form.referralSourceOther.trim())
    e.referralSourceOther = "Conte como você conheceu o fechai.";
  if (form.roles.length === 0) e.roles = "Escolha pelo menos uma opção.";
  return e;
}

/** Regras de cada passo. Devolve {} quando pode avançar. */
export function validateStep(form: FormState, step: StepNumber): FormErrors {
  if (step === 1) return accessErrors(form);
  return step === 2 ? companyErrors(form) : businessErrors(form);
}
