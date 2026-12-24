"use client";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  COST_PERIOD_OPTIONS,
  type CostPeriodKey,
} from "@/modules/broadcasts/cost-period";

/**
 * Seletor de período das telas de custo. Grava `periodo`, `de` e `ate` na URL,
 * mantém os outros parâmetros e volta para a primeira página.
 */
export function CostPeriodSelect({
  value,
  de,
  ate,
}: {
  value: CostPeriodKey;
  de?: string;
  ate?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const current = useSearchParams();
  const [from, setFrom] = useState(de ?? "");
  const [to, setTo] = useState(ate ?? "");
  const [custom, setCustom] = useState(value === "custom");

  function go(next: { periodo: CostPeriodKey; de?: string; ate?: string }) {
    const params = new URLSearchParams(current.toString());
    params.delete("pagina");
    params.delete("page");
    params.set("periodo", next.periodo);
    for (const [key, day] of [["de", next.de], ["ate", next.ate]] as const) {
      if (next.periodo === "custom" && day) params.set(key, day);
      else params.delete(key);
    }
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        aria-label="Período do custo"
        size="sm"
        className="w-auto"
        value={custom ? "custom" : value}
        onChange={(e) => {
          const key = e.target.value as CostPeriodKey;
          setCustom(key === "custom");
          if (key !== "custom") go({ periodo: key });
          else if (from && to) go({ periodo: key, de: from, ate: to });
        }}
      >
        {COST_PERIOD_OPTIONS.map((option) => (
          <option key={option.key} value={option.key}>
            {option.label}
          </option>
        ))}
      </Select>
      {custom && (
        <>
          <Input
            type="date"
            aria-label="Do dia"
            className="h-9 w-auto"
            value={from}
            max={to || undefined}
            onChange={(e) => {
              setFrom(e.target.value);
              if (e.target.value && to) go({ periodo: "custom", de: e.target.value, ate: to });
            }}
          />
          <span className="text-xs text-white/60">até</span>
          <Input
            type="date"
            aria-label="Até o dia"
            className="h-9 w-auto"
            value={to}
            min={from || undefined}
            onChange={(e) => {
              setTo(e.target.value);
              if (from && e.target.value) go({ periodo: "custom", de: from, ate: e.target.value });
            }}
          />
        </>
      )}
    </div>
  );
}
