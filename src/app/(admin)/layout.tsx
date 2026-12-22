import type { Metadata } from "next";
import { requireSuperadmin } from "@/lib/session";
import { signOut } from "@/auth";
import { getSupportAccess } from "@/lib/impersonation";
import { endSupportAccess } from "@/modules/admin/support-access";
import { PanelShell } from "@/components/shell/PanelShell";
import type { NavItem } from "@/components/shell/ShellNav";

const NAV: NavItem[] = [
  { href: "/admin/clientes", label: "Clientes", icon: "Building2" },
  { href: "/admin/comparar", label: "Comparar", icon: "GitCompareArrows" },
  { href: "/admin/usuarios", label: "Usuários", icon: "Users" },
  { href: "/admin/empresas", label: "Empresas", icon: "Handshake" },
  { href: "/admin/funcoes", label: "Funções", icon: "Tags" },
  { href: "/admin/relatorios", label: "Relatórios", icon: "BarChart3" },
  { href: "/admin/perguntas", label: "Perguntas", icon: "CircleHelp" },
  { href: "/admin/agentes", label: "Agentes", icon: "Bot" },
  { href: "/admin/logs", label: "Logs", icon: "ScrollText" },
  { href: "/admin/ia", label: "IA", icon: "Cpu" },
  { href: "/configuracoes/seguranca", label: "Verificação em duas etapas", icon: "Settings" },
];
const SUPPORT_NAV: NavItem[] = [{ href: "/admin/suporte", label: "Acesso de suporte", icon: "CircleHelp" }];

/** Painel restrito: nunca indexar. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

async function signOutAction() {
  "use server";
  const { user } = await requireSuperadmin({ allowSupport: true });
  await endSupportAccess({ id: user.id, email: user.email ?? null }, { signingOut: true });
  await signOut({ redirectTo: "/login" });
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSuperadmin({ allowSupport: true });
  const support = await getSupportAccess(session.user.id);

  return (
    <PanelShell
      navItems={support ? SUPPORT_NAV : NAV}
      brandHref={support ? "/admin/suporte" : "/admin/clientes"}
      brandSubtitle="painel do admin"
      footerLabel="acesso restrito"
      userLabel={`${session.user.email} · superadmin`}
      userId={session.user.id}
      userRole={session.user.role}
      signOutAction={signOutAction}
      accent="signal"
    >
      {process.env.DATABASE_ENVIRONMENT === "test" && (
        <div role="status" className="mb-5 rounded-control border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn">
          Ambiente de testes — todas as alterações desta janela usam o banco isolado do laboratório.
        </div>
      )}
      {children}
    </PanelShell>
  );
}
