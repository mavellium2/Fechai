import { ButtonLink } from "@/components/ui/button";
import { CADASTRO_AFILIADO } from "@/modules/affiliates/config";
import { RESUMO } from "../conteudo";
import { EscadaPalco } from "./EscadaPalco";

/**
 * Primeira tela. No computador a escada sobe da esquerda para a direita e o texto ocupa o
 * espaço que ela deixa livre no alto.
 */
export function Hero() {
  return (
    <section data-tom="noite" className="overflow-hidden bg-ink text-white">
      <div className="relative mx-auto flex max-w-6xl flex-col px-4 pb-10 pt-4 lg:min-h-[min(calc(100svh-4rem),52rem)] lg:pt-20">
        <div className="relative z-10">
          <h1 className="font-display text-4xl font-bold leading-[1.04] tracking-tight sm:text-5xl lg:text-6xl xl:text-7xl">
            <span className="sr-only">Programa de afiliados do fechai. </span>
            <span className="block">Indique uma vez.</span> <span className="block">Receba todo mês.</span>
          </h1>
          <p className="mt-6 max-w-md text-pretty text-base leading-relaxed text-white/70 lg:text-xl lg:leading-relaxed">
            {RESUMO}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
            <ButtonLink href={CADASTRO_AFILIADO} variant="cta" size="lg" className="text-ink focus-visible:ring-offset-ink">
              Quero ser afiliado
            </ButtonLink>
            <a
              href="#ganhos"
              className="rounded-control text-base font-medium text-white underline decoration-white/30 underline-offset-4 transition-colors hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-iris"
            >
              Simular meus ganhos
            </a>
          </div>
        </div>
        <EscadaPalco />
      </div>
    </section>
  );
}
