"use client";

import { useState, useTransition } from "react";
import type { TenantAccount } from "@/modules/admin/service";
import { FormFeedback } from "@/components/ui/alert";
import { Switch } from "@/components/ui/switch";
import { CrmAccess } from "../CrmAccess";
import { FunnelMigration } from "./FunnelMigration";
import { UserPasswords } from "../UserPasswords";
import { WHATSAPP_DOT, WHATSAPP_PT } from "../whatsapp-status";
import { setTenantEvolutionWhatsappEnabled, setTenantMetaWhatsappEnabled } from "@/app/(admin)/tenant-access-actions";

/** O que a conta pode usar (CRM, conexões de WhatsApp) e a senha de quem entra nela. */
export function AccountAccess({ account: t, whatsappStatus }: { account: TenantAccount; whatsappStatus: string }) {
  const [pending, start] = useTransition();
  const [metaAccessError, setMetaAccessError] = useState<string | null>(null);
  const [metaAccessInfo, setMetaAccessInfo] = useState<string | null>(null);
  const [evolutionAccessError, setEvolutionAccessError] = useState<string | null>(null);
  const [evolutionAccessInfo, setEvolutionAccessInfo] = useState<string | null>(null);

  function toggleMetaAccess(enabled: boolean) {
    setMetaAccessError(null);
    setMetaAccessInfo(null);
    start(async () => {
      const result = await setTenantMetaWhatsappEnabled(t.id, enabled);
      if (!result.ok) setMetaAccessError(result.error ?? "Não foi possível alterar o acesso.");
      else setMetaAccessInfo(result.info ?? null);
    });
  }

  function toggleEvolutionAccess(enabled: boolean) {
    setEvolutionAccessError(null);
    setEvolutionAccessInfo(null);
    start(async () => {
      const result = await setTenantEvolutionWhatsappEnabled(t.id, enabled);
      if (!result.ok) setEvolutionAccessError(result.error ?? "Não foi possível alterar o acesso.");
      else setEvolutionAccessInfo(result.info ?? null);
    });
  }

  return (
    <div className="space-y-6 [&>section:first-child]:border-t-0 [&>section:first-child]:pt-0">
      <CrmAccess tenantId={t.id} tenantName={t.name} enabled={t.crmEnabled} active={t.status === "active"} />
      {(t.crmEnabled || t.funnelsMigratedAt) && (
        <FunnelMigration tenantId={t.id} tenantName={t.name} boardEnabled={Boolean(t.funnelBoardEnabledAt)}
          migratedAt={t.funnelsMigratedAt ? new Date(t.funnelsMigratedAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : null} />
      )}

      <section className="border-t border-white/10 pt-5">
        <p className="text-sm font-medium text-white/85">WhatsApp</p>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-white/50">
          <span
            aria-hidden
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${WHATSAPP_DOT[whatsappStatus] ?? "bg-white/25"}`}
          />
          {WHATSAPP_PT[whatsappStatus] ?? whatsappStatus}
        </p>
        <div className="mt-4 flex items-start justify-between gap-4 rounded-control border border-white/10 bg-white/[0.03] p-3">
          <div>
            <p className="text-sm font-medium text-white/85">API oficial da Meta</p>
            <p id={`${t.id}-meta-whatsapp-help`} className="mt-1 text-sm text-white/50">
              Quando ligada, o cliente pode conectar a API oficial em Integrações e mantê-la
              junto com o número por QR code. Ao desligar, só a conexão Meta é interrompida.
            </p>
          </div>
          <Switch
            checked={t.metaWhatsappEnabled}
            onCheckedChange={toggleMetaAccess}
            loading={pending}
            label={`${t.metaWhatsappEnabled ? "Desabilitar" : "Habilitar"} API oficial da Meta para ${t.name}`}
            describedBy={`${t.id}-meta-whatsapp-help`}
          />
        </div>
        <FormFeedback error={metaAccessError} info={metaAccessInfo} />
        <div className="mt-3 flex items-start justify-between gap-4 rounded-control border border-white/10 bg-white/[0.03] p-3">
          <div>
            <p className="text-sm font-medium text-white/85">WhatsApp por QR code (Evolution)</p>
            <p id={`${t.id}-evolution-whatsapp-help`} className="mt-1 text-sm text-white/50">
              Ao desligar, o cliente para de receber e enviar pelo número do QR e não consegue
              gerar novo QR. A sessão é mantida: ao ligar de novo, volta sem ler o QR outra vez.
              A conexão Meta não é afetada.
            </p>
          </div>
          <Switch
            checked={t.evolutionWhatsappEnabled}
            onCheckedChange={toggleEvolutionAccess}
            loading={pending}
            label={`${t.evolutionWhatsappEnabled ? "Desligar" : "Ligar"} WhatsApp por QR para ${t.name}`}
            describedBy={`${t.id}-evolution-whatsapp-help`}
          />
        </div>
        <FormFeedback error={evolutionAccessError} info={evolutionAccessInfo} />
      </section>

      <UserPasswords users={t.users} />
    </div>
  );
}
