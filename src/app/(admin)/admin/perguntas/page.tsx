import { Building2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { relativeTime } from "@/lib/format";
import { requireSuperadmin } from "@/lib/session";
import { findGapAccount, listGapAccounts, type GapAccount } from "@/modules/knowledge-gaps/accounts";
import { parseGapStatus } from "@/modules/knowledge-gaps/queue";
import { AccountQueue } from "./AccountQueue";
import { QuestionList } from "./QuestionList";
import type { AccountRow } from "./account-list";

export const metadata = { title: "Perguntas" };

const toRow = ({ oldestAskedAt, questions, ...account }: GapAccount): AccountRow => ({
  ...account, oldestAskedAt: oldestAskedAt?.toISOString() ?? null,
  questions: questions.map(({ firstAskedAt, ...question }) => ({ ...question, waiting: relativeTime(firstAskedAt) })),
});

/**
 * Filas de perguntas de todas as contas, do lado da Mavellium. Nome e
 * telefone dos contatos são SEMPRE mascarados aqui (LGPD): a Mavellium
 * precisa do contexto da pergunta para responder, não de quem é o paciente.
 * A fila aparece para toda conta; responder, só onde a conta incluiu a Mavellium.
 */
export default async function AdminPerguntasPage({ searchParams }: { searchParams: Promise<{ conta?: string | string[]; status?: string | string[] }> }) {
  await requireSuperadmin();
  const params = await searchParams;
  const account = typeof params.conta === "string" ? await findGapAccount(params.conta) : null;
  if (account) return <AccountQueue account={account} status={parseGapStatus(params.status)} />;

  const rows = (await listGapAccounts()).map(toRow);
  return (
    <div className="w-full space-y-6">
      <PageHeader eyebrow="admin" title="Perguntas" description="Veja o que os agentes não souberam responder e ensine a resposta. Nome e telefone dos contatos aparecem mascarados." />
      {rows.length === 0
        ? <Card><EmptyState icon={Building2} title="Nenhuma empresa ativa" description="Quando uma empresa ativa tiver um agente, as perguntas dele aparecem aqui." /></Card>
        : <QuestionList rows={rows} />}
    </div>
  );
}
