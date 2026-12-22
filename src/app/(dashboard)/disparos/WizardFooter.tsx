import Link from "next/link";
import { ArrowLeft, ArrowRight, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Audience, Review, SendSchedule, Step } from "./broadcast-draft";

function footerMessage({ step, missing, audience, review }: Pick<FooterProps, "step" | "missing" | "audience" | "review">) {
  if (missing.length) return `Para continuar: ${missing.join(", ")}.`;
  if (step === 2) {
    if (audience.source === "file") return "Tudo certo. Vamos ler a planilha e montar a revisão.";
    const total = audience.listContacts.length;
    return `${total} ${total === 1 ? "contato" : "contatos"} prontos.`;
  }
  return step === 3 && review
    ? "O rascunho fica salvo: dá para sair e continuar depois."
    : "Escolha uma mensagem para continuar.";
}

type FooterProps = {
  step: Step;
  missing: string[];
  audience: Audience;
  review: Review | null;
  start: SendSchedule["start"];
  hasTemplate: boolean;
  busy: boolean;
  preparing: boolean;
  sending: boolean;
  onGo: (step: Step) => void;
  onReview: () => void;
  onSend: () => void;
};

/** Rodapé fixo: diz o que falta e leva à etapa seguinte. */
export function WizardFooter(props: FooterProps) {
  const { step, missing, review, start, hasTemplate, busy, preparing, sending, onGo, onReview, onSend } = props;
  return (
    <footer className="sticky bottom-0 z-10 -mx-1 flex flex-col gap-3 border-t border-white/10 bg-ink/95 px-1 py-3 backdrop-blur sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-white/65" aria-live="polite">
        {footerMessage(props)}
      </p>
      <div className="flex gap-2">
        {step === 1 ? (
          <Link
            href="/disparos"
            className="inline-flex h-10 items-center rounded-control px-4 text-sm text-white/70 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
          >
            Cancelar
          </Link>
        ) : (
          <Button variant="ghost" disabled={busy} onClick={() => onGo((step - 1) as Step)}>
            <ArrowLeft size={16} aria-hidden />
            Voltar
          </Button>
        )}
        {step === 1 && hasTemplate && (
          <Button onClick={() => onGo(2)}>
            Próximo
            <ArrowRight size={16} aria-hidden />
          </Button>
        )}
        {step === 2 && (
          <Button loading={preparing} disabled={missing.length > 0 || busy} onClick={onReview}>
            Revisar
            <ArrowRight size={16} aria-hidden />
          </Button>
        )}
        {step === 3 && review && (
          <Button variant="cta" loading={sending} disabled={missing.length > 0 || busy} onClick={onSend}>
            <Send size={16} aria-hidden />
            {start === "scheduled" ? "Agendar" : "Enviar"} {review.recipients.length}{" "}
            {review.recipients.length === 1 ? "mensagem" : "mensagens"}
          </Button>
        )}
      </div>
    </footer>
  );
}
