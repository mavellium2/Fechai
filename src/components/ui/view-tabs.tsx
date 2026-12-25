"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { viewTabBar, viewTabClass, viewTabIcon } from "./view-tab-style";

export type ViewTab<T extends string> = { id: T; label: string; icon: LucideIcon; count?: number };

/** Abas de uma tela só. Quando cada aba é um endereço, use `ViewTabLinks`. Setas, Home e End trocam de aba, como o leitor de tela anuncia. */
export function ViewTabs<T extends string>({
  tabs, active, onChange, label, idBase,
}: {
  tabs: ViewTab<T>[]; active: T; onChange: (id: T) => void; label: string; idBase: string;
}) {
  const list = useRef<HTMLDivElement>(null);

  // No celular as abas rolam para o lado: a aberta precisa aparecer inteira. Rola só a faixa, não a página.
  useEffect(() => {
    const tab = list.current?.querySelector<HTMLElement>(`[aria-selected="true"]`);
    if (list.current && tab) list.current.scrollLeft = tab.offsetLeft - (list.current.clientWidth - tab.offsetWidth) / 2;
  }, [active]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === active);
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = tabs[(next + tabs.length) % tabs.length];
    onChange(target.id);
    document.getElementById(`${idBase}-tab-${target.id}`)?.focus();
  }

  return (
    <div ref={list} role="tablist" aria-label={label} onKeyDown={onKeyDown} className={viewTabBar}>
      {tabs.map(({ id, label: text, icon: Icon, count }) => {
        const on = id === active;
        return (
          <button
            key={id}
            id={`${idBase}-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`${idBase}-panel`}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(id)}
            className={viewTabClass(on)}
          >
            <Icon size={16} aria-hidden className={viewTabIcon(on)} />
            {text}
            {count !== undefined && <span className="tabular-nums opacity-90">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function ViewPanel({ idBase, active, children }: { idBase: string; active: string; children: ReactNode }) {
  return <div role="tabpanel" id={`${idBase}-panel`} aria-labelledby={`${idBase}-tab-${active}`}>{children}</div>;
}
