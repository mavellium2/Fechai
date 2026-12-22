import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { dateTimeLabel } from "@/lib/format";
import {
  getSupportConversationReader,
  listSupportConversations,
  readSupportConversationCursor,
  supportConversationPageLink,
  supportConversationsPath,
  type SupportCursorParams,
} from "@/modules/admin/support-conversations";

export const metadata: Metadata = { title: "Conversas no suporte" };
export const dynamic = "force-dynamic";

export default async function SupportConversationsPage({ searchParams }: { searchParams: Promise<SupportCursorParams> }) {
  const reader = await getSupportConversationReader();
  if (!reader) redirect("/admin/suporte");

  const cursor = readSupportConversationCursor(await searchParams);
  const data = await listSupportConversations(reader, cursor);
  return (
    <div className="mx-auto max-w-3xl space-y-5 ph-no-capture ph-no-record">
      <PageHeader
        eyebrow="Suporte"
        title="Conversas"
        description="Consulta somente leitura."
        actions={<ButtonLink href="/admin/suporte" variant="outline" size="sm" prefetch={false}>Voltar ao suporte</ButtonLink>}
      />
      {data ? (
        <>
          {!data.items.length && <Alert>Nenhuma conversa nesta página.</Alert>}
          {data.items.length > 0 && (
            <Card>
              <ul className="divide-y divide-white/10">
                {data.items.map(({ id, updatedAt, lead }) => (
                  <li key={id}>
                    <Link href={`${supportConversationsPath}/${id}`} prefetch={false}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-control px-4 py-3 text-sm hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-iris">
                      <span className="min-w-0 break-words text-white">{lead.name?.trim().slice(0, 100) || `Conversa ${id.slice(-8)}`}</span>
                      <time dateTime={updatedAt.toISOString()} className="text-xs text-white/65">{dateTimeLabel(updatedAt)}</time>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {(cursor || data.older) && (
            <nav aria-label="Paginação das conversas" className="flex flex-wrap gap-2">
              {cursor && <ButtonLink href={supportConversationsPath} variant="outline" size="sm" prefetch={false}>Mais recentes</ButtonLink>}
              {data.older && <ButtonLink href={supportConversationPageLink(supportConversationsPath, data.older)} variant="outline" size="sm" prefetch={false}>Mais antigas</ButtonLink>}
            </nav>
          )}
        </>
      ) : (
        <Alert tone="warn">A consulta ficou indisponível. Confira o acesso no painel de suporte.</Alert>
      )}
    </div>
  );
}
