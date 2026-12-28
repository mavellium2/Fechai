"use client";

import { usePathname } from "next/navigation";
import { motion, useScroll, useSpring } from "motion/react";
import { useCalmo } from "./useCalmo";

/** Páginas para ler de cima a baixo. Nas outras, as próprias seções já mostram o andamento. */
const DE_TEXTO = ["/termos", "/privacidade"];

/** Barra de progresso de leitura das páginas de texto (scroll nativo, Motion só observa). */
export function ScrollProgress() {
  const calmo = useCalmo();
  const deTexto = DE_TEXTO.includes(usePathname());
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 180, damping: 28, restDelta: 0.001 });

  if (calmo || !deTexto) return null;
  return (
    <motion.div
      aria-hidden
      className="fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-signal"
      style={{ scaleX }}
    />
  );
}
