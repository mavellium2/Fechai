"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ExternalLink, Plus, Trash2 } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/textarea";
import { useSaveFeedback } from "@/components/ui/toast";
import { maskPhone } from "@/lib/br-lead";
import { periodLabel, serviceLabel } from "@/modules/client-profile/suppliers";
import type { CompanyView } from "@/modules/client-profile/suppliers-service";
import { SupplierContacts } from "../clientes/[tenantId]/SupplierContacts";
import { deleteCompanyAction, saveCompanyAction } from "./actions";

export function CompaniesManager({ companies }: { companies: CompanyView[] }) {
  const [open, setOpen] = useState<{ company: CompanyView | null } | null>(null);
  const add = <Button type="button" size="sm" variant="soft" aria-haspopup="dialog" onClick={() => setOpen({ company: null })}><Plus size={14} aria-hidden />Nova empresa</Button>;
  return (
    <Card className="settings-surface p-5 lg:p-6">
      <CardTitle hint="Marketing, tráfego pago e softwares dos clientes: quem usa cada um, quem já saiu e por quê." action={add}>Empresas e softwares</CardTitle>
      {!companies.length && <p className="text-sm text-white/60">Nenhuma ainda. Cadastre aqui ou direto na ficha do cliente, em Parceiros e momento.</p>}
      <ul className="grid gap-3 xl:grid-cols-2">
        {companies.map((company) => {
          const active = company.clients.filter((client) => !client.endedOn);
          const past = company.clients.filter((client) => client.endedOn);
          const services = [...new Set(company.clients.map((client) => client.service))];
          return (
            <li key={company.id} className="min-w-0 space-y-3 rounded-control border border-white/10 bg-white/5 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-display break-words text-base font-semibold text-white">{company.name}</h3>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-white/55">
                    {services.map((service) => <Badge key={service}>{serviceLabel(service)}</Badge>)}
                    {active.length} {active.length === 1 ? "cliente hoje" : "clientes hoje"}{past.length ? ` · ${past.length} já saíram` : ""}
                  </p>
                </div>
                <Button type="button" size="sm" variant="ghost" aria-haspopup="dialog" aria-label={`Editar ${company.name}`} onClick={() => setOpen({ company })}>Editar</Button>
              </div>
              <SupplierContacts contacts={company.contacts} />
              {(company.website || company.instagram) && (
                <p className="flex flex-wrap gap-x-3 text-xs text-white/70">
                  {company.website && <a href={company.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all underline">{company.website}<ExternalLink size={12} aria-hidden /></a>}
                  {company.instagram && <span>Instagram: {company.instagram}</span>}
                </p>
              )}
              {company.notes && <p className="whitespace-pre-line break-words text-sm text-white/80">{company.notes}</p>}
              {company.clients.length > 0 && (
                <ul className="space-y-1 border-t border-white/10 pt-3 text-sm">
                  {company.clients.map((client, index) => (
                    <li key={`${client.tenantId}-${index}`} className="break-words">
                      <Link href={`/admin/clientes/${client.tenantId}?secao=parceiros`} className="text-white/90 underline decoration-white/30">{client.name}</Link>
                      <span className="text-xs text-white/55"> · {serviceLabel(client.service)} {periodLabel(client)}</span>
                      {client.endedOn && <span className="block text-xs text-white/70">{client.endReason ? `Saiu porque: ${client.endReason}` : "Saiu; motivo não informado."}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {open && <CompanyModal key={open.company?.id ?? "new"} company={open.company} onClose={() => setOpen(null)} />}
    </Card>
  );
}

const EMPTY = { name: "", role: "", phone: "", email: "" };

function CompanyModal({ company, onClose }: { company: CompanyView | null; onClose: () => void }) {
  const id = useId();
  const feedback = useSaveFeedback({ entity: "empresa", gender: "f" });
  const [values, setValues] = useState({ name: company?.name ?? "", website: company?.website ?? "", instagram: company?.instagram ?? "", notes: company?.notes ?? "" });
  const [contacts, setContacts] = useState(() => (company?.contacts ?? []).map((item) => ({ name: item.name, role: item.role ?? "", phone: item.phone ?? "", email: item.email ?? "" })));
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setContact = (index: number, patch: Partial<typeof EMPTY>) => setContacts((now) => now.map((item, at) => (at === index ? { ...item, ...patch } : item)));

  async function run(task: () => ReturnType<typeof saveCompanyAction>) {
    setError(null);
    const result = await feedback.run(task);
    if (result.ok) onClose();
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível salvar.");
  }

  const field = (key: "name" | "website" | "instagram", label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <Field label={label} htmlFor={`${id}-${key}`}>
      <Input {...fieldProps(`${id}-${key}`)} autoComplete="off" value={values[key]} onChange={(e) => setValues((now) => ({ ...now, [key]: e.target.value }))} {...props} />
    </Field>
  );

  return (
    <Modal open onClose={onClose} title={company ? `Editar ${company.name}` : "Nova empresa"}>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void run(() => saveCompanyAction(company?.id ?? null, { ...values, contacts: contacts.filter((item) => Object.values(item).some((value) => value.trim())) })); }}>
        {field("name", "Nome", { required: true, maxLength: 120 })}
        <div className="grid gap-4 sm:grid-cols-2">
          {field("website", "Site", { maxLength: 200, placeholder: "https://" })}
          {field("instagram", "Instagram", { maxLength: 60, placeholder: "@perfil" })}
        </div>
        <Field label="Observações" htmlFor={`${id}-notes`}>
          <Textarea {...fieldProps(`${id}-notes`)} maxLength={600} value={values.notes} onChange={(e) => setValues((now) => ({ ...now, notes: e.target.value }))} />
        </Field>
        <div className="space-y-3 border-t border-white/10 pt-4">
          <p className="text-sm font-semibold text-white">Contatos</p>
          {contacts.map((contact, index) => (
            <fieldset key={index} className="space-y-2 rounded-control border border-white/10 p-3">
              <legend className="sr-only">Contato {index + 1}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input aria-label={`Nome do contato ${index + 1}`} placeholder="Nome" maxLength={80} required value={contact.name} onChange={(e) => setContact(index, { name: e.target.value })} />
                <Input aria-label={`O que faz o contato ${index + 1}`} placeholder="O que faz" maxLength={60} value={contact.role} onChange={(e) => setContact(index, { role: e.target.value })} />
                <Input aria-label={`WhatsApp do contato ${index + 1}`} placeholder="WhatsApp" inputMode="tel" value={maskPhone(contact.phone)} onChange={(e) => setContact(index, { phone: e.target.value.replace(/\D/g, "").slice(0, 11) })} />
                <Input aria-label={`E-mail do contato ${index + 1}`} placeholder="E-mail" type="email" maxLength={120} value={contact.email} onChange={(e) => setContact(index, { email: e.target.value })} />
              </div>
              <Button type="button" size="sm" variant="ghost" onClick={() => setContacts((now) => now.filter((_, at) => at !== index))}><Trash2 size={14} aria-hidden />Remover contato</Button>
            </fieldset>
          ))}
          {contacts.length < 10 && <Button type="button" size="sm" variant="outline" onClick={() => setContacts((now) => [...now, { ...EMPTY }])}><Plus size={14} aria-hidden />Adicionar contato</Button>}
        </div>
        <FormFeedback error={error} />
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-4">
          {company && !company.clients.length && (removing
            ? <Button type="button" size="sm" variant="destructive" className="mr-auto" disabled={feedback.saving} onClick={() => void run(() => deleteCompanyAction(company.id))}>Confirmar exclusão</Button>
            : <Button type="button" size="sm" variant="ghost" className="mr-auto text-danger" onClick={() => setRemoving(true)}>Excluir empresa</Button>)}
          <Button type="submit" variant="soft" loading={feedback.saving}>Salvar</Button>
        </div>
      </form>
    </Modal>
  );
}
