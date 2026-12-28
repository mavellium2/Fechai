import { cn } from "@/lib/utils";
import { SITE_URL } from "@/lib/seo";
import { REFERRAL_PARAM } from "@/modules/affiliates/config";
import { TESTE } from "../../_components/content";
import { COLUNA_PRESA, DUAS_COLUNAS, Secao, Titulo } from "../../_components/Secao";
import { DEIXAS } from "../conteudo";

const LINK = `${SITE_URL.replace(/^https?:\/\//, "")}/?${REFERRAL_PARAM}=SEUCODIGO`;
/** Vozes diferentes não começam na mesma linha. */
const RECUOS = ["", "sm:ml-16", "sm:ml-6", "sm:ml-24"];

/** O que se ouve por aí, e a resposta com o link. São exemplos: ninguém disse isso a nós. */
export function Deixas() {
  return (
    <Secao id="quando-indicar" className={DUAS_COLUNAS}>
      <div className={COLUNA_PRESA}>
        <Titulo id="quando-indicar">Ouviu uma destas? Mande o seu link.</Titulo>
        <p className="mt-5 max-w-prose text-pretty text-base leading-relaxed text-neutral">
          Você não precisa vender nada. A pessoa cria a conta, testa por {TESTE.trialDays} dias sem cartão e decide
          sozinha.
        </p>
      </div>
      <div>
        <ul className="grid gap-5">
          {DEIXAS.map(({ fala, quem }, i) => (
            <li key={fala} className="chega-rolando">
              <figure className={cn("w-fit max-w-md", RECUOS[i])}>
                <blockquote className="rounded-surface rounded-tl-sm border border-ink/10 bg-white px-5 py-4 text-pretty font-display text-lg font-semibold leading-snug lg:text-xl">
                  {fala}
                </blockquote>
                <figcaption className="mt-2 pl-1 text-sm text-neutral">{quem}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
        <figure className="chega-rolando ml-auto mt-8 w-fit max-w-md">
          <blockquote className="rounded-surface rounded-br-sm bg-iris px-5 py-4 text-pretty text-lg leading-snug text-white">
            Dá para resolver isso. Testa aqui:
            <span className="mt-1 block break-all font-mono text-sm text-white/85">{LINK}</span>
          </blockquote>
          <figcaption className="mt-2 pr-1 text-right text-sm text-neutral">Você</figcaption>
        </figure>
      </div>
    </Secao>
  );
}
