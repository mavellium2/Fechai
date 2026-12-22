import { useId } from "react";
import { Briefcase, Camera, Ellipsis, HandCoins, Handshake, Megaphone, Search, Store, ThumbsUp } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PasswordStrength } from "@/components/ui/password-strength";
import { RadioCards } from "@/components/ui/radio-cards";
import { BRAZILIAN_STATES, BUSINESS_SEGMENTS, OTHER_VALUE } from "@/lib/br-lead";
import { MIN_PASSWORD_LENGTH } from "@/lib/password";
import {
  CepField,
  DocumentField,
  EmailField,
  LabeledField,
  PasswordField,
  PhoneField,
  SelectField,
} from "../../_components/fields";
import type { FormErrors, FormState, Role, SetField } from "./signup-form";
import { CityField, OtherDetail, PasswordMatch, RoleCard, TextField } from "./signup-parts";
import { CEP_HINT, type SignupAddress } from "./use-signup-address";

const STATE_OPTIONS = BRAZILIAN_STATES.map((uf) => ({ value: uf, label: uf }));

// Esta versão do lucide não traz mais ícones de marca (Instagram/Facebook), e
// o nome no rótulo já identifica o canal — os ícones aqui são só apoio visual.
const REFERRAL_CARDS = [
  { value: "indicacao", label: "Indicação", icon: Handshake },
  { value: "google", label: "Google", icon: Search },
  { value: "instagram", label: "Instagram", icon: Camera },
  { value: "facebook", label: "Facebook", icon: ThumbsUp },
  { value: OTHER_VALUE, label: "Outro", icon: Ellipsis },
] as const;

type StepProps = {
  form: FormState;
  errors: FormErrors;
  set: SetField;
  /** Erro apontado pelo próprio campo ao sair dele. */
  setError: (key: keyof FormState, error: string | null) => void;
};

/** Passo 1: nome do negócio, e-mail e senha. */
export function AccessStep({ form, errors, set, setError }: StepProps) {
  const nameId = useId();
  return (
    <>
      <LabeledField
        label="Nome do negócio"
        htmlFor={nameId}
        hint="Dá nome ao seu painel."
        optional
      >
        <div className="relative">
          <Store
            size={16}
            className="pointer-events-none absolute inset-y-0 left-3 my-auto text-neutral"
            aria-hidden
          />
          <Input
            id={nameId}
            name="name"
            value={form.name}
            onChange={(e) => set("name", e.currentTarget.value)}
            placeholder="Ex: Estúdio Aurora"
            autoComplete="organization"
            className="pl-10"
            autoFocus
          />
        </div>
      </LabeledField>

      <EmailField
        value={form.email}
        onValueChange={(v) => set("email", v)}
        error={errors.email}
        onValidate={(err) => setError("email", err)}
      />

      <div>
        <PasswordField
          minLength={MIN_PASSWORD_LENGTH}
          hint="Use algo que só você saiba."
          autoComplete="new-password"
          value={form.password}
          onValueChange={(v) => set("password", v)}
          error={errors.password}
        />
        <PasswordStrength password={form.password} />
      </div>

      <PasswordField
        label="Confirmar senha"
        name="passwordConfirm"
        autoComplete="new-password"
        hint="Digite de novo para conferir."
        value={form.passwordConfirm}
        onValueChange={(v) => set("passwordConfirm", v)}
        error={errors.passwordConfirm}
      />

      <PasswordMatch password={form.password} confirm={form.passwordConfirm} />
    </>
  );
}

/** Passo 2: CNPJ e telefones. */
export function CompanyStep({ form, errors, set, setError }: StepProps) {
  return (
    <>
      <DocumentField
        value={form.document}
        onChange={(v) => set("document", v)}
        error={errors.document}
        onValidate={(err) => setError("document", err)}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <PhoneField
          name="phone"
          label="Telefone"
          value={form.phone}
          onChange={(v) => set("phone", v)}
          error={errors.phone}
          onValidate={(err) => setError("phone", err)}
        />
        <PhoneField
          name="phoneSecondary"
          label="Telefone 2"
          value={form.phoneSecondary}
          onChange={(v) => set("phoneSecondary", v)}
          error={errors.phoneSecondary}
          onValidate={(err) => setError("phoneSecondary", err)}
          optional
        />
      </div>
    </>
  );
}

function AddressFields({ form, errors, set, setError, address }: StepProps & { address: SignupAddress }) {
  return (
    <>
      <CepField
        value={form.zipCode}
        onChange={(v) => {
          set("zipCode", v);
          address.resetCep();
        }}
        onComplete={(cep) => void address.fetchAddress(cep)}
        loading={address.cepStatus === "loading"}
        hint={CEP_HINT[address.cepStatus]}
        error={errors.zipCode}
        onValidate={(err) => setError("zipCode", err)}
      />

      {/*
        O endereço fica visível e editável sempre — não escondido
        atrás do sucesso da busca. Quem digitou um CEP que o ViaCEP
        não conhece precisa do mesmo formulário que todo mundo, e
        número e complemento nunca vêm da busca de qualquer jeito.
      */}
      <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
        <TextField
          label="Logradouro"
          name="street"
          value={form.street}
          onChange={(v) => set("street", v)}
          placeholder="Ex: Avenida Paulista"
          autoComplete="address-line1"
          error={errors.street}
        />
        <TextField
          label="Número"
          name="addressNumber"
          value={form.addressNumber}
          onChange={(v) => set("addressNumber", v)}
          placeholder="900"
          autoComplete="address-line2"
          error={errors.addressNumber}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Bairro"
          name="neighborhood"
          value={form.neighborhood}
          onChange={(v) => set("neighborhood", v)}
          placeholder="Ex: Bela Vista"
          autoComplete="address-level3"
          error={errors.neighborhood}
        />
        <TextField
          label="Complemento"
          name="complement"
          value={form.complement}
          onChange={(v) => set("complement", v)}
          placeholder="Sala, andar…"
          optional
        />
      </div>

      {/*
        UF antes de cidade, e não o contrário: a lista de municípios
        só existe depois que o estado é conhecido.
      */}
      <div className="grid gap-4 sm:grid-cols-[7rem_1fr]">
        <SelectField
          label="UF"
          name="state"
          options={STATE_OPTIONS}
          value={form.state}
          onChange={address.selectState}
          placeholder="UF"
          error={errors.state}
        />

        <CityField
          value={form.city}
          onChange={(v) => set("city", v)}
          state={form.state}
          cities={address.cities}
          loading={address.citiesLoading}
          error={errors.city}
        />
      </div>
    </>
  );
}

/** Passo 3: endereço, segmento, origem e uso da conta. */
export function BusinessStep({ address, toggleRole, reduced, ...fields }: StepProps & {
  address: SignupAddress;
  toggleRole: (role: Role) => void;
  reduced: boolean | null;
}) {
  const { form, errors, set } = fields;
  return (
    <>
      <AddressFields {...fields} address={address} />

      <SelectField
        label="Segmento do negócio"
        name="businessSegment"
        icon={Store}
        options={BUSINESS_SEGMENTS}
        value={form.businessSegment}
        onChange={(v) => set("businessSegment", v)}
        placeholder="Selecione o segmento"
        error={errors.businessSegment}
      />

      {/*
        "Outro" sem o campo de texto é um dado que não qualifica
        ninguém — o detalhe é obrigatório quando a opção é essa.
      */}
      {form.businessSegment === OTHER_VALUE && (
        <OtherDetail
          label="Qual é o segmento?"
          name="businessSegmentOther"
          value={form.businessSegmentOther}
          onChange={(v) => set("businessSegmentOther", v)}
          placeholder="Ex: Pet shop"
          error={errors.businessSegmentOther}
          reduced={reduced}
        />
      )}

      <fieldset>
        <legend className="flex items-center gap-2 text-sm font-medium text-ink">
          <Megaphone size={15} className="text-neutral" aria-hidden />
          Como conheceu o fechai
        </legend>
        <div className="mt-2">
          <RadioCards
            name="referralSource"
            options={REFERRAL_CARDS}
            value={form.referralSource}
            onChange={(v) => set("referralSource", v)}
          />
        </div>
        {errors.referralSource && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {errors.referralSource}
          </p>
        )}
      </fieldset>

      {form.referralSource === OTHER_VALUE && (
        <OtherDetail
          label="Como você chegou até aqui?"
          name="referralSourceOther"
          value={form.referralSourceOther}
          onChange={(v) => set("referralSourceOther", v)}
          placeholder="Ex: podcast, evento, YouTube"
          error={errors.referralSourceOther}
          reduced={reduced}
        />
      )}

      <fieldset>
        <legend className="flex items-center gap-2 text-sm font-medium text-ink">
          <HandCoins size={15} className="text-neutral" aria-hidden />
          Como você vai usar o fechai
        </legend>
        <p className="mt-1 text-sm text-neutral">
          Pode marcar as duas — dá para usar o agente e ganhar indicando.
        </p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <RoleCard
            icon={Briefcase}
            titulo="Usar no meu negócio"
            desc="Ter um agente atendendo meu WhatsApp."
            checked={form.roles.includes("cliente")}
            onToggle={() => toggleRole("cliente")}
          />
          <RoleCard
            icon={HandCoins}
            titulo="Ser afiliado"
            desc="Indicar o fechai e ganhar comissão todo mês."
            checked={form.roles.includes("afiliado")}
            onToggle={() => toggleRole("afiliado")}
          />
        </div>
        {errors.roles && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {errors.roles}
          </p>
        )}
      </fieldset>
    </>
  );
}
