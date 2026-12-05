"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";

export type HistoryEntry = { id: string; field: string; before: string; after: string; when: string; by: string };

/** "Última alteração em … por …", com a lista completa num modal. */
export function LastChange({ title, history }: { title: string; history: HistoryEntry[] }) {
  const [open, setOpen] = useState(false);
  const last = history[0];
  return (
    <>
      <p className="text-xs text-white/55">
        {last ? <>Última alteração em {last.when} por {last.by}. </> : "Ainda sem alterações. "}
        {last && (
          <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="cursor-pointer font-medium text-iris underline panel:text-white">
            Ver histórico
          </button>
        )}
      </p>
      {open && (
        <Modal open onClose={() => setOpen(false)} size="wide" title={`Histórico · ${title}`}>
          <ul className="divide-y divide-white/10 text-sm">
            {history.map((entry) => (
              <li key={entry.id} className="space-y-1 py-3">
                <p className="font-medium text-white">{entry.field}</p>
                <p className="break-words text-white/70">{entry.before} → {entry.after}</p>
                <p className="text-xs text-white/50">{entry.when} · {entry.by}</p>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
}
