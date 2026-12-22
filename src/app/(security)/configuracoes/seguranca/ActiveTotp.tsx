"use client";

import { useActionState, useState } from "react";
import { ShieldCheck, ShieldOff, TriangleAlert, Users } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { deactivateTotp, setOrganizationTotp } from "./actions";
import { SectionHeading, SecurityCard } from "./security-ui";

type ActiveTotpProps = {
  superadmin: boolean;
  manageOrganization: boolean;
  organizationRequired: boolean;
  recoveryCodesLeft: number;
};

export function ActiveTotp({ superadmin, manageOrganization, organizationRequired, recoveryCodesLeft }: ActiveTotpProps) {
  const [deactivation, deactivate, deactivating] = useActionState(deactivateTotp, null);
  const [policy, setPolicy, saving] = useActionState(setOrganizationTotp, null);
  const [confirming, setConfirming] = useState(false);
  const teamRequired = policy?.ok ? policy.required : organizationRequired;

  if (deactivation?.ok) return <Deactivated />;

  return (
    <>
      <SecurityCard className="space-y-6">
        <SectionHeading icon={<ShieldCheck size={24} />} tone="success" title="Sua conta está protegida" badge={<Badge tone="success" className="text-ink panel:text-success">Ativa</Badge>}>
          Ao entrar, pedimos um código do seu aplicativo autenticador.
        </SectionHeading>
        <RecoveryStatus left={recoveryCodesLeft} />
        <div className="border-t border-ink/10 pt-6 panel:border-white/10">
          {teamRequired ? (
            <p className="text-sm leading-relaxed text-neutral panel:text-white/70">
              {manageOrganization
                ? "Você exige a verificação da equipe. Para desativar a sua, torne-a opcional primeiro."
                : "O Dono da conta exige a verificação de toda a equipe, por isso ela não pode ser desativada aqui."}
            </p>
          ) : confirming ? (
            <DeactivationForm
              superadmin={superadmin}
              error={deactivation?.error}
              action={deactivate}
              pending={deactivating}
              disabled={saving}
              onCancel={() => setConfirming(false)}
            />
          ) : (
            <Button type="button" variant="destructive" disabled={saving} onClick={() => setConfirming(true)}>Desativar verificação</Button>
          )}
        </div>
      </SecurityCard>
      {manageOrganization && (
        <TeamPolicy
          required={teamRequired}
          error={policy?.ok === false ? policy.error : undefined}
          saved={policy?.ok === true}
          action={setPolicy}
          saving={saving}
          disabled={deactivating}
        />
      )}
    </>
  );
}

function RecoveryStatus({ left }: { left: number }) {
  return (
    <div className="rounded-control bg-paper p-4 text-sm leading-relaxed panel:bg-white/5">
      <p className="font-medium text-ink panel:text-white">
        {left === 0 ? "Nenhum código de recuperação disponível" : left === 1 ? "1 código de recuperação disponível" : `${left} códigos de recuperação disponíveis`}
      </p>
      <p className="mt-1 text-neutral panel:text-white/70">
        {left <= 2
          ? "Se perder o celular, você pode ficar sem acesso. Para receber novos códigos, desative a verificação e ative de novo."
          : "Use um deles para entrar se perder o celular. Cada código funciona uma vez."}
      </p>
    </div>
  );
}

function DeactivationForm({ superadmin, error, action, pending, disabled, onCancel }: {
  superadmin: boolean;
  error?: string;
  action: (form: FormData) => void;
  pending: boolean;
  disabled: boolean;
  onCancel: () => void;
}) {
  return (
    <form action={action} aria-labelledby="deactivation-title" aria-describedby="deactivation-warning" className="space-y-6">
      <div className="flex items-start gap-3 rounded-control border border-danger/30 bg-danger/10 p-4">
        <TriangleAlert size={20} aria-hidden className="mt-0.5 shrink-0 text-danger" />
        <div id="deactivation-warning" className="min-w-0 text-sm leading-relaxed text-ink panel:text-white/90">
          <h3 id="deactivation-title" className="font-semibold">Sua conta ficará menos protegida</h3>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>Quem tiver sua senha ou acesso ao seu Google poderá entrar sem outro código.</li>
            <li>
              {superadmin
                ? "Seu acesso administra todos os clientes e permite baixar os dados deles."
                : "Seu acesso pode mostrar conversas e dados dos seus contatos."}
            </li>
            <li>Os códigos de recuperação atuais deixam de funcionar.</li>
            <li>Todas as suas sessões serão encerradas.</li>
          </ul>
        </div>
      </div>
      <Field label="Código para confirmar" htmlFor="deactivation-code" hint="Digite o código do aplicativo ou um código de recuperação." error={error}>
        <Input {...fieldProps("deactivation-code", { hint: true, error })} name="code" autoComplete="one-time-code" maxLength={40} required autoFocus className="font-mono sm:max-w-sm" />
      </Field>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>Manter ativa</Button>
        <Button type="submit" variant="destructiveSolid" loading={pending} disabled={disabled} loadingLabel="Desativando">Desativar mesmo assim</Button>
      </div>
    </form>
  );
}

function Deactivated() {
  return (
    <SecurityCard className="space-y-6">
      <div role="status">
        <SectionHeading icon={<ShieldOff size={24} />} tone="warn" title="Verificação desativada" badge={<Badge>Desativada</Badge>}>
          Suas sessões foram encerradas. Você pode ativar a verificação de novo quando quiser.
        </SectionHeading>
      </div>
      <ButtonLink href="/login" prefetch={false} variant="cta" className="w-full text-ink sm:w-auto">Entrar de novo</ButtonLink>
    </SecurityCard>
  );
}

function TeamPolicy({ required, error, saved, action, saving, disabled }: {
  required: boolean;
  error?: string;
  saved: boolean;
  action: (form: FormData) => void;
  saving: boolean;
  disabled: boolean;
}) {
  return (
    <SecurityCard>
      <form action={action} className="space-y-6">
        <SectionHeading icon={<Users size={24} />} title="Verificação da equipe" badge={<Badge tone={required ? "iris" : "neutral"}>{required ? "Obrigatória" : "Opcional"}</Badge>}>
          {required
            ? "Todas as pessoas da equipe precisam do autenticador para entrar."
            : "Cada pessoa decide se ativa. Se você exigir, quem ainda não configurou terá de fazer isso no próximo acesso."}
        </SectionHeading>
        <FormFeedback error={error} info={saved ? "Regra da equipe atualizada." : undefined} />
        <Button type="submit" name="required" value={String(!required)} variant="outline" loading={saving} disabled={disabled}>
          {required ? "Tornar opcional" : "Exigir de toda a equipe"}
        </Button>
      </form>
    </SecurityCard>
  );
}
