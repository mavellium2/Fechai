"use client";

import Link from "next/link";
import { Redo2, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { crmKeyLabel } from "@/modules/crm/shortcuts";
import { isMacKeyboard } from "./useCrmShortcuts";

/**
 * O que acabou de acontecer no quadro (quem foi movido, de onde para onde, ou o
 * que foi desfeito), com desfazer e refazer. Cada botão só existe quando há o
 * passo, e o título dele diz de quem é. Os atalhos são ouvidos pelo quadro.
 */
export function CrmUndoBar({ name, href, from, to, reverted, undoName, redoName, pending, onUndo, onRedo, onDismiss }: {
  name: string; href: string; from: string; to: string; reverted: boolean; undoName?: string; redoName?: string; pending: boolean;
  onUndo: () => void; onRedo: () => void; onDismiss: () => void;
}) {
  const mac = isMacKeyboard();
  const lead = <Link href={href} prefetch={false} className="font-medium underline underline-offset-2">{name}</Link>;
  return (
    <div data-crm-undo className="flex shrink-0 flex-wrap items-center justify-end gap-2 rounded-control border border-ink/10 bg-ink/[0.03] px-3 py-2 text-sm panel:border-white/10 panel:bg-white/[0.04]">
      <p role="status" className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
        {reverted ? <>Movimentação desfeita: {lead} voltou para {from}.</> : <>Você moveu {lead} de {from} para {to}.</>}
      </p>
      {undoName && (
        <Button type="button" variant="action" size="sm" disabled={pending} title={`Desfazer a movimentação de ${undoName}`}
          aria-keyshortcuts="Control+Z Meta+Z" onClick={onUndo}>
          <Undo2 size={15} aria-hidden />Desfazer
          <kbd aria-hidden className="hidden font-mono text-xs md:inline">{crmKeyLabel("Mod+Z", mac)}</kbd>
        </Button>
      )}
      {redoName && (
        <Button type="button" variant="action" size="sm" disabled={pending} title={`Refazer a movimentação de ${redoName}`}
          aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y" onClick={onRedo}>
          <Redo2 size={15} aria-hidden />Refazer
          <kbd aria-hidden className="hidden font-mono text-xs md:inline">{mac ? crmKeyLabel("Mod+Shift+Z", mac) : "Ctrl+Y"}</kbd>
        </Button>
      )}
      <Button type="button" variant="action" size="sm" className="w-8 px-0" aria-label="Fechar aviso de movimentação" title="Fechar" onClick={onDismiss}>
        <X size={15} aria-hidden />
      </Button>
    </div>
  );
}
