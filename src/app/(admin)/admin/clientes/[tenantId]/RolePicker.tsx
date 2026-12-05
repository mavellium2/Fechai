"use client";

import { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { rolesOf, roleKey, type JobRole } from "@/modules/client-profile/roles";

const OPTION = "flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm";

/** Várias funções por pessoa; digitar um nome que não existe oferece criar para o sistema todo. */
export function RolePicker({ id, roles, selected, onChange, onCreate, disabled }: {
  id: string;
  roles: JobRole[];
  selected: string[];
  onChange: (ids: string[]) => void;
  onCreate: (name: string) => Promise<void>;
  disabled?: boolean;
}) {
  const listId = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = text.trim();
  const matches = roles.filter((role) => !selected.includes(role.id) && roleKey(role.name).includes(roleKey(typed)));
  const canCreate = typed.length >= 2 && !roles.some((role) => roleKey(role.name) === roleKey(typed));
  const total = matches.length + (canCreate ? 1 : 0);
  const current = Math.min(active, Math.max(total - 1, 0));

  async function choose(index: number) {
    if (index < matches.length) onChange([...selected, matches[index]!.id]);
    else if (canCreate) await onCreate(typed);
    else return;
    setText("");
    setActive(0);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (total) setActive((current + (event.key === "ArrowDown" ? 1 : total - 1)) % total);
    } else if (event.key === "Enter") {
      // Enter aqui escolhe a função; não envia o formulário.
      event.preventDefault();
      if (open && typed) void choose(current);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  }

  return (
    <div onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      {selected.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2" aria-label="Funções escolhidas">
          {rolesOf(selected, roles).map((role) => (
            <li key={role.id} className="flex items-center gap-1 rounded-full border border-white/15 bg-white/5 py-1 pl-3 pr-1 text-sm text-white">
              {role.name}
              <button type="button" aria-label={`Tirar ${role.name}`} onClick={() => onChange(selected.filter((item) => item !== role.id))}
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-iris">
                <X size={13} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Input id={id} role="combobox" aria-expanded={open} aria-controls={listId} aria-activedescendant={open && total ? `${listId}-${current}` : undefined}
        value={text} disabled={disabled} autoComplete="off" maxLength={60} placeholder="Escolha ou digite uma função nova"
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={onKeyDown}
        onChange={(event) => { setText(event.target.value); setActive(0); setOpen(true); }} />
      {open && (
        <ul id={listId} role="listbox" aria-label="Funções" className="mt-1 max-h-44 overflow-y-auto rounded-control border border-white/10 bg-white/5 py-1">
          {matches.map((role, index) => (
            <li key={role.id} id={`${listId}-${index}`} role="option" aria-selected={index === current}
              // mousedown: escolher antes de o campo perder o foco.
              onMouseDown={(event) => { event.preventDefault(); void choose(index); }} onMouseEnter={() => setActive(index)}
              className={`${OPTION} ${index === current ? "bg-white/10 text-white" : "text-white/75"}`}>
              {role.name}
            </li>
          ))}
          {canCreate && (
            <li id={`${listId}-${matches.length}`} role="option" aria-selected={current === matches.length}
              onMouseDown={(event) => { event.preventDefault(); void choose(matches.length); }} onMouseEnter={() => setActive(matches.length)}
              className={`${OPTION} font-medium ${current === matches.length ? "bg-white/10 text-white" : "text-white/85"}`}>
              <Plus size={14} aria-hidden />
              Criar função “{typed}”
            </li>
          )}
          {!total && <li className="px-3 py-2 text-sm text-white/55">{typed ? "Essa função já foi escolhida." : "Digite para criar uma função."}</li>}
        </ul>
      )}
    </div>
  );
}
