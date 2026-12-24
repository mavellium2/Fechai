"use client";

import { useEffect, useMemo, useState } from "react";
import { useSaveFeedback } from "@/components/ui/toast";
import {
  analyzeCloneDependencies, buildPresetSelection, emptyCloneSelection,
  type CloneBlueprint, type CloneBlueprintDocument, type CloneSelection,
} from "@/modules/agent-intelligence/clone-policy";
import { dropIneligibleDocuments } from "@/modules/agent-intelligence/clone-selection";
import type { AdminAgentFleetItem, AdminDestinationTenant } from "@/modules/agent-intelligence/types";
import { cloneAgentCustomAction, loadCloneBlueprintAction, toggleDocumentReusableAction, type CustomAgentCloneActionResult } from "../actions";

export type CloneStep = "route" | "content" | "review";
type Loaded = { agentId: string; attempt: number; blueprint: CloneBlueprint | null; error: string | null };

const LOAD_ERROR = "Não foi possível ler a configuração deste agente. Confira a conexão e tente de novo.";

/** Estado da cópia: leitura do agente de origem, seleção, passo atual e envio. */
export function useCloneStudio(source: AdminAgentFleetItem | undefined, destinations: AdminDestinationTenant[]) {
  const sourceId = source?.id ?? null;
  const [step, setStep] = useState<CloneStep>("route");
  const [destinationId, setDestinationId] = useState("");
  const [name, setName] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [selection, setSelection] = useState<CloneSelection>(emptyCloneSelection);
  const [result, setResult] = useState<CustomAgentCloneActionResult | null>(null);
  const [togglingDocId, setTogglingDocId] = useState<string | null>(null);
  const cloning = useSaveFeedback({ entity: "cópia do agente", action: "create", gender: "f" });
  const classifying = useSaveFeedback({ entity: "documento", action: "update" });

  useEffect(() => {
    if (!sourceId) return;
    let active = true;
    const finish = (blueprint: CloneBlueprint | null, error: string | null) => {
      if (!active) return;
      setLoaded({ agentId: sourceId, attempt, blueprint, error });
      if (blueprint) setSelection(buildPresetSelection(blueprint, "full_safe"));
    };
    loadCloneBlueprintAction(sourceId).then(
      (res) => (res.ok ? finish(res.blueprint, null) : finish(null, res.error)),
      () => finish(null, LOAD_ERROR),
    );
    return () => { active = false; };
  }, [sourceId, attempt]);

  const current = loaded && loaded.agentId === sourceId && loaded.attempt === attempt ? loaded : null;
  const blueprint = current?.blueprint ?? null;
  const destination = destinations.find((item) => item.id === destinationId);
  const alerts = useMemo(
    () => (blueprint ? analyzeCloneDependencies(blueprint, selection, destination?.maxActiveActions) : []),
    [blueprint, selection, destination?.maxActiveActions],
  );

  async function classifyDocument(doc: CloneBlueprintDocument) {
    if (!blueprint) return;
    const agentId = blueprint.sourceAgent.id;
    setTogglingDocId(doc.id);
    const saved = await classifying.run(() => toggleDocumentReusableAction({ agentId, documentId: doc.id, reusable: !doc.reusable }));
    const fresh = saved.ok ? await loadCloneBlueprintAction(agentId).catch(() => null) : null;
    if (fresh?.ok) {
      setLoaded({ agentId, attempt, blueprint: fresh.blueprint, error: null });
      setSelection((prev) => dropIneligibleDocuments(fresh.blueprint, prev));
    }
    setTogglingDocId(null);
  }

  async function submit() {
    if (!source || !destination) return;
    setResult(null);
    const input = { sourceAgentId: source.id, destinationTenantId: destination.id, name: name.trim() || undefined, selection };
    const saved = await cloning.run(async () => {
      const response = await cloneAgentCustomAction(input);
      setResult(response);
      return response;
    });
    if (!saved.ok) setResult((prev) => prev ?? { ok: false, error: "A cópia não foi concluída. Confira a conexão e tente de novo." });
  }

  function restart() {
    setResult(null);
    setName("");
    setDestinationId("");
    setStep("route");
  }

  return {
    step, setStep, destination, destinationId, setDestinationId, name, setName, selection, setSelection, alerts, blueprint,
    loading: Boolean(sourceId) && !current, loadError: current?.error ?? null, retry: () => setAttempt((n) => n + 1),
    togglingDocId, classifyDocument, submit, submitting: cloning.status === "loading", result, restart,
  };
}

export type CloneStudioState = ReturnType<typeof useCloneStudio>;
