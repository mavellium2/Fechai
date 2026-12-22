"use client";

import { useRef } from "react";
import { Reorder } from "motion/react";
import { PlayCircle, Plus, TriangleAlert } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { SelectMenuOption } from "@/components/ui/select-menu";
import { useUnsavedChanges } from "@/components/ui/unsaved-changes";
import type { SafeCredential } from "@/modules/ai/credentials";
import { ChainStep, SERVER_KEY } from "./ChainStep";
import { TestResult, useModelTest } from "./ModelTest";
import { providerLabel } from "./provider-labels";
import { useChainDraft, type ChainRow } from "./use-chain-draft";

type ModelOption = {
  id: string;
  label: string;
  provider: string;
  /** Tem chave no `.env` deste ambiente. */
  envConfigured: boolean;
  /** Veio de uma credencial cadastrada no painel, não do catálogo. */
  custom?: boolean;
};

/**
 * Quem atende os leads e quem assume se falhar: a ordem, a edição e o teste
 * numa lista só.
 *
 * Cada linha é "tente este modelo com esta chave". Como a chave faz parte da
 * linha, o mesmo modelo pode aparecer duas vezes com chaves diferentes: esgotada
 * a primeira, a segunda assume.
 */
export function FallbackChain({ initial, models, credentials }: {
  initial: ChainRow[];
  models: ModelOption[];
  credentials: SafeCredential[];
}) {
  const section = useRef<HTMLElement>(null);
  const draft = useChainDraft(initial, models[0]?.id ?? "");
  const test = useModelTest();
  useUnsavedChanges(draft.dirty, "Ordem de resposta da IA", section);

  const { rows, dirty } = draft;
  const modelOf = (row: ChainRow) => models.find((model) => model.id === row.modelId);
  const labels = rows.map((row) => modelOf(row)?.label ?? row.modelId);
  const modelOptions = models.map((m) => ({ value: m.id, label: m.label, badge: providerLabel(m.provider) }));
  // Quem realmente atende: o primeiro LIGADO, não o primeiro da lista.
  const primary = rows.findIndex((row) => row.enabled);

  return (
    <section ref={section} aria-labelledby="ordem-titulo">
      <div className="rounded-surface border border-white/10 bg-white/5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 p-4 @2xl:px-6">
          <div className="min-w-[min(100%,16rem)] flex-1">
            <h3 id="ordem-titulo" className="font-display text-lg font-semibold text-white">Quem atende os leads</h3>
            <p className="mt-1 text-sm text-white/70">Se um modelo falhar ou ficar sem cota, o próximo assume. Arraste para mudar a ordem.</p>
          </div>
          <Button
            variant="outline"
            onClick={test.run}
            loading={test.pending}
            loadingLabel="Chamando o modelo"
            disabled={dirty}
            title={dirty ? "Salve a ordem antes de testar" : "Faz uma chamada real e gasta alguns tokens"}
            className="w-full @2xl:w-auto"
          >
            <PlayCircle size={16} aria-hidden />
            Testar agora
          </Button>
        </div>

        {test.result && !dirty && <div className="border-b border-white/10 p-4 @2xl:px-6"><TestResult result={test.result} /></div>}

        <Reorder.Group as="ol" axis="y" values={rows} onReorder={draft.reorder}>
          {rows.map((row, index) => (
            <ChainStep
              key={row.uid}
              row={row}
              index={index}
              last={index === rows.length - 1}
              when={whenItAnswers(rows, labels, index)}
              primary={index === primary}
              modelLabel={labels[index]}
              provider={providerLabel(modelOf(row)?.provider ?? "")}
              modelOptions={modelOptions}
              keyOptions={keyOptions(modelOf(row), credentials)}
              editing={draft.editing === row.uid}
              onToggleEditing={() => draft.toggleEditing(row.uid)}
              onChange={(patch) => draft.update(index, patch)}
              onMove={(direction) => draft.move(index, direction)}
              onRemove={() => draft.remove(index)}
            />
          ))}
        </Reorder.Group>

        <NoReserveWarning enabled={rows.filter((row) => row.enabled).length} />

        <div className="border-t border-white/10 px-2 py-2 @2xl:px-4">
          <Button variant="ghost" onClick={draft.add} disabled={models.length === 0}>
            <Plus size={16} aria-hidden />
            Adicionar reserva
          </Button>
        </div>
      </div>

      {draft.error && <Alert tone="danger" className="mt-3">{draft.error}</Alert>}
      {dirty && (
        <div className="sticky bottom-0 z-10 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-surface border border-ink/10 bg-white p-4 shadow-lg panel:border-white/15 panel:bg-ink">
          <p className="text-sm text-ink panel:text-white/80">A mudança só vale depois de salvar.</p>
          <div className="flex gap-2">
            <Button variant="ghost" disabled={draft.pending} onClick={draft.discard}>Descartar</Button>
            <Button onClick={draft.save} loading={draft.pending} loadingLabel="Salvando">Salvar ordem</Button>
          </div>
        </div>
      )}
      <p role="status" className="mt-3 text-sm text-white/70 empty:hidden">
        {draft.saved && !dirty ? "Ordem salva. Já vale para as próximas respostas." : ""}
      </p>
    </section>
  );
}

function NoReserveWarning({ enabled }: { enabled: number }) {
  if (enabled > 1) return null;
  return (
    <p className="flex items-start gap-2 border-t border-white/10 px-4 py-3 text-sm text-white/80 @2xl:px-6">
      <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-warn" />
      {enabled === 0
        ? "Nenhum modelo ligado. A IA não tem como responder."
        : "Sem reserva. Se este modelo falhar, os leads ficam sem resposta."}
    </p>
  );
}

/** Quando a linha entra em ação, dito pelo nome de quem vem antes dela. */
function whenItAnswers(rows: ChainRow[], labels: string[], index: number): string {
  if (!rows[index].enabled) return "Desligado";
  const previous = rows.slice(0, index).findLastIndex((row) => row.enabled);
  return previous < 0 ? "Responde primeiro" : `Assume se o ${labels[previous]} falhar`;
}

/**
 * Só as chaves que servem ao modelo — mais a do servidor quando o provedor tem
 * uma. Provedor cadastrado no painel não tem chave no servidor: a chave dele É a
 * credencial.
 */
function keyOptions(model: ModelOption | undefined, credentials: SafeCredential[]): SelectMenuOption[] {
  if (!model) return [];
  const own = credentials
    .filter((c) => (model.custom ? c.provider === "custom" && c.modelId === model.id : c.provider === model.provider))
    .map((c) => ({ value: c.id, label: c.label, badge: `••••${c.lastFour}` }));
  return model.envConfigured && !model.custom ? [{ value: SERVER_KEY, label: "Chave do servidor" }, ...own] : own;
}
