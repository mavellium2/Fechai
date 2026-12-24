import { BROADCAST_PER_MINUTE } from "@/modules/broadcasts/estimate";
import { messageCostLabel } from "@/modules/broadcasts/holiday-copy";

/** O que a clínica precisa saber antes de ativar: como a mensagem é enviada e quanto custa. */
export function HowItWorks() {
  return (
    <section aria-labelledby="como-enviada" className="space-y-3 rounded-surface border border-white/10 p-5">
      <h2 id="como-enviada" className="font-display text-lg font-semibold text-white">Como esta mensagem é enviada</h2>
      <p className="text-sm text-white/85">
        É um <strong className="font-semibold text-white">disparo pela API oficial da Meta</strong>, com um modelo de
        mensagem da categoria <strong className="font-semibold text-white">Marketing</strong>. Não sai pelo QR code do
        WhatsApp. Sem a API oficial conectada, não dá para ativar.
      </p>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-white/85">
        <li>Ao ativar, o Fechai cria o modelo e pede a aprovação da Meta.</li>
        <li>
          A mensagem não sai na hora. Sai no dia e no horário que aparecem no cartão (Natal: 00:00 do dia 25; Ano Novo: o
          dia e o horário que você escolher), a {BROADCAST_PER_MINUTE} mensagens por minuto.
        </li>
        <li>
          Se o modelo não estiver aprovado nesse horário, o envio <strong className="font-semibold text-white">pausa e ninguém
          recebe</strong>. Depois de aprovado, é preciso retomar em Disparos.
        </li>
      </ol>
      <p className="text-sm text-white/85">
        <strong className="font-semibold text-white">Custo:</strong> a Meta cobra cada mensagem entregue como Marketing,
        cerca de {messageCostLabel()} por mensagem. Quem não receber (número inativo, por exemplo) não é cobrado.
      </p>
      <p className="text-sm text-white/85">
        <strong className="font-semibold text-white">Depois do envio:</strong> quem tocar em “Parar mensagens” sai dos
        envios futuros. As respostas caem no atendimento normal do agente. Desativar antes do horário cancela tudo;
        durante o envio, cancela só quem ainda não recebeu.
      </p>
      <details className="rounded-control border border-white/10 px-3 py-2 text-sm text-white/85">
        <summary className="cursor-pointer font-medium text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
          Receber sem pagar?
        </summary>
        <p className="mt-2">
          Quem escreveu para a clínica nas últimas 24 horas pode receber a mensagem dentro da conversa, na resposta do
          agente, sem custo extra. Isso vale no Ano Novo (veja o cartão). O disparo é sempre pago para quem não falou
          com a clínica recentemente.
        </p>
      </details>
    </section>
  );
}
