"use client";

import { usePathname } from "next/navigation";
import { motion, useScroll, useSpring } from "motion/react";
import { useCalmo } from "./useCalmo";

/**
 * Barra de progresso de leitura das páginas de texto (scroll nativo, Motion só observa).
 * A home fica sem ela: a própria jornada já mostra o andamento.
 */
export function ScrollProgress() {
  const calmo = useCalmo();
  const naHome = usePathname() === "/";
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 180, damping: 28, restDelta: 0.001 });

  if (calmo || naHome) return null;
  return (
    <motion.div
      aria-hidden
      className="fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-signal"
      style={{ scaleX }}
    />
  );
}
