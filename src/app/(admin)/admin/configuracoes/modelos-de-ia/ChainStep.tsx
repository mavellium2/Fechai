"use client";

import { useState } from "react";
import { Reorder, useDragControls, useReducedMotion } from "motion/react";
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SelectMenu, type SelectMenuOption } from "@/components/ui/select-menu";
import { Switch } from "@/components/ui/switch";
import type { ChainRow, DraftRow } from "./use-chain-draft";

/** Opção "Chave do servidor". O seletor trata valor vazio como "nada escolhido". */
export const SERVER_KEY = "servidor";

type ChainStepProps = {
  row: DraftRow;
  index: number;
  last: boolean;
  /** Quando este modelo entra em ação: "Responde primeiro", "Assume se…". */
  when: string;
  primary: boolean;
  modelLabel: string;
  provider: string;
  modelOptions: SelectMenuOption[];
  keyOptions: SelectMenuOption[];
  editing: boolean;
  onToggleEditing: () => void;
  onChange: (patch: Partial<ChainRow>) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
};

/**
 * Um modelo da ordem. É uma linha de leitura; os campos só aparecem em Editar.
 *
 * O arraste começa só na alça, para não brigar com a rolagem no celular nem com
 * os botões. As setas fazem o mesmo pelo teclado.
 */
export function ChainStep(props: ChainStepProps) {
  const { row, index, last, when, primary, modelLabel, provider, keyOptions, editing } = props;
  const keyLabel = keyOptions.find((option) => option.value === (row.credentialId ?? SERVER_KEY))?.label;

  const drag = useDragControls();
  const [dragging, setDragging] = useState(false);
  const still = useReducedMotion();

  return (
    <Reorder.Item
      value={row}
      layout="position"
      transition={still ? { duration: 0 } : { duration: 0.2, ease: "easeOut" }}
      dragListener={false}
      dragControls={drag}
      onDragStart={() => setDragging(true)}
      onDragEnd={() => setDragging(false)}
      className={`relative flex pl-1 pr-4 @2xl:pl-2 @2xl:pr-6 ${dragging ? "rounded-surface bg-white shadow-lg panel:bg-ink" : ""}`}
    >
      <span
        aria-hidden
        title="Arraste para mudar a ordem"
        onPointerDown={(event) => drag.start(event)}
        className={`flex w-8 shrink-0 touch-none select-none justify-center pt-6 text-white/60 hover:text-white ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
      >
        <GripVertical size={20} />
      </span>
      <div aria-hidden className="mr-4 flex shrink-0 flex-col items-center pt-5">
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${
            primary ? "bg-iris text-white" : "border border-ink/20 text-white/70 panel:border-white/25"
          }`}
        >
          {index + 1}
        </span>
        {/* A linha liga um modelo ao próximo: é o caminho de uma resposta que falha. */}
        {!last && <span className="-mb-3 mt-2 w-px flex-1 bg-ink/15 panel:bg-white/20" />}
      </div>

      <div className={`min-w-0 flex-1 py-4 ${last ? "" : "border-b border-white/10"}`}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-[min(100%,13rem)] flex-1">
            <p className="text-sm text-white/60">{when}</p>
            <p className={`wrap-anywhere font-semibold ${row.enabled ? "text-white" : "text-white/60"} ${primary ? "text-xl" : "text-base"}`}>{modelLabel}</p>
            <p className="wrap-anywhere text-sm text-white/60">
              {provider} · {keyLabel ?? <span className="font-medium text-danger">sem chave escolhida</span>}
            </p>
          </div>
          <div className="-ml-2 flex items-center gap-1 @2xl:ml-0">
            <Button size="icon" variant="ghost" disabled={index === 0} aria-label={`Subir ${modelLabel}`} title="Subir" onClick={() => props.onMove(-1)}>
              <ArrowUp size={16} aria-hidden />
            </Button>
            <Button size="icon" variant="ghost" disabled={last} aria-label={`Descer ${modelLabel}`} title="Descer" onClick={() => props.onMove(1)}>
              <ArrowDown size={16} aria-hidden />
            </Button>
            <Button size="sm" variant="outline" aria-expanded={editing} aria-label={`${editing ? "Fechar" : "Editar"} ${modelLabel}`} onClick={props.onToggleEditing} className="ml-1">
              {editing ? "Fechar" : "Editar"}
            </Button>
          </div>
        </div>
        {editing && <StepFields {...props} />}
      </div>
    </Reorder.Item>
  );
}

function StepFields({ row, index, modelLabel, modelOptions, keyOptions, onChange, onRemove }: ChainStepProps) {
  return (
    <div className="mt-4 space-y-4">
      <div className="grid gap-4 @2xl:grid-cols-2">
        <StepField label="Modelo">
          <SelectMenu
            label={`Modelo da posição ${index + 1}`}
            value={row.modelId}
            onChange={(modelId) => onChange({ modelId, credentialId: null })}
            options={modelOptions}
          />
        </StepField>
        <StepField label="Chave">
          <SelectMenu
            label={`Chave da posição ${index + 1}`}
            value={row.credentialId ?? SERVER_KEY}
            onChange={(id) => onChange({ credentialId: id === SERVER_KEY ? null : id })}
            options={keyOptions}
            placeholder="Escolha uma chave"
          />
        </StepField>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-sm text-white/80">
          <Switch checked={row.enabled} onCheckedChange={(enabled) => onChange({ enabled })} label={`${modelLabel}: usar para responder`} />
          <span aria-hidden>Usar para responder</span>
        </div>
        <Button size="sm" variant="ghost" aria-label={`Tirar ${modelLabel} da ordem`} onClick={onRemove}>
          <Trash2 size={14} aria-hidden />
          Tirar da ordem
        </Button>
      </div>
    </div>
  );
}

function StepField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p aria-hidden className="mb-1 text-sm font-medium text-white">{label}</p>
      {children}
    </div>
  );
}
