import type { Metadata } from "next";
import { ActiveTotp } from "@/app/(security)/configuracoes/seguranca/ActiveTotp";
import { TotpSetup } from "@/app/(security)/configuracoes/seguranca/TotpSetup";
import { readSecurityProfile, securityActor } from "@/app/(security)/configuracoes/seguranca/access";
import { requireSuperadmin } from "@/lib/session";
import { SettingsSectionHeader } from "../SettingsSectionHeader";

export const metadata: Metadata = { title: "Verificação em duas etapas" };

/**
 * Mesmos componentes e ações de `/configuracoes/seguranca`, que continua fora do
 * painel porque também atende a ativação exigida durante o login.
 */
export default async function AdminSecurityPage() {
  await requireSuperadmin();
  const profile = await readSecurityProfile(await securityActor("page"));

  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader
        title="Verificação em duas etapas"
        description="Uma proteção extra para o seu acesso, além da senha ou do Google."
      />
      {profile.totpSecretCiphertext ? (
        <ActiveTotp
          superadmin
          manageOrganization={false}
          organizationRequired={profile.tenant.requireTotp}
          recoveryCodesLeft={profile.totpRecoveryHashes.length}
        />
      ) : (
        <TotpSetup enrollment={false} />
      )}
    </div>
  );
}
