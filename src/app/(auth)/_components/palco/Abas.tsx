import { Pause, Play } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import { CENAS } from "./roteiro";
import type { Roteiro } from "./useRoteiro";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
const soma = (tempos: readonly number[]) => tempos.reduce((total, ms) => total + ms, 0);

/** Quanto da cena já passou no começo e no fim do ato. Fora de movimento, a linha fica cheia. */
function trecho({ passo: { cena, ato, ms }, andando }: Roteiro) {
  const { tempos } = CENAS[cena];
  const antes = soma(tempos.slice(0, ato));
  return andando ? [antes, antes + ms].map((parte) => parte / soma(tempos)) : [1, 1];
}

/** As cenas do painel. Escolher uma mostra só ela; o botão no fim volta a passar todas. */
export function Abas({ roteiro, comPausa }: { roteiro: Roteiro; comPausa: boolean }) {
  const { passo, volta, andando, seguindo, escolhe, alterna } = roteiro;
  const [de, ate] = trecho(roteiro);
  const Icone = seguindo ? Pause : Play;
  return (
    <div role="group" aria-label="O que o fechai faz" className="flex items-center gap-3">
      {CENAS.map(({ chave, nome }, cena) => {
        const ativa = cena === passo.cena;
        return (
          <button
            key={chave}
            type="button"
            aria-current={ativa || undefined}
            onClick={() => escolhe(cena)}
            className={cn(
              "flex-1 rounded-sm py-2 text-left text-sm font-medium transition-colors",
              FOCO,
              ativa ? "text-white" : "text-white/60 hover:text-white",
            )}
          >
            <span aria-hidden className="mb-2 block h-0.5 overflow-hidden rounded-full bg-white/20">
              {ativa && (
                <motion.span
                  key={`${volta} ${passo.ato} ${andando}`}
                  // Como texto, o navegador anima sozinho, sem uma conta por quadro.
                  initial={{ transform: `scaleX(${de})` }}
                  animate={{ transform: `scaleX(${ate})` }}
                  transition={{ duration: andando ? passo.ms / 1000 : 0, ease: "linear" }}
                  className="block h-full origin-left bg-white"
                />
              )}
            </span>
            {nome}
          </button>
        );
      })}
      {comPausa && (
        <button
          type="button"
          onClick={alterna}
          aria-label={seguindo ? "Pausar a demonstração" : "Passar todas as cenas"}
          className={cn(
            "-mr-2.5 flex size-10 shrink-0 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white",
            FOCO,
          )}
        >
          <Icone size={16} aria-hidden />
        </button>
      )}
    </div>
  );
}
