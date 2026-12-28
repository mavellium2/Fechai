import { motion } from "motion/react";
import { cn } from "@/lib/utils";

/** Um balão que chega na conversa. O do agente vem depois, para dar tempo de ler a pergunta. */
export function Bolha({
  minha = false,
  quem,
  hora,
  espera = minha ? 0.6 : 0,
  className,
  children,
}: {
  minha?: boolean;
  /** Quem escreveu, quando não é óbvio. */
  quem?: string;
  hora: string;
  espera?: number;
  className?: string;
  children: string;
}) {
  return (
    <motion.p
      initial={{ opacity: 0, y: 14, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8, transition: { duration: 0.2, ease: "easeIn" } }}
      transition={{ duration: 0.28, ease: "easeOut", delay: espera }}
      className={cn(
        "rounded-surface px-4 py-3 text-sm leading-snug sm:text-base sm:leading-snug",
        minha ? "origin-bottom-right rounded-br-sm bg-iris text-white" : "origin-top-left rounded-tl-sm bg-white text-ink",
        className,
      )}
    >
      {quem && <span className="mb-0.5 block text-xs font-medium text-white/85">{quem}</span>}
      {children}
      <span className={cn("float-right ml-2 mt-1.5 font-mono text-micro", minha ? "text-white/85" : "text-neutral")}>
        {hora}
      </span>
    </motion.p>
  );
}
