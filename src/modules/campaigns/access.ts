import { notFound } from "next/navigation";
import { sessionCan } from "@/lib/permissions";
import { requireProductAccess } from "@/lib/require-product";

/**
 * Quem está agindo numa tela ou action de campanhas.
 *
 * `tenantId` e `userId` vêm SEMPRE da sessão: nenhum campo de formulário, id de
 * URL ou argumento de action define de que conta é a campanha. Mesmo padrão de
 * `broadcasts/access.ts` — esconder item de menu ou botão não autoriza nada, e
 * por isso cada action repete esta chamada.
 */
export type CampaignActor = {
  tenantId: string;
  userId: string;
  /** Para a trilha de auditoria e mensagens: e-mail, nome ou, no limite, o id. */
  label: string;
  canEdit: boolean;
};

/**
 * Pode criar, editar, pausar e arquivar campanhas?
 *
 * Este é o ponto ÚNICO da permissão (SEG-05): Dono e Admin. A tela e as
 * actions leem `canEdit` e recusam por ele.
 */
function canEditCampaigns(user: { teamRole?: unknown }): boolean {
  return sessionCan(user, "campanhas:gerenciar");
}

/** Porteira de toda action e página de campanhas. Repassa o redirect de quem só é afiliado. */
export async function requireCampaignActor(): Promise<CampaignActor> {
  const { session } = await requireProductAccess();
  // Sem a permissão, campanhas não existe para a pessoa (o layout já recusa a tela).
  if (!canEditCampaigns(session.user)) notFound();
  return {
    tenantId: session.user.tenantId,
    userId: session.user.id,
    label: session.user.email ?? session.user.name ?? session.user.id,
    canEdit: canEditCampaigns(session.user),
  };
}
