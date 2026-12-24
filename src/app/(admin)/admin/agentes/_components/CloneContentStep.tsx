"use client";

import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { RadioCards } from "@/components/ui/radio-cards";
import { Switch } from "@/components/ui/switch";
import { buildPresetSelection, type CloneBlueprint, type CloneDependencyAlert, type ClonePresetKey, type CloneSelection } from "@/modules/agent-intelligence/clone-policy";
import { applyFix, toggleCategory } from "@/modules/agent-intelligence/clone-selection";
import { CloneCategory, type PreviewContent } from "./CloneCategory";
import type { CloneStudioState } from "./useCloneStudio";

const PRESETS: { key: ClonePresetKey; label: string; hint: string }[] = [
  { key: "full_safe", label: "Tudo o que pode ir", hint: "Tudo que não é privado" },
  { key: "essential", label: "Essencial", hint: "Jeito de falar, regras e agenda" },
  { key: "persona_only", label: "Só a personalidade", hint: "Sem habilidades nem documentos" },
];

const sameSet = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((item) => b.includes(item));

function activePreset(blueprint: CloneBlueprint, selection: CloneSelection): ClonePresetKey | "" {
  return PRESETS.find(({ key }) => {
    const preset = buildPresetSelection(blueprint, key);
    return sameSet(selection.items, preset.items) && sameSet(selection.documentIds, preset.documentIds)
      && sameSet(selection.variableKeys, preset.variableKeys) && sameSet(selection.ruleIndices ?? [], preset.ruleIndices ?? []);
  })?.key ?? "";
}

export function CloneAlerts({ alerts, onFix }: { alerts: CloneDependencyAlert[]; onFix?: (alert: CloneDependencyAlert) => void }) {
  if (alerts.length === 0) return null;
  return (
    <ul aria-label="Avisos" className="space-y-2">
      {alerts.map((alert) => (
        <li key={alert.id} className="flex flex-wrap items-center gap-3 rounded-control border border-warn/35 bg-warn/10 px-4 py-3">
          <TriangleAlert size={16} aria-hidden className="shrink-0 text-amber-700 panel:text-warn" />
          <div className="min-w-0 flex-[1_1_16rem] text-sm">
            <p className="font-medium text-ink panel:text-white">{alert.title}</p>
            <p className="mt-1 text-ink/75 panel:text-white/70">{alert.detail}</p>
          </div>
          {onFix && alert.fixLabel && <Button type="button" size="sm" variant="action" onClick={() => onFix(alert)}>{alert.fixLabel}</Button>}
        </li>
      ))}
    </ul>
  );
}

export function CloneContentStep({ studio, blueprint, sameTenant }: { studio: CloneStudioState; blueprint: CloneBlueprint; sameTenant: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewContent | null>(null);
  const { selection, setSelection } = studio;
  const preset = activePreset(blueprint, selection);
  return (
    <div className="space-y-6">
      <section aria-labelledby="clone-presets" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="clone-presets" className="font-display text-base font-semibold text-ink panel:text-white">Comece por um conjunto pronto</h2>
          {!preset && selection.items.length > 0 && <p role="status" className="text-sm text-neutral panel:text-white/60">Seleção personalizada</p>}
        </div>
        <RadioCards
          name="clone-preset" columns={3} className="grid-cols-1" value={preset}
          options={PRESETS.map(({ key, label, hint }) => ({ value: key, label, hint }))}
          onChange={(key) => setSelection(buildPresetSelection(blueprint, key as ClonePresetKey))}
        />
      </section>

      <CloneAlerts alerts={studio.alerts} onFix={(alert) => setSelection((prev) => applyFix(blueprint, prev, alert))} />

      <section aria-labelledby="clone-parts" className="space-y-3">
        <h2 id="clone-parts" className="font-display text-base font-semibold text-ink panel:text-white">Ajuste o que vai na cópia</h2>
        <div className="divide-y divide-ink/10 overflow-hidden rounded-surface border border-ink/10 bg-white panel:divide-white/10 panel:border-white/10 panel:bg-white/5">
          {blueprint.categories.map((category) => (
            <CloneCategory
              key={category.id} category={category} blueprint={blueprint} selection={selection} onChange={setSelection}
              open={open === category.id} onOpen={() => setOpen(open === category.id ? null : category.id)}
              onToggleAll={() => setSelection((prev) => toggleCategory(blueprint, prev, category))}
              onPreview={setPreview} onClassify={studio.classifyDocument} classifyingId={studio.togglingDocId}
            />
          ))}
        </div>
      </section>

      {sameTenant && (
        <div className="flex items-center justify-between gap-4 rounded-surface border border-ink/10 bg-white p-4 panel:border-white/10 panel:bg-white/5">
          <div>
            <p className="text-sm font-medium text-ink panel:text-white">Tirar o nome da empresa dos textos</p>
            <p className="mt-1 text-sm text-neutral panel:text-white/60">Na cópia para outra empresa isso é automático. Aqui o destino é a mesma empresa, então você escolhe.</p>
          </div>
          <Switch accent="signal" checked={selection.sanitizeBusinessReferences} label="Tirar o nome da empresa dos textos" onCheckedChange={(on) => setSelection((prev) => ({ ...prev, sanitizeBusinessReferences: on }))} />
        </div>
      )}

      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} size="wide" title={preview?.title ?? "Prévia"} description={preview?.note}>
        <p className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-control border border-ink/10 bg-paper p-4 text-sm leading-relaxed text-ink panel:border-white/10 panel:bg-black/30 panel:text-white/85">{preview?.content}</p>
      </Modal>
    </div>
  );
}
