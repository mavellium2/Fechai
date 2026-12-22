import type { Metadata } from "next";
import Link from "next/link";
import { hasPermission } from "@/lib/permissions";
import { readSecurityProfile, securityActor } from "./access";
import { SecuritySettings } from "./SecuritySettings";

export const metadata: Metadata = {
  title: "Segurança",
  robots: { index: false, follow: false },
};

export default async function SecurityPage() {
  const actor = await securityActor("page");
  const profile = await readSecurityProfile(actor);
  const superadmin = profile.role === "SUPERADMIN";
  const required = superadmin || profile.tenant.requireTotp;
  const manageOrganization = !actor.enrollment && !superadmin && hasPermission(profile, "conta:gerenciar");
  const back = actor.enrollment ? "/login" : superadmin ? "/admin/clientes" : "/configuracoes";

  return (
    <main className="min-h-screen bg-paper px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-lg space-y-6">
        <Link href={back} prefetch={false} className="inline-block rounded-control text-sm font-medium text-iris underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-iris">
          {actor.enrollment ? "Voltar ao login" : superadmin ? "Voltar à administração" : "Voltar às configurações"}
        </Link>
        <header>
          <h1 className="font-display text-2xl font-bold text-ink">Verificação em duas etapas</h1>
          <p className="mt-2 text-sm text-neutral">Proteja o acesso com um código do aplicativo autenticador.</p>
        </header>
        <SecuritySettings
          enabled={Boolean(profile.totpSecretCiphertext)}
          required={required}
          enrollment={actor.enrollment}
          manageOrganization={manageOrganization}
          organizationRequired={profile.tenant.requireTotp}
        />
      </div>
    </main>
  );
}
