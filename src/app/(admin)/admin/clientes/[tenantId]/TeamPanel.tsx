"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { maskPhone } from "@/lib/br-lead";
import { calendarDateLabel } from "@/lib/calendar-date";
import { mainContacts, personText, type Person } from "@/modules/client-profile/people";
import { displayName, type JobRole } from "@/modules/client-profile/roles";
import { NewUser } from "../../usuarios/NewUser";
import { LastChange, type HistoryEntry } from "./HistoryModal";
import { PersonForm } from "./PersonForm";
import { Avatar, personHref, personKey } from "./profile-parts";

/** A equipe do cliente: quem é quem, com ou sem login no Fechai. */
export function TeamPanel({ tenantId, people, roles, history }: { tenantId: string; people: Person[]; roles: JobRole[]; history: HistoryEntry[] }) {
  const [adding, setAdding] = useState(false);
  const router = useRouter();
  const base = `/admin/clientes/${tenantId}`;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-white">Equipe do cliente</h3>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" aria-haspopup="dialog" onClick={() => setAdding(true)}>
            <Plus size={14} aria-hidden />
            Adicionar pessoa
          </Button>
          <NewUser tenantId={tenantId} />
        </div>
      </div>
      {people.length === 0 ? (
        <p className="rounded-lg border border-white/10 p-4 text-sm text-white/70">
          Ninguém cadastrado ainda. Adicione quem decide, quem atende e quem são os contatos principais, mesmo sem login no Fechai.
        </p>
      ) : (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Equipe do cliente (rolagem horizontal)">
          <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
            <caption className="sr-only">Pessoas da equipe do cliente</caption>
            <thead>
              <tr className="border-b border-white/10 text-xs text-white/55">
                {["Nome", "Função", "Na compra", "Acesso ao Fechai"].map((label) => <th key={label} scope="col" className="pb-2 pr-4 font-medium">{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <tr key={personKey(person)} onClick={() => router.push(personHref(base, person))} className="cursor-pointer border-t border-white/10 transition-colors first:border-t-0 hover:bg-white/5">
                  <th scope="row" className="py-3 pr-4 font-medium">
                    <Link href={personHref(base, person)} onClick={(event) => event.stopPropagation()} className="flex items-center gap-3 rounded-control focus-visible:ring-2 focus-visible:ring-iris">
                      <Avatar person={person} className="h-10 w-10 text-xs" />
                      <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 text-white">
                        {displayName(person, roles)}
                        {person.contactRank && <Badge tone="iris">{person.contactRank}º contato</Badge>}
                        {!person.active && <Badge tone="danger">Desativado</Badge>}
                      </span>
                      <span className="block text-xs font-normal text-white/55">
                        {[person.phone && maskPhone(person.phone), person.email !== person.name && person.email, person.birthDate && `Nasc. ${calendarDateLabel(person.birthDate)}`].filter(Boolean).join(" · ")}
                      </span>
                      </span>
                    </Link>
                  </th>
                  <td className="py-3 pr-4 text-white/70">{personText("jobRoleIds", person.jobRoleIds, roles) ?? "—"}</td>
                  <td className="py-3 pr-4 text-white/70">{personText("buyingRole", person.buyingRole) ?? "—"}</td>
                  <td className="py-3 pr-4" onClick={person.access ? undefined : (event) => event.stopPropagation()}>
                    {person.access ? <Badge>{person.access}</Badge>
                      : <NewUser tenantId={tenantId} person={{ id: person.id!, name: person.name, email: person.email }} label="Criar acesso" />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LastChange title="Equipe" history={history} />
      {adding && <PersonModal tenantId={tenantId} roles={roles} otherContacts={mainContacts(people).length} onClose={() => setAdding(false)} />}
    </section>
  );
}

function PersonModal({ tenantId, otherContacts, roles, onClose }: { tenantId: string; otherContacts: number; roles: JobRole[]; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} size="wide" title="Adicionar pessoa" description="Só o cadastro. Para dar acesso ao Fechai, use Criar acesso na lista.">
      <PersonForm tenantId={tenantId} person={null} otherContacts={otherContacts} roles={roles} onSaved={onClose} />
    </Modal>
  );
}
