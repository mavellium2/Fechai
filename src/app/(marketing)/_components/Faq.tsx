import { Plus } from "lucide-react";
import { WHATSAPP_CONTATO } from "./content";
import { COLUNA_PRESA, DUAS_COLUNAS, LINK_NO_TEXTO, Secao, Titulo } from "./Secao";

/** `<details>` nativo: a resposta está no HTML mesmo fechada, e abre sem JavaScript. */
export function Faq({ perguntas }: { perguntas: readonly { q: string; a: string }[] }) {
  return (
    <Secao id="faq" className={DUAS_COLUNAS}>
      <div className={COLUNA_PRESA}>
        <Titulo id="faq">Perguntas frequentes</Titulo>
        <p className="mt-5 max-w-prose text-base leading-relaxed text-neutral">
          Ficou outra dúvida?{" "}
          <a href={WHATSAPP_CONTATO} target="_blank" rel="noreferrer noopener" className={LINK_NO_TEXTO}>
            Fale com a gente no WhatsApp
          </a>
        </p>
      </div>
      <div className="border-b border-ink/10">
        {perguntas.map(({ q, a }, i) => (
          <details key={q} name="faq" open={i === 0} className="group border-t border-ink/10 first:border-t-0">
            <summary className="flex cursor-pointer list-none items-baseline justify-between gap-6 rounded-control py-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-iris [&::-webkit-details-marker]:hidden">
              <h3 className="font-display text-lg font-semibold leading-snug">{q}</h3>
              <Plus
                size={18}
                aria-hidden
                className="shrink-0 translate-y-0.5 text-neutral transition-transform duration-200 group-open:rotate-45"
              />
            </summary>
            <p className="max-w-prose pb-6 text-pretty text-base leading-relaxed text-neutral">{a}</p>
          </details>
        ))}
      </div>
    </Secao>
  );
}
