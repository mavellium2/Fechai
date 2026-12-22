import { PageHeader } from "@/components/ui/page-header";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/session";
import { getAccountRoles, isAffiliateOnly } from "@/modules/affiliates/roles";
import { SettingsNav } from "./SettingsNav";
import { settingsAccess, settingsGroups } from "./sections";

/**
 * Moldura de Configurações: título, menu lateral e um painel por seção. Vale
 * também para /configuracoes/equipe e /unidades, que têm a própria porteira.
 */
export default async function ConfiguracoesLayout({ children }: { children: React.ReactNode }) {
  const { session, member, tenantId } = await requireTenant();
  const [roles, tenant] = await Promise.all([
    getAccountRoles(session.user.id),
    !member.impersonating && hasPermission(member, "auditoria:ver")
      ? prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true } }) : null,
  ]);
  const groups = settingsGroups(settingsAccess(member, isAffiliateOnly(roles), tenant?.status === "active"));

  return (
    <div className="mx-auto w-full max-w-[86rem] space-y-5">
      <PageHeader eyebrow="configurações" title="Configurações" />
      <div className="grid items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-5">
        <SettingsNav groups={groups} />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
