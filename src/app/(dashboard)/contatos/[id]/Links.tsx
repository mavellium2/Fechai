"use client";

import { useActionState, useEffect, useId, useState } from "react";
import Link from "next/link";
import { Link2, X } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { useActionToast, useSaveFeedback } from "@/components/ui/toast";
import { phoneLabel } from "@/lib/format";
import { LINK_CHOICES, shownLink } from "@/modules/contacts/relationship-shape";
import type { ContactProfile } from "@/modules/contacts/profile";
import { addContactLink, findContactsToLink, removeContactLink } from "./relationship-actions";

type Person = { id: string; name: string | null; phone: string };

export function Links({ leadId, links, canAttend }: { leadId: string; links: ContactProfile["links"]; canAttend: boolean }) {
  const save = useSaveFeedback({ entity: "ligação" });
  return (
    <div className="space-y-5">
      {links.length === 0 ? <p className="text-sm text-white/60">Nenhuma ligação registrada.</p> : (
        <ul className="divide-y divide-white/10">
          {links.map((link) => {
            const name = link.other.name?.trim() || "Sem nome";
            return (
              <li key={link.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-white/55">{shownLink(link.kind, link.outgoing)}</p>
                  <Link href={`/contatos/${link.other.id}`} className="break-words text-sm font-medium text-white hover:underline">{name}</Link>
                  <p className="text-xs text-white/55">{phoneLabel(link.other.phone)}</p>
                </div>
                {canAttend && (
                  <ConfirmButton variant="action" size="icon" aria-label={`Remover a ligação com ${name}`}
                    confirm={{ title: "Remover ligação", description: `A ligação com ${name} sai das duas fichas. Os contatos continuam.`, confirmLabel: "Remover", tone: "danger" }}
                    onConfirm={async () => { await save.run(() => removeContactLink(leadId, link.id)); }}>
                    <X size={14} aria-hidden />
                  </ConfirmButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canAttend && <AddLink leadId={leadId} />}
    </div>
  );
}

function AddLink({ leadId }: { leadId: string }) {
  const id = useId();
  const [choice, setChoice] = useState<string>("");
  const [term, setTerm] = useState("");
  const [found, setFound] = useState<{ term: string; people: Person[] } | null>(null);
  const [chosen, setChosen] = useState<Person | null>(null);
  const [state, submit, pending] = useActionState(async (previous: Parameters<typeof addContactLink>[0], form: FormData) => {
    const result = await addContactLink(previous, form);
    if (result.ok) { setChosen(null); setTerm(""); setChoice(""); }
    return result;
  }, null);
  useActionToast(state, pending, { entity: "ligação", action: "create", gender: "f" });

  const text = term.trim();
  useEffect(() => {
    if (text.length < 2 || chosen) return;
    let stale = false;
    const timer = window.setTimeout(async () => {
      const people = await findContactsToLink(leadId, text).catch(() => []);
      if (!stale) setFound({ term: text, people });
    }, 350);
    return () => { stale = true; window.clearTimeout(timer); };
  }, [leadId, text, chosen]);
  const results = !chosen && found?.term === text ? found.people : null;

  return (
    <form action={submit} className="space-y-3 border-t border-white/10 pt-4">
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="otherId" value={chosen?.id ?? ""} />
      <Field label="A outra pessoa é" htmlFor={`${id}-kind`} labelId={`${id}-kind-label`}>
        <SelectMenu name="choice" accent="signal" label="A outra pessoa é" labelledBy={`${id}-kind-label`} value={choice} onChange={setChoice}
          disabled={pending} options={[{ value: "", label: "Escolha o tipo de ligação" }, ...LINK_CHOICES.map(({ value, label }) => ({ value, label }))]} />
      </Field>
      {chosen ? (
        <div className="flex items-center gap-2 text-sm text-white">
          <span className="min-w-0 break-words">{chosen.name?.trim() || "Sem nome"} · {phoneLabel(chosen.phone)}</span>
          <Button type="button" variant="action" size="sm" onClick={() => setChosen(null)}>Trocar</Button>
        </div>
      ) : (
        <>
          <Field label="Buscar contato" htmlFor={`${id}-term`}>
            <Input {...fieldProps(`${id}-term`)} value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Nome ou telefone" autoComplete="off" />
          </Field>
          <div aria-live="polite">
            {results && (results.length === 0
              ? <p className="text-sm text-white/55">Nenhum contato encontrado. Cadastre a pessoa em Contatos antes de ligar.</p>
              : (
                <ul className="space-y-1">
                  {results.map((person) => (
                    <li key={person.id}>
                      <Button type="button" variant="action" size="sm" onClick={() => setChosen(person)}>
                        {person.name?.trim() || "Sem nome"} · {phoneLabel(person.phone)}
                      </Button>
                    </li>
                  ))}
                </ul>
              ))}
          </div>
        </>
      )}
      <FormFeedback error={state?.ok === false ? state.error : undefined} />
      <Button type="submit" variant="action" loading={pending} disabled={!choice || !chosen}><Link2 size={14} aria-hidden />Ligar</Button>
    </form>
  );
}
