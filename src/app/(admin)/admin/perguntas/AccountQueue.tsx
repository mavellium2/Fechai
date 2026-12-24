import { CircleCheck, CircleHelp, Inbox, type LucideIcon } from "lucide-react";
import { GapCard } from "@/app/(dashboard)/perguntas/GapCard";
import { Card } from "@/components/ui/card";
import { DetailHeader } from "@/components/ui/detail-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ViewTabLinks } from "@/components/ui/view-tab-links";
import type { GapAccount } from "@/modules/knowledge-gaps/accounts";
import { countGaps, listGaps, type GapStatus } from "@/modules/knowledge-gaps/queue";
import { mavelliumAnswers, type GapResponders } from "@/modules/knowledge-gaps/settings";
import { RespondersControl } from "./RespondersControl";
import { adminApproveGap, adminDismissGap, adminReopenGap, adminResumeGap, adminSaveGapDraft } from "./actions";

const WHO: Record<GapResponders, string> = {
  clinic: "A equipe da empresa responde e recebe os avisos. Aqui você só acompanha.",
  mavellium: "Só a Mavellium responde. A empresa acompanha a fila sem os botões.",
  both: "A equipe da empresa e a Mavellium podem responder.",
};
const TABS: { id: GapStatus; label: string; icon: LucideIcon }[] = [
  { id: "open", label: "Na fila", icon: CircleHelp },
  { id: "answered", label: "Respondidas", icon: CircleCheck },
  { id: "dismissed", label: "Descartadas", icon: Inbox },
];
const EMPTY: Record<GapStatus, { title: string; description: string }> = {
  open: { title: "Nenhuma pergunta esperando", description: "Quando o agente não souber responder algo, a pergunta aparece aqui com o trecho da conversa." },
  answered: { title: "Nenhuma resposta aprovada ainda", description: "Ao aprovar uma resposta, ela entra na base e o agente passa a responder sozinho." },
  dismissed: { title: "Nada descartado", description: "Perguntas que não são do negócio podem sair da fila sem ensinar nada ao agente." },
};

/** Fila de uma empresa. Sempre com nome e telefone mascarados; os botões só existem onde a Mavellium responde. */
export async function AccountQueue({ account, status }: { account: Pick<GapAccount, "id" | "name" | "responders">; status: GapStatus }) {
  const [gaps, counts] = await Promise.all([listGaps(account.id, status, { masked: true }), countGaps(account.id)]);
  return (
    <div className="w-full space-y-4">
      <DetailHeader
        back={{ href: "/admin/perguntas", label: "Perguntas" }} title={account.name} description={WHO[account.responders]}
        actions={
          <div className="space-y-2">
            <p aria-hidden className="text-sm font-medium text-ink panel:text-white">Quem responde</p>
            <RespondersControl key={account.id} tenantId={account.id} tenantName={account.name} value={account.responders} />
          </div>
        }
      />
      <ViewTabLinks
        label={`Perguntas de ${account.name}`} active={status} tabs={TABS.map((tab) => ({ ...tab, count: counts[tab.id] }))}
        href={(id) => `/admin/perguntas?conta=${account.id}${id === "open" ? "" : `&status=${id}`}`}
      />
      {gaps.length === 0
        ? <Card><EmptyState icon={TABS.find((tab) => tab.id === status)!.icon} title={EMPTY[status].title} description={EMPTY[status].description} /></Card>
        : (
          <ul className="space-y-4">
            {gaps.map((gap) => (
              <li key={gap.id} id={`pergunta-${gap.id}`} className="scroll-mt-4">
                <GapCard
                  gap={gap} canAnswer={mavelliumAnswers(account.responders)} linkConversations={false}
                  actions={{
                    draft: adminSaveGapDraft.bind(null, account.id),
                    approve: adminApproveGap.bind(null, account.id),
                    dismiss: adminDismissGap.bind(null, account.id),
                    reopen: adminReopenGap.bind(null, account.id),
                    resume: adminResumeGap.bind(null, account.id),
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      {counts[status] > gaps.length && <p className="text-sm text-neutral panel:text-white/60">Mostrando {gaps.length} de {counts[status].toLocaleString("pt-BR")} perguntas.</p>}
    </div>
  );
}
