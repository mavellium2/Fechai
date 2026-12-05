"use client";

import { useId, useRef, useState } from "react";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { lookupCep } from "@/lib/br-address";
import { lookupCnpj } from "@/lib/br-company";
import { BRAZILIAN_STATES, isValidCep, isValidCnpj, maskCep, maskCnpj, onlyDigits } from "@/lib/br-lead";
import type { Cnae, CompanyData, IdentificationInput } from "@/modules/client-profile/fields";
import { CompanyRegistry } from "./CompanyRegistry";
import { saveIdentificationAction } from "./actions";
import { SectionForm, type HistoryEntry } from "./SectionForm";

type Values = Record<Exclude<keyof IdentificationInput, "cnaes" | "companyData">, string>;
type Registry = { cnaes: Cnae[]; companyData: CompanyData | null };
// O SelectMenu mostra a primeira opção quando o valor está vazio: ela precisa dizer que está vazio.
const STATES = [{ value: "", label: "UF" }, ...BRAZILIAN_STATES.map((uf) => ({ value: uf as string, label: uf as string }))];

export function IdentificationForm({ tenantId, initial, initialRegistry, history }: { tenantId: string; initial: Values; initialRegistry: Registry; history: HistoryEntry[] }) {
  const id = useId();
  const [values, setValues] = useState<Values>({ ...initial, cnpj: maskCnpj(initial.cnpj), zipCode: maskCep(initial.zipCode) });
  const [registry, setRegistry] = useState<Registry>(initialRegistry);
  const set = (key: keyof Values, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const [cepStatus, setCepStatus] = useState<"idle" | "loading" | "notfound">("idle");
  /** Só a resposta da busca mais recente vale: dois CEPs seguidos não se atropelam. */
  const cepRun = useRef(0);

  /** Preenche o endereço pelo CEP. Tudo continua editável; sem resposta, é à mão. */
  async function changeCep(typed: string) {
    const zipCode = maskCep(typed);
    const changed = onlyDigits(zipCode) !== onlyDigits(values.zipCode);
    set("zipCode", zipCode);
    if (!changed) return;
    const run = ++cepRun.current;
    if (!isValidCep(zipCode)) { setCepStatus("idle"); return; }
    setCepStatus("loading");
    const found = await lookupCep(zipCode);
    if (cepRun.current !== run) return;
    setCepStatus(found ? "idle" : "notfound");
    if (!found) return;
    // CEP de cidade inteira vem sem rua e bairro: o que já estava digitado fica.
    setValues((current) => ({
      ...current,
      street: found.street || current.street,
      neighborhood: found.neighborhood || current.neighborhood,
      city: found.city,
      state: found.state,
    }));
  }

  const [company, setCompany] = useState<{ loading: boolean; message: string; partners?: string[]; team?: string }>({ loading: false, message: "" });
  const cnpjRun = useRef(0);

  /** Preenche pelo CNPJ **só o que está vazio**; CNAEs e dados da Receita seguem a consulta. */
  async function fillFromCnpj(cnpj: string) {
    const run = ++cnpjRun.current;
    setCompany({ loading: true, message: "Buscando a empresa…" });
    const found = await lookupCnpj(cnpj);
    // O CEP dá rua, bairro e cidade com acento e maiúsculas certas; o cadastro do CNPJ vem em caixa alta.
    const address = found?.zipCode ? await lookupCep(found.zipCode) : null;
    if (cnpjRun.current !== run) return;
    if (!found) { setCompany({ loading: false, message: "Não achamos esse CNPJ. Preencha à mão." }); return; }
    setValues((current) => {
      const next = { ...current };
      const fill = (key: keyof Values, value: string) => { if (!next[key].trim() && value) next[key] = value; };
      fill("legalName", found.legalName);
      fill("tradeName", found.tradeName);
      fill("foundedOn", found.foundedOn);
      // Com outro CEP já preenchido, o endereço do CNPJ não é misturado com ele.
      if (!current.zipCode || onlyDigits(current.zipCode) === found.zipCode) {
        fill("zipCode", maskCep(found.zipCode));
        fill("street", address?.street || found.street);
        fill("addressNumber", found.addressNumber);
        fill("complement", found.complement);
        fill("neighborhood", address?.neighborhood || found.neighborhood);
        fill("city", address?.city || found.city);
        fill("state", address?.state || found.state);
      }
      return next;
    });
    // São dados oficiais: a consulta vale mais que o que estava na tela.
    setRegistry((current) => ({ cnaes: found.cnaes.length ? found.cnaes : current.cnaes, companyData: found.companyData }));
    setCompany({
      loading: false,
      message: [
        "Preenchemos o que estava vazio e atualizamos CNAEs e dados da Receita. Confira e salve.",
        found.status && found.status !== "ATIVA" ? `Situação na Receita: ${found.status}.` : "",
      ].filter(Boolean).join(" "),
      partners: found.partners,
    });
  }

  function changeCnpj(typed: string) {
    const cnpj = maskCnpj(typed);
    const changed = onlyDigits(cnpj) !== onlyDigits(values.cnpj);
    set("cnpj", cnpj);
    if (!changed) return;
    if (isValidCnpj(cnpj)) void fillFromCnpj(cnpj);
    else { cnpjRun.current++; setCompany({ loading: false, message: "" }); }
  }

  const input = (key: keyof Values, label: string, props: React.InputHTMLAttributes<HTMLInputElement> & { mask?: (value: string) => string; className?: string } = {}) => {
    const { mask, className, ...rest } = props;
    return (
      <Field label={label} htmlFor={`${id}-${key}`} className={className}>
        <Input {...fieldProps(`${id}-${key}`)} {...rest} value={values[key]} autoComplete="off"
          onChange={(event) => set(key, mask ? mask(event.target.value) : event.target.value)} />
      </Field>
    );
  };

  return (
    <SectionForm title="Identificação" values={{ ...values, ...registry }} history={history}
      save={async () => {
        const result = await saveIdentificationAction(tenantId, { ...values, ...registry } as IdentificationInput, company.partners);
        if (result.ok && result.team) setCompany((current) => ({ ...current, team: result.team }));
        return result;
      }}>
      {company.partners && company.partners.length > 0 && (
        <details open className="rounded-lg border border-white/10 px-4 py-3 text-sm text-white/70">
          <summary className="cursor-pointer font-medium text-white">Sócios no cadastro da Receita ({company.partners.length})</summary>
          <p className="mt-2">{company.partners.join(", ")}.</p>
          <p role="status" className="mt-1 text-xs text-white/55">{company.team ?? "Ao salvar, quem ainda não estiver na Equipe é adicionado como Sócio."}</p>
        </details>
      )}
      <div className="grid items-start gap-4 md:grid-cols-2">
        {input("tradeName", "Nome fantasia", { required: true, maxLength: 120 })}
        {input("legalName", "Razão social", { maxLength: 160 })}
        <Field label="CNPJ" htmlFor={`${id}-cnpj`}>
          <Input {...fieldProps(`${id}-cnpj`)} inputMode="numeric" placeholder="00.000.000/0000-00" autoComplete="off" aria-busy={company.loading || undefined}
            value={values.cnpj} onChange={(event) => changeCnpj(event.target.value)} />
          <p className="mt-1 text-xs text-white/55 empty:hidden">
            <span role="status">{company.message}</span>
            {isValidCnpj(values.cnpj) && !company.loading && (
              <button type="button" onClick={() => void fillFromCnpj(values.cnpj)} className="ml-1 cursor-pointer font-medium text-iris underline panel:text-white">
                {company.message ? "Buscar de novo" : "Buscar dados pelo CNPJ"}
              </button>
            )}
          </p>
        </Field>
        {input("foundedOn", "Data de abertura", { type: "date", min: "1900-01-01" })}
        <Field label="CEP" htmlFor={`${id}-zipCode`}>
          <Input {...fieldProps(`${id}-zipCode`)} inputMode="numeric" placeholder="00000-000" autoComplete="off" aria-busy={cepStatus === "loading" || undefined}
            value={values.zipCode} onChange={(event) => void changeCep(event.target.value)} />
          <p role="status" className="mt-1 text-xs text-white/55 empty:hidden">
            {cepStatus === "loading" ? "Buscando endereço…" : cepStatus === "notfound" ? "Não achamos esse CEP. Preencha o endereço à mão." : ""}
          </p>
        </Field>
        {input("street", "Logradouro", { maxLength: 160 })}
        <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4">
          {input("addressNumber", "Número", { maxLength: 20 })}
          {input("complement", "Complemento", { maxLength: 120 })}
        </div>
        {input("neighborhood", "Bairro", { maxLength: 120 })}
        <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-4">
          {input("city", "Cidade", { required: true, maxLength: 80 })}
          <Field label="UF" htmlFor={`${id}-state-menu`} labelId={`${id}-state`}>
            <SelectMenu label="UF" labelledBy={`${id}-state`} value={values.state} options={STATES}
              onChange={(next) => set("state", next)} className="w-full" />
          </Field>
        </div>
      </div>
      <CompanyRegistry cnaes={registry.cnaes} companyData={registry.companyData} onChange={(cnaes) => setRegistry((current) => ({ ...current, cnaes }))} />
    </SectionForm>
  );
}
