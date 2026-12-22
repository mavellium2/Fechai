"use client";

import { useRef, useState, useTransition } from "react";
import { saveAiChain } from "@/app/(admin)/ai-actions";

export type ChainRow = {
  modelId: string;
  credentialId: string | null;
  enabled: boolean;
};

/** `uid` identifica a linha enquanto ela muda de lugar ou de modelo; não é gravado. */
export type DraftRow = ChainRow & { uid: string };

const toDraft = (rows: ChainRow[]): DraftRow[] => rows.map((row, index) => ({ ...row, uid: `salva-${index}` }));
const toRows = (rows: DraftRow[]): ChainRow[] =>
  rows.map(({ modelId, credentialId, enabled }) => ({ modelId, credentialId, enabled }));

/**
 * Rascunho da ordem. A lista é editada inteira e salva de uma vez (a action
 * regrava tudo numa transação): salvar linha a linha deixaria a ordem meio
 * antiga e meio nova entre um clique e outro.
 */
export function useChainDraft(initial: ChainRow[], defaultModelId: string) {
  const [rows, setRows] = useState(() => toDraft(initial));
  const added = useRef(0);
  /** Linha com os campos abertos; só uma por vez. */
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function edit(next: DraftRow[]) {
    setSaved(false);
    setError(null);
    setRows(next);
  }

  return {
    rows,
    editing,
    pending,
    error,
    saved,
    dirty: JSON.stringify(toRows(rows)) !== JSON.stringify(toRows(toDraft(initial))),
    toggleEditing: (uid: string) => setEditing(editing === uid ? null : uid),
    update: (index: number, patch: Partial<ChainRow>) =>
      edit(rows.map((row, i) => (i === index ? { ...row, ...patch } : row))),
    move(index: number, direction: -1 | 1) {
      const target = index + direction;
      if (target < 0 || target >= rows.length) return;
      const next = [...rows];
      [next[index], next[target]] = [next[target], next[index]];
      edit(next);
    },
    /** Ordem nova vinda do arraste. */
    reorder: edit,
    add() {
      added.current += 1;
      const uid = `nova-${added.current}`;
      edit([...rows, { uid, modelId: defaultModelId, credentialId: null, enabled: true }]);
      setEditing(uid);
    },
    remove(index: number) {
      edit(rows.filter((_, i) => i !== index));
      setEditing(null);
    },
    discard() {
      edit(toDraft(initial));
      setEditing(null);
    },
    save() {
      setError(null);
      start(async () => {
        const result = await saveAiChain(toRows(rows));
        if (!result.ok) return setError(result.error ?? "Não foi possível salvar.");
        setSaved(true);
        setEditing(null);
      });
    },
  };
}
