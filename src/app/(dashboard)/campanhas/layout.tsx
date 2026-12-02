import { requireCampaignActor } from "@/modules/campaigns/access";

/**
 * Porteira do produto: quem entrou só como afiliado não tem campanhas e é
 * levado ao painel de afiliado; quem não tem a permissão de campanhas no papel
 * da equipe (SEG-05) recebe 404. Tudo isso mora em `requireCampaignActor`. Fica
 * num layout, e não em cada page, para valer também para `/campanhas/[id]`.
 * (Cada action repete o guarda: layout não autoriza uma mutação.)
 */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireCampaignActor();
  return <>{children}</>;
}
