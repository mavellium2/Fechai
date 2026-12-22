import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { EmailConfirmationNotice } from "@/components/auth/EmailConfirmationNotice";
import { PageHeader } from "@/components/ui/page-header";
import { pendingEmailOwner } from "@/modules/auth/email-verification";

/**
 * Moldura comum das sub-rotas de /integracoes: link de volta ao catálogo,
 * cabeçalho próprio e o aviso de e-mail pendente. Cada tela cuida só do seu
 * conteúdo e dos seus dados.
 */
export async function IntegrationShell({
  tenantId,
  impersonating,
  title,
  hint,
  children,
}: {
  tenantId: string;
  impersonating?: boolean;
  title: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  const unconfirmed = impersonating ? null : await pendingEmailOwner(tenantId);
  return (
    <div className="w-full space-y-8">
      <div className="space-y-4">
        <Link
          href="/integracoes"
          className="inline-flex items-center gap-1.5 rounded-control font-mono text-micro uppercase tracking-[0.15em] text-white/60 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
        >
          <ArrowLeft size={14} aria-hidden />
          Integrações
        </Link>
        <PageHeader eyebrow="integracoes" title={title} hint={hint} />
      </div>
      {unconfirmed && <EmailConfirmationNotice email={unconfirmed.email} />}
      {children}
    </div>
  );
}
