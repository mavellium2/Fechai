import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/utils";
import { Bolha } from "../../../(marketing)/_components/Bolha";
import type { Fala } from "./cenas";

/** Um aviso do próprio painel: não é mensagem de ninguém. */
function Nota({ children }: { children: string }) {
  return (
    <motion.p
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.25, delay: 0.2 } }}
      exit={{ opacity: 0, y: -8, transition: { duration: 0.15 } }}
      className="absolute bottom-0 right-0 flex items-center gap-2.5 rounded-full bg-white px-4 py-2.5 text-sm font-medium text-ink sm:text-base"
    >
      <span className="size-2 rounded-full bg-signal" />
      {children}
    </motion.p>
  );
}

/** Os balões de um lado da cena. Na troca, os antigos saem juntos antes de os novos chegarem. */
export function Falas({ cena, falas, hora }: { cena: string; falas: Fala[]; hora: string }) {
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={cena}
        exit={{ opacity: 0, y: -8, transition: { duration: 0.2 } }}
        className={cn("relative flex items-end gap-3", falas[0]?.minha && "justify-end")}
      >
        <AnimatePresence>
          {falas.map(({ texto, minha, quem, nota }) =>
            nota ? (
              <Nota key={texto}>{texto}</Nota>
            ) : (
              <Bolha key={texto} minha={minha} quem={quem} hora={hora} espera={minha ? 0.3 : 0.1} className="w-fit max-w-xs">
                {texto}
              </Bolha>
            ),
          )}
        </AnimatePresence>
      </motion.div>
    </AnimatePresence>
  );
}
