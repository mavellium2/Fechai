"use client";

import { useEffect, useRef, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ChevronDown, Eye, Lock, LockOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  DOCUMENT_SOURCE_LABEL, type CloneBlueprint, type CloneBlueprintCategory, type CloneBlueprintDocument, type CloneBlueprintItem, type CloneSelection,
} from "@/modules/agent-intelligence/clone-policy";
import { setItems, toggleDocument, toggleRule, toggleVariable } from "@/modules/agent-intelligence/clone-selection";

export type PreviewContent = { title: string; content: string; note?: string };

type Props = {
  category: CloneBlueprintCategory;
  blueprint: CloneBlueprint;
  selection: CloneSelection;
  onChange: Dispatch<SetStateAction<CloneSelection>>;
  open: boolean;
  onOpen: () => void;
  onToggleAll: () => void;
  onPreview: (preview: PreviewContent) => void;
  onClassify: (doc: CloneBlueprintDocument) => void;
  classifyingId: string | null;
};

const box = "h-4 w-4 shrink-0 accent-iris disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris focus-visible:ring-offset-2 focus-visible:ring-offset-paper panel:focus-visible:ring-offset-ink";
const muted = "text-sm text-neutral panel:text-white/60";

function CheckAll({ checked, partial, disabled, label, onChange }: { checked: boolean; partial: boolean; disabled: boolean; label: string; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = partial; }, [partial]);
  return <input ref={ref} type="checkbox" className={box} checked={checked} disabled={disabled} aria-label={label} onChange={onChange} />;
}

function Choice({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-control px-2 py-2 text-sm text-ink hover:bg-ink/5 panel:text-white/85 panel:hover:bg-white/5">
      <input type="checkbox" className={cn(box, "mt-0.5")} checked={checked} onChange={onChange} />
      <span className="min-w-0">{children}</span>
    </label>
  );
}

/** Regras e variáveis podem ser escolhidas uma a uma. */
function ItemChoices({ item, blueprint, selection, onChange }: Pick<Props, "blueprint" | "selection" | "onChange"> & { item: CloneBlueprintItem }) {
  if (item.id === "rules.avoid") {
    const chosen = selection.ruleIndices ?? blueprint.rules.map((_, index) => index);
    return blueprint.rules.map((rule, index) => (
      <Choice key={index} checked={chosen.includes(index)} onChange={() => onChange((prev) => toggleRule(blueprint, prev, index))}>{rule}</Choice>
    ));
  }
  if (item.id === "rules.variables") {
    return blueprint.variables.map((variable) => (
      <Choice key={variable.key} checked={selection.variableKeys.includes(variable.key)} onChange={() => onChange((prev) => toggleVariable(prev, variable.key))}>
        <span className="font-medium">{variable.key}</span>{variable.description && <span className="text-neutral panel:text-white/60"> {variable.description}</span>}
      </Choice>
    ));
  }
  return null;
}

function ItemRow({ item, ...rest }: Pick<Props, "blueprint" | "selection" | "onChange" | "onPreview"> & { item: CloneBlueprintItem }) {
  const { blueprint, selection, onChange, onPreview } = rest;
  const checked = item.available && selection.items.includes(item.id);
  const hasChoices = item.id === "rules.avoid" || item.id === "rules.variables";
  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <label className={cn("flex min-w-0 flex-1 items-start gap-3", item.available ? "cursor-pointer" : "cursor-not-allowed")}>
          <input type="checkbox" className={cn(box, "mt-1")} checked={checked} disabled={!item.available} onChange={() => onChange((prev) => setItems(blueprint, prev, [item.id], !checked))} />
          <span className="min-w-0">
            <span className={cn("block text-sm font-medium", item.available ? "text-ink panel:text-white" : "text-neutral panel:text-white/60")}>{item.label}</span>
            <span className={cn("mt-1 block", muted)}>{item.available ? item.sanitizedNote ?? item.description : item.unavailableReason ?? "Não configurado na origem."}</span>
          </span>
        </label>
        {item.available && !hasChoices && item.id !== "knowledge.reusableDocs" && (
          <Button type="button" size="sm" variant="ghost" aria-label={`Ver ${item.label}`} onClick={() => onPreview({ title: item.label, content: item.preview, note: item.sanitizedNote })}><Eye size={14} aria-hidden />Ver</Button>
        )}
      </div>
      {checked && hasChoices && (
        <div role="group" aria-label={item.label} className="ml-5 mt-2 max-h-64 overflow-y-auto border-l border-ink/10 pl-3 panel:border-white/10"><ItemChoices item={item} blueprint={blueprint} selection={selection} onChange={onChange} /></div>
      )}
    </li>
  );
}

function DocumentRow({ doc, selection, onChange, onPreview, onClassify, classifyingId }: Pick<Props, "selection" | "onChange" | "onPreview" | "onClassify" | "classifyingId"> & { doc: CloneBlueprintDocument }) {
  return (
    <li className="flex flex-wrap items-start gap-3 py-3">
      <label className={cn("flex min-w-0 flex-[1_1_16rem] items-start gap-3", doc.eligible ? "cursor-pointer" : "cursor-not-allowed")}>
        <input type="checkbox" className={cn(box, "mt-1")} checked={doc.eligible && selection.documentIds.includes(doc.id)} disabled={!doc.eligible} onChange={() => onChange((prev) => toggleDocument(prev, doc.id))} />
        <span className="min-w-0">
          <span className={cn("block break-words text-sm font-medium", doc.eligible ? "text-ink panel:text-white" : "text-neutral panel:text-white/60")}>{doc.title}</span>
          <span className={cn("mt-1 flex items-start gap-1.5", muted)}>
            {!doc.eligible && <Lock size={14} aria-hidden className="mt-0.5 shrink-0" />}
            {doc.eligible ? DOCUMENT_SOURCE_LABEL[doc.sourceKind] ?? "Documento" : doc.blockReason}
          </span>
        </span>
      </label>
      <div className="flex gap-1">
        <Button type="button" size="sm" variant="ghost" aria-label={`Ver ${doc.title}`} onClick={() => onPreview({ title: doc.title, content: doc.preview, note: doc.blockReason })}><Eye size={14} aria-hidden />Ver</Button>
        {doc.canClassify && (
          <Button type="button" size="sm" variant="action" loading={classifyingId === doc.id} disabled={classifyingId !== null} aria-label={`${doc.reusable ? "Restringir" : "Liberar"} ${doc.title}`} onClick={() => onClassify(doc)}>
            {doc.reusable ? <Lock size={14} aria-hidden /> : <LockOpen size={14} aria-hidden />}{doc.reusable ? "Restringir" : "Liberar"}
          </Button>
        )}
      </div>
    </li>
  );
}

/** Uma parte do agente: marca tudo de uma vez ou abre para escolher. */
export function CloneCategory(props: Props) {
  const { category, blueprint, selection, open, onOpen, onToggleAll } = props;
  const available = category.items.filter((item) => item.available);
  const chosen = available.filter((item) => selection.items.includes(item.id)).length;
  const isDocs = category.id === "knowledge";
  const eligible = blueprint.documents.filter((doc) => doc.eligible).length;
  const [done, all] = isDocs ? [selection.documentIds.length, eligible] : [chosen, available.length];
  const canOpen = category.items.length > 0 || isDocs;
  return (
    <div>
      <div className="flex items-center gap-3 px-4 sm:px-6">
        <CheckAll checked={all > 0 && done === all} partial={done > 0 && done < all} disabled={all === 0} label={`Copiar ${category.label}`} onChange={onToggleAll} />
        <button type="button" disabled={!canOpen} aria-expanded={open} aria-controls={`clone-${category.id}`} onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 rounded-control py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-ink panel:focus-visible:ring-signal">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-ink panel:text-white">{category.label}</span>
            <span className={cn("mt-1 line-clamp-2", muted)}>{category.description}</span>
          </span>
          <span className={cn("shrink-0 tabular-nums", muted)}>{all === 0 ? "Nada a copiar" : `${done} de ${all}`}</span>
          <ChevronDown size={16} aria-hidden className={cn("shrink-0 text-signal-ink transition-transform motion-reduce:transition-none panel:text-signal", open && "rotate-180")} />
        </button>
      </div>
      {open && (
        <ul id={`clone-${category.id}`} className="divide-y divide-ink/10 border-t border-ink/10 bg-paper/50 px-4 pl-11 sm:px-6 sm:pl-14 panel:divide-white/10 panel:border-white/10 panel:bg-black/15">
          {isDocs
            ? blueprint.documents.map((doc) => <DocumentRow key={doc.id} doc={doc} {...props} />)
            : category.items.map((item) => <ItemRow key={item.id} item={item} {...props} />)}
          {isDocs && blueprint.documents.length === 0 && <li className={cn("py-4", muted)}>Este agente ainda não tem documentos no Cérebro.</li>}
        </ul>
      )}
    </div>
  );
}
