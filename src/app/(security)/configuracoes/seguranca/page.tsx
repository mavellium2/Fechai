import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { hasPermission } from "@/lib/permissions";
import { readSecurityProfile, securityActor } from "./access";
import { ActiveTotp } from "./ActiveTotp";
import { TotpSetup } from "./TotpSetup";

export const metadata: Metadata = {
  title: "Segurança",
  robots: { index: false, follow: false },
};

export default async function SecurityPage() {
  const actor = await securityActor("page");
  const profile = await readSecurityProfile(actor);
  const superadmin = profile.role === "SUPERADMIN";
  // Já dentro da plataforma, o superadmin cuida disso nas Configurações do painel.
  if (superadmin && !actor.enrollment) redirect("/admin/configuracoes/seguranca");
  const manageOrganization = !actor.enrollment && hasPermission(profile, "conta:gerenciar");
  const back = actor.enrollment
    ? { href: "/login", label: "Voltar ao login" }
    : { href: "/configuracoes?secao=seguranca", label: "Voltar às configurações" };

  return (
    <main className="min-h-screen bg-paper px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-2xl space-y-6">
        <Link href={back.href} prefetch={false} className="inline-flex items-center gap-2 rounded-control text-sm font-medium text-iris underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-iris">
          <ArrowLeft size={16} aria-hidden />
          {back.label}
        </Link>
        <header>
          <h1 className="font-display text-2xl font-bold text-ink">Verificação em duas etapas</h1>
          <p className="mt-2 text-base text-neutral">Uma proteção extra para o seu acesso, além da senha ou do Google.</p>
        </header>
        {profile.totpSecretCiphertext ? (
          <ActiveTotp
            superadmin={superadmin}
            manageOrganization={manageOrganization}
            organizationRequired={profile.tenant.requireTotp}
            recoveryCodesLeft={profile.totpRecoveryHashes.length}
          />
        ) : (
          <TotpSetup enrollment={actor.enrollment} />
        )}
      </div>
    </main>
  );
}
