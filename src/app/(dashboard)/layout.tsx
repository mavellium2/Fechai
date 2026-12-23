import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireOwner, requirePagePermission } from "@/lib/session";
import { profilePrompt } from "@/modules/signup/profile-prompt";
import { ProfileQuestions } from "./ProfileQuestions";
import { SuspendedAccount } from "./SuspendedAccount";
import { sessionCan, sessionTeamRole, type Grantee, type Permission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { auth, signOut } from "@/auth";
import { getUsageSummary } from "@/modules/billing/usage";
import { getAccountRoles, isAffiliateOnly } from "@/modules/affiliates/roles";
import { chatOnboardingEnabled } from "@/modules/onboarding-chat/session";
import { firstAgentRedirectTarget } from "@/modules/first-agent/state";
import { endSupportAccess } from "@/modules/admin/support-access";
import { supportPanel } from "@/modules/admin/support-panel";
import { SupportBanner } from "@/components/shell/SupportBanner";
import { PanelShell } from "@/components/shell/PanelShell";
import { UsageBeacon } from "@/components/shell/UsageBeacon";
import type { NavItem } from "@/components/shell/ShellNav";
import { contactsLabel } from "@/modules/contacts/labels";
import { VocabularyProvider } from "@/components/vocabulary";

/**
 * Telas do produto (agente de WhatsApp) — só para quem marcou "usar no meu
 * negócio". Cada uma diz a permissão do papel na equipe que a abre (SEG-05): o
 * menu só esconde, quem recusa de verdade é o layout de cada área.
 */
const NAV_PRODUTO: (NavItem & { permission?: Permission })[] = [
  { href: "/inicio", label: "Início", icon: "Home" },
  { href: "/conversas", label: "Conversas", icon: "MessagesSquare", permission: "conversas:ver" },
  { href: "/agenda", label: "Agenda", icon: "CalendarDays", permission: "agenda:operar" },
  { href: "/perguntas", label: "Perguntas", icon: "CircleHelp", permission: "perguntas:ver" },
  { href: "/contatos", label: "Contatos", icon: "Users", permission: "conversas:ver" },
  { href: "/agentes", label: "Agentes", icon: "Bot", permission: "agentes:configurar" },
];

/** Só para quem está no programa de afiliados. */
const NAV_AFILIADO: NavItem = { href: "/afiliado", label: "Afiliado", icon: "HandCoins" };

/** Campanhas: as ações de marketing da conta. É do produto e não depende da Meta (Disparos é que depende). */
const NAV_CAMPANHAS: NavItem = { href: "/campanhas", label: "Campanhas", icon: "Megaphone" };

const NAV_CRM: NavItem = { href: "/crm", label: "CRM", icon: "Columns3" };

/** Relatórios servem aos dois papéis (a aba de afiliados vive lá dentro). */
const NAV_RELATORIOS: NavItem = { href: "/relatorios", label: "Relatórios", icon: "BarChart3" };

/** Sempre presente: é onde os papéis são ligados/desligados. */
const NAV_CONFIG: NavItem = { href: "/configuracoes", label: "Configurações", icon: "Settings" };

/**
 * Monta o menu a partir dos papéis da conta.
 *
 * Quem é só afiliado não vê Agentes, Conversas nem WhatsApp: são telas de um
 * produto que essa pessoa não usa, e um menu cheio de itens inúteis é pior que
 * um menu curto. Configurações fica sempre por último — é de lá que a pessoa
 * liga o outro papel quando quiser.
 */
function navFor(
  roles: { usesProduct: boolean; isAffiliate: boolean },
  features: { contactsLabel: string; metaEnabled: boolean; crmEnabled: boolean },
  user: Grantee,
): NavItem[] {
  const can = (permission: Permission) => sessionCan(user, permission);
  const items: NavItem[] = [];
  if (roles.usesProduct) {
    for (const { permission, ...item } of NAV_PRODUTO) {
      if (!permission || can(permission)) items.push(item.href === "/contatos" ? { ...item, label: features.contactsLabel } : item);
    }
  }
  if (roles.usesProduct && features.crmEnabled && can("crm:ver")) items.push(NAV_CRM);
  if (roles.usesProduct && features.metaEnabled && can("disparos:gerenciar")) items.push({ href: "/disparos", label: "Disparos", icon: "Send" });
  if (roles.isAffiliate) items.push(NAV_AFILIADO);
  if (roles.usesProduct && can("campanhas:gerenciar")) items.push(NAV_CAMPANHAS);
  if (can("relatorios:ver") || roles.isAffiliate) items.push(NAV_RELATORIOS);
  if (roles.usesProduct && can("integracoes:gerenciar")) items.push({ href: "/integracoes", label: "Integrações", icon: "Plug" });
  items.push(NAV_CONFIG);
  return items;
}

/** Área logada: fora do índice. Robots.txt já bloqueia, mas a meta tag cobre o
 *  caso de a URL ser descoberta por link externo. */
export const metadata: Metadata = {
  // Aba do navegador no painel: "fechai | Página" (o site público segue o modelo da raiz).
  title: { template: "fechai | %s", default: "fechai" },
  robots: { index: false, follow: false },
};

async function signOutAction() {
  "use server";
  const user = (await auth())?.user;
  if (user?.role === "SUPERADMIN") await endSupportAccess({ id: user.id, email: user.email ?? null }, { signingOut: true });
  await signOut({ redirectTo: "/login" });
}

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await requireOwner();
  const tenantId = session.user.tenantId;
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { status: true, name: true, planKey: true, onboardingCompleted: true, metaWhatsappEnabled: true, crmEnabled: true, businessSegment: true, profile: { select: { niche: true } } },
  });

  if (tenant?.status === "suspended") return <SuspendedAccount signOutAction={signOutAction} />;

  const support = session.user.actorUserId ? await supportPanel(session.user.actorUserId) : null;
  const me = await prisma.user.findUnique({ where: { id: session.user.id, tenantId }, select: { avatarUrl: true, mustChangePassword: true } });
  // Usuário criado com senha temporária troca antes de usar o painel.
  if (me?.mustChangePassword && !support) redirect("/trocar-senha");

  const roles = await getAccountRoles(session.user.id);
  const affiliateOnly = isAffiliateOnly(roles);

  // Conta nova: passa pelo onboarding guiado antes de entrar no painel. Fica
  // depois da checagem de suspensão para a conta suspensa ver o aviso, não o
  // wizard.
  //
  // Quem é SÓ afiliado escapa dessa porteira: não tem WhatsApp para conectar
  // nem agente para configurar, e prendê-lo no wizard seria um beco sem saída.
  // Quem usa o produto continua passando por ele — inclusive quem é as duas
  // coisas, porque aí o agente é metade do motivo de a conta existir.
  //
  // O wizard é de quem configura a conta (SEG-05): uma pessoa convidada para a
  // equipe antes do fim do onboarding entra direto no painel.
  const teamRole = sessionTeamRole(session.user.teamRole);
  if (tenant && !tenant.onboardingCompleted && !affiliateOnly && sessionCan(session.user, "conta:gerenciar")) {
    // O onboarding conversacional só descobre o cliente e não precisa de agente.
    // O passo a passo (ONBOARDING_CHAT=0) edita o agente da conta; sem agente ele
    // devolve para /inicio, e mandar para lá faria as duas telas se chamarem sem parar.
    if (chatOnboardingEnabled() || (await prisma.agent.count({ where: { tenantId, archived: false } }))) redirect("/onboarding");
  }

  // Primeiro agente pendente: leva a /primeiro-agente uma vez por sessão de navegação (regra em modules/first-agent).
  const toFirstAgent = await firstAgentRedirectTarget(tenantId, { onboardingCompleted: tenant?.onboardingCompleted ?? false, teamRole, affiliateOnly });
  if (toFirstAgent) redirect(toFirstAgent);

  // Uso do mês para o indicador da navegação (mensagens X/Y, link para
  // /configuracoes). Sem sentido para quem só afilia: a cota é de respostas da
  // IA, que essa conta não gasta.
  const [usage, survey] = await Promise.all([
    affiliateOnly ? null : getUsageSummary(tenantId),
    !affiliateOnly && sessionCan(session.user, "perfil:responder")
      ? requirePagePermission("perfil:responder").then(({ member }) => profilePrompt(member)) : null,
  ]);

  const niche = tenant?.profile?.niche ?? tenant?.businessSegment;
  const navItems = navFor(roles, {
    contactsLabel: contactsLabel(niche),
    metaEnabled: tenant?.metaWhatsappEnabled ?? false,
    crmEnabled: tenant?.status === "active" && tenant.crmEnabled,
  }, session.user);

  return (
    <VocabularyProvider niche={niche}>
      <PanelShell
        variant="tenant"
        navItems={navItems}
        // A marca leva para a primeira tela que a conta de fato tem: /inicio é
        // do produto e não existe para quem só afilia.
        brandHref={affiliateOnly ? "/afiliado" : "/inicio"}
        brandSubtitle={tenant?.name ?? "seu painel"}
        // Plano é assinatura do produto; para quem só afilia o rodapé identifica
        // o papel, que é a informação que faz sentido ali.
        footerLabel={affiliateOnly ? "programa de afiliados" : `plano · ${tenant?.planKey ?? "FREE"}`}
        userLabel={session.user.email ?? ""}
        userId={session.user.actorUserId ?? session.user.id}
        avatarUrl={me?.avatarUrl ?? null}
        userRole={support ? "SUPERADMIN" : session.user.role}
        signOutAction={signOutAction}
        usage={usage}
        banner={support && <SupportBanner tenantName={support.tenantName} conversations={support.conversations} />}
      >
        {!support && <UsageBeacon />}
        {survey && <ProfileQuestions prompt={survey.prompt} />}
        {children}
      </PanelShell>
    </VocabularyProvider>
  );
}
