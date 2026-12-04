"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Keyboard, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CRM_SHORTCUT_HELP, crmKeyLabel } from "@/modules/crm/shortcuts";
import { isMacKeyboard, useCrmShortcuts } from "./useCrmShortcuts";

/** Botão do cabeçalho (e tecla `?`) com a lista dos atalhos. No celular não aparece. */
export function CrmShortcutsHelp({ readOnly }: { readOnly: boolean }) {
  const [open, setOpen] = useState(false);
  useCrmShortcuts((shortcut, event) => {
    if (shortcut !== "help") return;
    event.preventDefault();
    setOpen(true);
  });

  return (
    <>
      <Button type="button" variant="action" size="icon" aria-label="Atalhos do teclado" title="Atalhos do teclado (?)"
        aria-keyshortcuts="?" onClick={() => setOpen(true)} className="hidden size-10 shrink-0 md:inline-flex">
        <Keyboard size={16} aria-hidden />
      </Button>
      {open && <ShortcutsDialog readOnly={readOnly} close={() => setOpen(false)} />}
    </>
  );
}

function ShortcutsDialog({ readOnly, close }: { readOnly: boolean; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const mac = isMacKeyboard();
  useEffect(() => { ref.current?.showModal(); }, []);

  return (
    <dialog ref={ref} onClose={close} aria-labelledby={title}
      onClick={(event) => { if (event.target === ref.current) ref.current?.close(); }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-surface border border-ink/10 bg-white p-0 text-ink backdrop:bg-ink/70 panel:border-white/15 panel:bg-ink panel:text-white">
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-4">
          <h2 id={title} className="font-display text-lg font-semibold">Atalhos do teclado</h2>
          <Button type="button" variant="action" size="icon" aria-label="Fechar" onClick={() => ref.current?.close()}>
            <X size={18} aria-hidden />
          </Button>
        </div>
        {CRM_SHORTCUT_HELP.map((group) => (
          <section key={group.title}>
            <h3 className="text-sm font-semibold">{group.title}</h3>
            {group.hint && <p className="mt-1 text-xs text-neutral panel:text-white/60">{group.hint}</p>}
            <dl className="mt-2 space-y-2">
              {group.items.filter(({ write }) => !write || !readOnly).map(({ action, keys }) => (
                <div key={action} className="flex items-center justify-between gap-4 text-sm">
                  <dt className="min-w-0 text-neutral panel:text-white/70">{action}</dt>
                  <dd className="flex shrink-0 gap-1">
                    {keys.map((key) => (
                      <kbd key={key} className="rounded-control border border-ink/15 px-2 py-1 font-mono text-xs panel:border-white/20">{crmKeyLabel(key, mac)}</kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </dialog>
  );
}
