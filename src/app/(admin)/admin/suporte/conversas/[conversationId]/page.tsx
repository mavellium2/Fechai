import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { dateTimeLabel } from "@/lib/format";
import {
  getSupportConversationReader,
  readSupportConversation,
  readSupportConversationCursor,
  supportConversationPageLink,
  supportConversationsPath,
  type SupportCursorParams,
} from "@/modules/admin/support-conversations";

export const metadata: Metadata = { title: "Histórico da conversa no suporte" };
export const dynamic = "force-dynamic";

export default async function SupportConversationPage({
  params, searchParams,
}: {
  params: Promise<{ conversationId: string }>;
  searchParams: Promise<SupportCursorParams>;
}) {
  const reader = await getSupportConversationReader();
  if (!reader) redirect("/admin/suporte");

  const [{ conversationId }, query] = await Promise.all([params, searchParams]);
  const cursor = readSupportConversationCursor(query);
  const data = await readSupportConversation(reader, conversationId, cursor);
  if (!data) notFound();
  const path = `${supportConversationsPath}/${data.entry.id}`;
  const name = data.entry.lead.name?.trim().slice(0, 100);

  return (
    <div className="mx-auto max-w-3xl space-y-5 ph-no-capture ph-no-record">
      <PageHeader
        eyebrow="Suporte"
        title="Histórico da conversa"
        description={name}
        actions={<ButtonLink href={supportConversationsPath} variant="outline" size="sm" prefetch={false}>Voltar às conversas</ButtonLink>}
      />
      {data.messages.items.length === 0 && <Alert>Nenhuma mensagem nesta página.</Alert>}
      {data.messages.items.length > 0 && (
        <ol aria-label="Mensagens em ordem de envio" className="space-y-3">
          {data.messages.items.slice().reverse().map(({ id, role, createdAt, content, hasAudio }) => {
            const sender = role === "user" ? "Contato" : "Atendimento";
            return (
              <li key={id}>
                <Card className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-white/65">
                    <span>{sender}</span>
                    <time dateTime={createdAt.toISOString()}>{dateTimeLabel(createdAt)}</time>
                  </div>
                  {hasAudio && (
                    <audio controls preload="none" src={`${path}/audio/message/${id}`}
                      aria-label={`Áudio de ${sender.toLowerCase()} · ${dateTimeLabel(createdAt)}`} className="w-full max-w-sm" />
                  )}
                  <p className="whitespace-pre-wrap break-words text-sm text-white/90">{content}</p>
                </Card>
              </li>
            );
          })}
        </ol>
      )}
      {(cursor || data.messages.older) && (
        <nav aria-label="Paginação das mensagens" className="flex flex-wrap gap-2">
          {cursor && <ButtonLink href={path} variant="outline" size="sm" prefetch={false}>Mensagens mais recentes</ButtonLink>}
          {data.messages.older && <ButtonLink href={supportConversationPageLink(path, data.messages.older)} variant="outline" size="sm" prefetch={false}>Mensagens mais antigas</ButtonLink>}
        </nav>
      )}
      {data.surveys.length > 0 && (
        <Card className="space-y-3 p-4">
          <CardTitle>Áudios de pesquisas de satisfação recentes</CardTitle>
          <ul className="space-y-3">
            {data.surveys.map(({ id, commentAt, sentAt }) => {
              const date = commentAt ?? sentAt;
              return (
                <li key={id} className="space-y-1">
                  <time className="text-xs text-white/65" dateTime={date.toISOString()}>{dateTimeLabel(date)}</time>
                  <audio controls preload="none" aria-label={`Áudio de pesquisa de satisfação · ${dateTimeLabel(date)}`}
                    src={`${path}/audio/survey/${id}`} className="w-full max-w-sm" />
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
