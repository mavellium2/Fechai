import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { WhatsappSummary as Summary } from "@/modules/integrations/whatsapp-summary";
import { AgentStatusToggle } from "./AgentStatusToggle";

const TONE = {
  success: { icon: CircleCheck, box: "border-success/30 bg-success/10", iconClass: "text-success" },
  warn: { icon: CircleAlert, box: "border-warn/30 bg-warn/10", iconClass: "text-warn" },
  neutral: { icon: CircleDashed, box: "border-white/10 bg-white/5", iconClass: "text-white/50" },
} as const;

/**
 * Faixa no topo de /integracoes/whatsapp: o estado em uma frase, o que está
 * errado (com botão para o cartão certo) e o interruptor do agente.
 */
export function WhatsappSummary({
  summary,
  agentName,
  agentEnabled,
}: {
  summary: Summary;
  agentName: string;
  agentEnabled: boolean;
}) {
  const tone = TONE[summary.tone];
  const Icon = tone.icon;
  return (
    <section
      aria-label="Resumo do WhatsApp"
      className={cn("space-y-3 rounded-surface border p-4 md:p-5", tone.box)}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p role="status" className="flex min-w-0 flex-1 items-start gap-2.5 text-sm text-white">
          <Icon size={18} aria-hidden className={cn("mt-0.5 shrink-0", tone.iconClass)} />
          <span>{summary.headline}</span>
        </p>
        <AgentStatusToggle agentName={agentName} agentEnabled={agentEnabled} />
      </div>
      {summary.problems.length > 0 && (
        <ul className="space-y-2 border-t border-white/10 pt-3">
          {summary.problems.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm text-white/80">
              <span>{p.message}</span>
              <ButtonLink href={p.href} variant="outline" size="sm">
                {p.action}
              </ButtonLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
