import { siApple, siGooglecalendar, siInstagram, siMeta, siWhatsapp, type SimpleIcon } from "simple-icons";
import { DEFINICAO, RECURSOS } from "../_components/content";
import { COLUNA_PRESA, DUAS_COLUNAS, Secao, Titulo } from "../_components/Secao";

/** Logotipos dos serviços citados em cada grupo. O nome já está no texto. */
const MARCAS: Record<string, SimpleIcon[]> = {
  Conversas: [siWhatsapp, siInstagram],
  Agenda: [siGooglecalendar, siApple],
  "Campanhas e resultados": [siMeta],
};

function Marca({ icone }: { icone: SimpleIcon }) {
  return (
    <svg viewBox="0 0 24 24" className="size-4 fill-neutral" aria-hidden>
      <path d={icone.path} />
    </svg>
  );
}

/** O que é o produto em um parágrafo citável, e o inventário inteiro em texto. */
export function Recursos() {
  return (
    <Secao id="recursos" className={DUAS_COLUNAS}>
      <div className={COLUNA_PRESA}>
        <Titulo id="recursos">Tudo na mesma conta.</Titulo>
        <p className="mt-5 max-w-prose text-pretty text-base leading-relaxed text-neutral">{DEFINICAO}</p>
      </div>

      <div>
        <dl className="grid gap-10 sm:grid-cols-2 lg:gap-y-14">
          {RECURSOS.map(({ grupo, itens }) => (
            <div key={grupo}>
              <dt className="flex items-center gap-3 font-display text-xl font-semibold">
                {grupo}
                {MARCAS[grupo] && (
                  <span className="flex items-center gap-2">
                    {MARCAS[grupo].map((icone) => (
                      <Marca key={icone.slug} icone={icone} />
                    ))}
                  </span>
                )}
              </dt>
              {itens.map((item) => (
                <dd key={item} className="mt-3 text-pretty text-base leading-snug text-neutral">
                  {item}
                </dd>
              ))}
            </div>
          ))}
        </dl>
        <p className="mt-10 max-w-prose text-sm leading-relaxed text-neutral lg:mt-14">
          O CRM e a API oficial da Meta são ativados na sua conta a pedido.
        </p>
      </div>
    </Secao>
  );
}
