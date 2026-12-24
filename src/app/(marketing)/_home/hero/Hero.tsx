import { ButtonLink } from "@/components/ui/button";
import { FRASE_TESTE } from "../../_components/content";
import { HeroPalco } from "./HeroPalco";

/**
 * Primeira tela. O título é o maior elemento pintado (LCP) e nunca é escondido por
 * animação: quem se move é o objeto ao lado dele.
 */
export function Hero() {
  return (
    <section data-tom="noite" className="overflow-hidden bg-ink text-white">
      <div className="mx-auto grid max-w-6xl items-center gap-6 px-4 pb-16 pt-4 lg:min-h-[min(calc(100svh-4rem),52rem)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-10 lg:py-16">
        <div className="lg:order-1">
          <h1 className="text-balance font-display text-4xl font-bold leading-[1.04] tracking-tight sm:text-5xl lg:text-6xl xl:text-7xl">
            {/* A frase não diz sozinha o que o produto é: buscadores e leitores de
                tela recebem a categoria junto. */}
            <span className="sr-only">fechai, agente de IA para WhatsApp. </span>
            A mensagem das 21h47 já foi respondida.
          </h1>
          <p className="mt-6 max-w-lg text-pretty text-base leading-relaxed text-white/70 lg:text-xl lg:leading-relaxed">
            O fechai é um agente de IA que atende o WhatsApp do seu negócio a qualquer hora. Ele tira
            dúvidas, marca na agenda, volta a falar com quem sumiu e chama a sua equipe quando
            precisa.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
            <ButtonLink href="/cadastro" variant="cta" size="lg" className="text-ink focus-visible:ring-offset-ink">
              Criar minha conta grátis
            </ButtonLink>
            <a
              href="#acoes"
              className="rounded-control text-base font-medium text-white underline decoration-white/30 underline-offset-4 transition-colors hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-iris"
            >
              Ver o que ele faz
            </a>
          </div>
          <p className="mt-5 text-sm text-white/60">{FRASE_TESTE}. Sem cartão.</p>
        </div>
        <HeroPalco />
      </div>
    </section>
  );
}
