import { Secao, Titulo } from "../../_components/Secao";
import { Quadro } from "./Quadro";

const PONTOS = [
  {
    titulo: "O quadro segue a conversa",
    texto: "Respondeu, marcou, compareceu: a pessoa muda de etapa sem ninguém arrastar.",
  },
  {
    titulo: "O próximo passo fica marcado",
    texto: "Com dia, canal e quem vai chamar. Quem ficou sem data aparece em destaque.",
  },
  {
    titulo: "O cliente continua por perto",
    texto:
      "Depois da venda, a pesquisa de satisfação, os parabéns de aniversário e a mensagem de fim de ano saem pelo WhatsApp.",
  },
];

/** O CRM e o relacionamento: a jornada termina no quadro de vendas, e aqui ele se abre. */
export function Crm() {
  return (
    <Secao id="crm" className="border-t-0">
      <div className="crm-eixo grid gap-5 lg:items-end">
        <div className="max-w-xl lg:col-span-2">
          <Titulo id="crm">Um CRM que se preenche sozinho e não esquece ninguém.</Titulo>
        </div>
        <p className="max-w-prose text-pretty text-base leading-relaxed text-neutral">
          Cada conversa vira uma ficha, com a origem e o histórico em ordem. A sua equipe abre e já sabe com quem está
          falando.
        </p>
      </div>

      <div className="mt-10 lg:mt-14">
        <Quadro />
      </div>
      <p className="mt-3 text-sm text-neutral">Pessoas fictícias. O CRM é ativado na sua conta a pedido.</p>

      <dl className="crm-eixo mt-12 grid gap-8 md:grid-cols-3 lg:mt-16">
        {PONTOS.map(({ titulo, texto }) => (
          <div key={titulo}>
            <dt className="text-balance font-display text-xl font-semibold leading-snug">{titulo}</dt>
            <dd className="mt-2 text-pretty text-base leading-relaxed text-neutral">{texto}</dd>
          </div>
        ))}
      </dl>
    </Secao>
  );
}
