"use client";

import { useState } from "react";
import { formatBRL } from "@/lib/format";
import { bpsToPercentLabel, nextTierFor, tierFor } from "@/modules/affiliates/config";
import { PLANOS_PAGOS } from "../../_components/content";
import { Secao, Titulo } from "../../_components/Secao";
import { CARTEIRA_INICIAL, PLANO_EXEMPLO, porClienteEm } from "../conteudo";
import { Regua } from "./Regua";
import { Tabuleiro } from "./Tabuleiro";

const quantos = (n: number) => `${n} ${n === 1 ? "cliente" : "clientes"}`;

function Planos({ escolhido, aoEscolher }: { escolhido: string; aoEscolher: (key: string) => void }) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-neutral">Plano que eles assinam</legend>
      <div className="mt-3 grid grid-cols-3 overflow-hidden rounded-control border border-ink/15">
        {PLANOS_PAGOS.map((plano) => (
          <label
            key={plano.key}
            className="cursor-pointer border-l border-ink/15 px-3 py-2.5 transition-colors first:border-l-0 hover:bg-ink/5 has-checked:bg-iris has-checked:text-white has-focus-visible:outline-2 has-focus-visible:-outline-offset-4 has-focus-visible:outline-iris has-checked:has-focus-visible:outline-white"
          >
            <input
              type="radio"
              name="plano-simulado"
              value={plano.key}
              checked={plano.key === escolhido}
              onChange={() => aoEscolher(plano.key)}
              className="sr-only"
            />
            <span className="block font-display text-base font-semibold">{plano.name}</span>
            <span className="block text-sm tabular-nums opacity-80">{plano.priceLabel}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Quanto entra por mês, conforme quantos clientes seguem assinando. Níveis e conta na mesma peça. */
export function Ganhos() {
  const [planoKey, setPlanoKey] = useState<string>(PLANO_EXEMPLO.key);
  const [clientes, setClientes] = useState(CARTEIRA_INICIAL.clientes);
  const plano = PLANOS_PAGOS.find(({ key }) => key === planoKey) ?? PLANO_EXEMPLO;
  const nivel = tierFor(clientes);
  const proximo = nextTierFor(clientes);
  const porCliente = porClienteEm(plano.priceCents, clientes);
  const mensal = formatBRL(porCliente * clientes);

  return (
    <Secao id="ganhos">
      <div className="grid gap-x-16 gap-y-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:items-center">
        <div>
          <Titulo id="ganhos">Quanto entra por mês</Titulo>
          <p className="mt-5 max-w-prose text-pretty text-base leading-relaxed text-neutral">
            Cada bloco é um cliente que segue assinando, e a altura é quanto ele rende para você. Encheu o tabuleiro,
            você sobe de nível, e a comissão nova vale para todos, inclusive os antigos.
          </p>
          <div className="mt-8 max-w-md">
            <Planos escolhido={plano.key} aoEscolher={setPlanoKey} />
          </div>
          <p className="mt-8">
            <span className="block text-sm font-medium text-neutral">Você recebe por mês</span>
            <span className="mt-1 block font-display text-5xl font-bold tabular-nums tracking-tight lg:text-6xl">{mensal}</span>
          </p>
          <p className="mt-3 min-h-[3.25rem] max-w-prose text-pretty text-base leading-relaxed text-neutral">
            {quantos(clientes)} no {plano.name}, {formatBRL(porCliente)} de cada um ({bpsToPercentLabel(nivel.bps)}).{" "}
            {proximo &&
              `Com mais ${proximo.salesToGo}, a comissão sobe para ${bpsToPercentLabel(proximo.tier.bps)}.`}
          </p>
        </div>
        <Tabuleiro
          clientes={clientes}
          centavosPorCliente={porCliente}
          inicial={CARTEIRA_INICIAL}
          className="-mx-4 aspect-[3/2] lg:mx-0"
        />
      </div>
      <div className="mt-4 lg:mt-10">
        <Regua clientes={clientes} aoMudar={setClientes} texto={`${quantos(clientes)}, ${mensal} por mês, nível ${nivel.label}`} />
      </div>
    </Secao>
  );
}
