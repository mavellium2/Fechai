import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { bpsToPercentLabel, MAX_COMMISSION_BPS } from "@/modules/affiliates/config";
import type { Plan } from "@/modules/billing/plans";
import { FRASE_TESTE, PLANOS_PAGOS } from "../_components/content";
import { LINK_NO_TEXTO, Secao, Titulo } from "../_components/Secao";

const numero = (n: number) => n.toLocaleString("pt-BR");
/** Com este teto, nenhuma habilidade fica de fora. */
const TODAS = Math.max(...PLANOS_PAGOS.map((plano) => plano.maxActiveActions));

/** Limites lidos de `PLANS`: mudou o plano, mudou a página. */
function limites(plano: Plan): [string, string][] {
  return [
    ["Mensagens por mês", numero(plano.messagesPerMonth)],
    ["Agentes", numero(plano.maxAgents)],
    ["Habilidades ligadas", plano.maxActiveActions >= TODAS ? "Todas" : numero(plano.maxActiveActions)],
    ["Pessoas na equipe", numero(plano.maxUsers)],
    ["Unidades", numero(plano.maxUnits)],
    ["Números de WhatsApp", numero(plano.maxWhatsappNumbers)],
  ];
}

function Coluna({ plano }: { plano: Plan }) {
  return (
    <li
      className={cn(
        "flex flex-col border-t border-ink/10 p-6 first:border-t-0 md:border-l md:border-t-0 md:first:border-l-0 lg:p-8",
        plano.highlight && "bg-white",
      )}
    >
      <h3 className="flex items-baseline justify-between gap-3 font-display text-xl font-semibold">
        {plano.name}
        {plano.highlight && <span className="font-sans text-sm font-medium text-iris">Recomendado</span>}
      </h3>
      <p className="mt-4 flex items-baseline gap-2">
        <span className="font-display text-4xl font-bold tracking-tight lg:text-5xl">{plano.priceLabel}</span>
        <span className="text-sm text-neutral">por mês</span>
      </p>
      <dl className="mt-8 flex-1 text-sm">
        {limites(plano).map(([rotulo, valor]) => (
          <div key={rotulo} className="flex items-baseline justify-between gap-4 border-t border-ink/10 py-2.5">
            <dt className="text-neutral">{rotulo}</dt>
            <dd className="font-medium tabular-nums">{valor}</dd>
          </div>
        ))}
      </dl>
      <ButtonLink href="/cadastro" variant="outline" className="mt-6">
        Começar com o {plano.name}
      </ButtonLink>
    </li>
  );
}

export function Planos() {
  return (
    <Secao id="planos">
      <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
        <div className="max-w-2xl">
          <Titulo id="planos">Teste primeiro. Depois, pague pelo volume.</Titulo>
          <p className="mt-5 max-w-prose text-pretty text-base leading-relaxed text-neutral">
            São {FRASE_TESTE}, sem cartão. Mensagem é cada resposta que a IA envia: o que a sua
            equipe escreve não entra na conta.
          </p>
        </div>
        <ButtonLink href="/cadastro" variant="cta" size="lg" className="self-start text-ink lg:self-auto">
          Criar minha conta grátis
        </ButtonLink>
      </div>

      <ul className="mt-12 grid overflow-hidden rounded-surface border border-ink/10 md:grid-cols-3 lg:mt-16">
        {PLANOS_PAGOS.map((plano) => (
          <Coluna key={plano.key} plano={plano} />
        ))}
      </ul>

      <p className="mt-8 text-pretty text-base leading-relaxed text-neutral">
        Indica o fechai para outros negócios? Receba até {bpsToPercentLabel(MAX_COMMISSION_BPS)} por mês
        enquanto eles assinarem.{" "}
        <Link href="/afiliados" className={LINK_NO_TEXTO}>
          Conhecer o programa de afiliados
        </Link>
      </p>
    </Secao>
  );
}
