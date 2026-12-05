"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const PULSE_MS = 20_000;

/** A fila muda sozinha: relê enquanto a aba estiver visível. */
export function QueueRefresh() {
  const router = useRouter();
  useEffect(() => {
    const check = () => { if (document.visibilityState === "visible") router.refresh(); };
    const timer = window.setInterval(check, PULSE_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [router]);
  return null;
}
