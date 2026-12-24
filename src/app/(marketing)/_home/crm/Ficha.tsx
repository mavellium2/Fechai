import type { CSSProperties } from "react";
import { COLUNAS, colunaEm, type Pessoa } from "./pessoas";

const ordem = (p: number) => ({ "--p": p }) as CSSProperties;

/** Tudo o que aconteceu com a pessoa, em ordem, e o que está marcado para depois. */
export function Ficha({ pessoa, aberta, passo }: { pessoa: Pessoa; aberta: boolean; passo: number }) {
  const { nome, origem, historia, proximo } = pessoa;
  return (
    <article data-aberta={aberta} className="crm-ficha flex flex-col p-5 lg:p-8">
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="font-display text-2xl font-bold tracking-tight">{nome}</h3>
        <p className="flex items-center gap-2 text-sm font-medium">
          <span className="size-2 rounded-full bg-signal" aria-hidden />
          {COLUNAS[colunaEm(pessoa, passo)]}
        </p>
      </div>
      <p className="mt-1 text-sm text-neutral">{origem}</p>

      <ol className="mt-6">
        {historia.map(({ quando, oque }, i) => (
          <li key={oque} data-escrito={i < passo} style={ordem(i)} className="crm-fato">
            <span className="text-sm tabular-nums text-neutral">{quando}</span>
            <span className="text-pretty">{oque}</span>
          </li>
        ))}
      </ol>
      <span aria-hidden data-escrito={passo > historia.length} style={ordem(historia.length)} className="crm-espera" />
      <div data-escrito={passo > historia.length} style={ordem(historia.length)} className="crm-fato crm-proximo">
        <span className="text-sm font-medium tabular-nums text-signal-ink">{proximo.quando}</span>
        <p>
          <span className="block text-sm font-medium text-signal-ink">Próximo contato</span>
          <span className="block font-medium">{proximo.oque}</span>
          <span className="block text-sm text-neutral">{proximo.como}</span>
        </p>
      </div>
    </article>
  );
}
