"use client";

import { useEffect, useState } from "react";
import type { CompanyLearningPage, CompanyLearningSnapshot, LearningEntry, LearningKind } from "@/modules/agent-intelligence/types";

type Loaded = { key: string; learning: CompanyLearningSnapshot | null };
type List = CompanyLearningPage & { key: string };

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() as T : null;
  } catch {
    return null;
  }
}

/** Item novo entre uma página e outra empurra a lista: o que já apareceu não entra de novo. */
function append(current: LearningEntry[], added: LearningEntry[]): LearningEntry[] {
  const known = new Set(current.map((item) => item.id));
  return [...current, ...added.filter((item) => !known.has(item.id))];
}

/** Aprendizado de uma empresa ligada ao agente: totais, e a lista página a página, por tipo. */
export function useCompanyLearning(agentId: string, tenantId: string) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [kind, setKind] = useState<LearningKind | null>(null);
  const [lists, setLists] = useState<List[]>([]);
  const [moreFailed, setMoreFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const key = `${tenantId}:${attempt}`;
  const listKey = `${key}:${kind ?? "all"}`;
  const url = `/api/admin/agents/${agentId}/learning?tenantId=${encodeURIComponent(tenantId)}`;

  useEffect(() => {
    let active = true;
    void getJson<CompanyLearningSnapshot>(url).then((learning) => { if (active) setLoaded({ key, learning }); });
    return () => { active = false; };
  }, [url, key]);

  const learning = loaded?.key === key ? loaded.learning : null;
  const list = lists.find((item) => item.key === listKey) ?? (kind === null && learning ? { key: listKey, learnings: learning.learnings, nextOffset: learning.nextOffset } : null);

  async function loadPage(target: string, targetKind: LearningKind | null, offset: number, before: LearningEntry[]) {
    setLoadingMore(true);
    setMoreFailed(false);
    const page = await getJson<CompanyLearningPage>(`${url}&offset=${offset}${targetKind ? `&kind=${targetKind}` : ""}`);
    setLoadingMore(false);
    if (!page) { setMoreFailed(true); return; }
    setLists((prev) => [...prev.filter((item) => item.key !== target), { key: target, learnings: append(before, page.learnings), nextOffset: page.nextOffset }]);
  }

  function chooseKind(next: LearningKind | null) {
    setKind(next);
    setMoreFailed(false);
    const target = `${key}:${next ?? "all"}`;
    if (next && !lists.some((item) => item.key === target)) void loadPage(target, next, 0, []);
  }

  return {
    learning, loading: loaded?.key !== key, failed: loaded?.key === key && !loaded.learning,
    retry: () => setAttempt((count) => count + 1),
    kind, chooseKind, list, loadingMore, moreFailed,
    loadMore: () => loadPage(listKey, kind, list?.nextOffset ?? 0, list?.learnings ?? []),
  };
}

export type CompanyLearningState = ReturnType<typeof useCompanyLearning>;
