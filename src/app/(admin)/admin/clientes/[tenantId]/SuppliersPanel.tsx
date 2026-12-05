"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useSaveFeedback } from "@/components/ui/toast";
import { maskPhone } from "@/lib/br-lead";
import { byService, periodLabel, serviceOf, supplierName, type ClientSupplierRow, type LinkInput, type Service } from "@/modules/client-profile/suppliers";
import { removeSupplierAction, saveSupplierAction } from "./actions";
import { SupplierContacts } from "./SupplierContacts";

type Open = { service: Service; row: ClientSupplierRow | null; past?: boolean; prefill?: string };

/** Quem atende o cliente (empresas e softwares), com quem veio antes e por que saiu. */
export function SuppliersPanel({ tenantId, rows, companies, legacy }: {
  tenantId: string; rows: ClientSupplierRow[]; companies: string[];
  /** Texto livre anotado antes deste cadastro, por serviço. */
  legacy: Partial<Record<Service, { name: string; contact: string | null }>>;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  return (
    <section className="space-y-4 border-b border-white/10 pb-6">
      <div>
        <h3 className="text-sm font-semibold text-white">Empresas e softwares</h3>
        <p className="mt-1 text-sm text-white/55">
          Cada empresa é cadastrada uma vez e vale para todos os clientes. <Link href="/admin/empresas" className="underline">Ver todas e editar contatos</Link>
        </p>
      </div>
      <ul className="grid gap-3 xl:grid-cols-2">
        {byService(rows).map((service) => {
          const old = !service.current && !service.past.length ? legacy[service.value] : undefined;
          return (
            <li key={service.value} className="min-w-0 space-y-3 rounded-control border border-white/10 bg-white/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs text-white/55">{service.label}</h4>
                <Button type="button" size="sm" variant="ghost" aria-haspopup="dialog" aria-label={`${service.current ? "Trocar" : "Cadastrar"}: ${service.label}`}
                  onClick={() => setOpen({ service: service.value, row: null, prefill: old?.name })}>
                  <Plus size={14} aria-hidden />{service.current ? "Trocar" : "Cadastrar"}
                </Button>
              </div>
              {service.current ? (
                <div className="space-y-2">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="font-display break-words text-base font-semibold text-white">{supplierName(service.current)}</span>
                    <button type="button" aria-haspopup="dialog" aria-label={`Editar ${service.label}`} className="cursor-pointer rounded-control text-xs text-white/70 underline focus-visible:ring-2 focus-visible:ring-iris"
                      onClick={() => setOpen({ service: service.value, row: service.current })}>Editar</button>
                  </p>
                  <p className="break-words text-xs text-white/55">{[periodLabel(service.current), service.current.note].filter(Boolean).join(" · ")}</p>
                  {service.current.company && <SupplierContacts contacts={service.current.company.contacts} />}
                </div>
              ) : old ? (
                <p className="break-words text-sm text-white/70">Anotado antes: {old.name}{old.contact ? ` (${old.contact})` : ""}. Cadastre para guardar contatos e trocas.</p>
              ) : <p className="text-sm text-white/55">{service.hint}</p>}
              {service.past.length > 0 && (
                <div className="border-t border-white/10 pt-3">
                  <p className="mb-2 text-xs text-white/55">Antes</p>
                  <ul className="space-y-2">
                    {service.past.map((row) => (
                      <li key={row.id}>
                        <button type="button" aria-haspopup="dialog" onClick={() => setOpen({ service: service.value, row })} className="w-full cursor-pointer rounded-control text-left text-sm focus-visible:ring-2 focus-visible:ring-iris">
                          <span className="text-white/90 underline decoration-white/30">{supplierName(row)}</span>
                          <span className="text-xs text-white/55"> {periodLabel(row)}</span>
                          <span className="block break-words text-xs text-white/70">{row.endReason ? `Saíram porque: ${row.endReason}` : "Motivo da saída não informado."}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <button type="button" aria-haspopup="dialog" aria-label={`Registrar anterior: ${service.label}`} onClick={() => setOpen({ service: service.value, row: null, past: true })}
                className="cursor-pointer rounded-control text-xs text-white/55 underline focus-visible:ring-2 focus-visible:ring-iris">Registrar um anterior</button>
            </li>
          );
        })}
      </ul>
      {open && <SupplierModal key={`${open.service}-${open.row?.id ?? "new"}-${open.past ?? ""}`} tenantId={tenantId} open={open} companies={companies}
        current={rows.find((row) => row.service === open.service && !row.endedOn) ?? null} onClose={() => setOpen(null)} />}
    </section>
  );
}

function SupplierModal({ tenantId, open, companies, current, onClose }: { tenantId: string; open: Open; companies: string[]; current: ClientSupplierRow | null; onClose: () => void }) {
  const id = useId();
  const service = serviceOf(open.service)!;
  const { row } = open;
  const feedback = useSaveFeedback({ entity: "perfil" });
  const [values, setValues] = useState({
    none: row ? !row.company : false,
    companyName: row?.company?.name ?? open.prefill ?? "",
    startedOn: row?.startedOn ?? "",
    ended: row ? Boolean(row.endedOn) : Boolean(open.past),
    endedOn: row?.endedOn ?? "",
    endReason: row?.endReason ?? "",
    note: row?.note ?? "",
    replacedReason: "",
    contactName: "", contactRole: "", contactPhone: "", contactEmail: "",
  });
  const set = (patch: Partial<typeof values>) => setValues((now) => ({ ...now, ...patch }));
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const replacing = !values.ended && current && current.id !== row?.id ? current : null;

  async function run(task: () => ReturnType<typeof saveSupplierAction>) {
    setError(null);
    const result = await feedback.run(task);
    if (result.ok) onClose();
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível salvar.");
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const { contactName, contactRole, contactPhone, contactEmail, ...rest } = values;
    const contact = !values.none && [contactName, contactPhone, contactEmail].some((value) => value.trim())
      ? { name: contactName, role: contactRole, phone: contactPhone, email: contactEmail } : null;
    const input: LinkInput = { ...rest, id: row?.id ?? null, service: open.service, contact };
    void run(() => saveSupplierAction(tenantId, input));
  }

  const field = (key: "companyName" | "startedOn" | "endedOn" | "note" | "contactName" | "contactRole" | "contactPhone" | "contactEmail", label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} htmlFor={`${id}-${key}`}>
      <Input {...fieldProps(`${id}-${key}`)} autoComplete="off" value={values[key]} onChange={(e) => set({ [key]: e.target.value })} {...props} />
    </Field>
  );
  const reason = (key: "endReason" | "replacedReason", label: string) => (
    <Field label={label} htmlFor={`${id}-${key}`}>
      <Textarea {...fieldProps(`${id}-${key}`)} maxLength={600} placeholder="Preço, resultado, atendimento, falta de recurso…" value={values[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </Field>
  );
  const toggle = (key: "none" | "ended", label: string) => (
    <label className="flex items-center justify-between gap-3 text-sm text-white/90">
      {label}<Switch checked={values[key]} onCheckedChange={(next) => set({ [key]: next })} label={label} />
    </label>
  );

  return (
    <Modal open onClose={onClose} title={`${row ? "Editar" : open.past ? "Registrar anterior" : current ? "Trocar" : "Cadastrar"}: ${service.label}`} description={service.hint}>
      <form className="space-y-4" onSubmit={submit}>
        {toggle("none", service.none)}
        {!values.none && (
          <>
            {field("companyName", service.company, { required: true, maxLength: 120, list: `${id}-companies`, placeholder: "Escolha uma já cadastrada ou escreva" })}
            <datalist id={`${id}-companies`}>{companies.map((name) => <option key={name} value={name} />)}</datalist>
          </>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {field("startedOn", "Desde (mês)", { type: "month", min: "1900-01" })}
          {values.ended && field("endedOn", "Até (mês)", { type: "month", min: "1900-01", required: true })}
        </div>
        {field("note", "Observação", { maxLength: 300, placeholder: "Ex.: o que fazem, quanto custa" })}
        {toggle("ended", "Já não usam")}
        {values.ended && reason("endReason", "Por que saíram")}
        {replacing && reason("replacedReason", `Por que saíram de ${supplierName(replacing)}`)}
        {!values.none && (
          <fieldset className="space-y-3 border-t border-white/10 pt-4">
            <legend className="sr-only">Novo contato</legend>
            <p aria-hidden className="text-sm font-semibold text-white">Novo contato <span className="font-normal text-white/55">(opcional)</span></p>
            <div className="grid gap-4 sm:grid-cols-2">
              {field("contactName", "Nome", { maxLength: 80 })}
              {field("contactRole", "O que faz", { maxLength: 60 })}
              {field("contactPhone", "WhatsApp", { inputMode: "tel", value: maskPhone(values.contactPhone), onChange: (e) => set({ contactPhone: e.target.value.replace(/\D/g, "").slice(0, 11) }) })}
              {field("contactEmail", "E-mail", { type: "email", maxLength: 120 })}
            </div>
            <p className="text-xs text-white/55">O contato fica na empresa e aparece em todos os clientes dela.</p>
          </fieldset>
        )}
        <FormFeedback error={error} />
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-4">
          {row && (removing
            ? <Button type="button" size="sm" variant="destructive" className="mr-auto" disabled={feedback.saving} onClick={() => void run(() => removeSupplierAction(tenantId, row.id))}>Confirmar exclusão</Button>
            : <Button type="button" size="sm" variant="ghost" className="mr-auto text-danger" onClick={() => setRemoving(true)}>Excluir registro</Button>)}
          <Button type="submit" variant="soft" loading={feedback.saving}>Salvar</Button>
        </div>
      </form>
    </Modal>
  );
}
