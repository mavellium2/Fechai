"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { areaOf } from "@/modules/product-usage/areas";

/** Evita contar duas vezes o mesmo disparo (o modo estrito do React repete o efeito). */
let last = { area: "", at: 0 };

/** Conta a abertura de cada área do painel (não cada subpágina). Falha em silêncio. */
export function UsageBeacon() {
  const area = areaOf(usePathname() ?? "");
  useEffect(() => {
    if (!area || (last.area === area && Date.now() - last.at < 1_000)) return;
    last = { area, at: Date.now() };
    void fetch("/api/usage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ area }), keepalive: true }).catch(() => {});
  }, [area]);
  return null;
}
