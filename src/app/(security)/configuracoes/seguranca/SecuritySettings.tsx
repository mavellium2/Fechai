"use client";

import { useActionState } from "react";
import Image from "next/image";
import { Alert, FormFeedback } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { activateTotp, beginTotpSetup, deactivateTotp, setOrganizationTotp } from "./actions";

const surface = "space-y-4 rounded-surface border border-ink/10 bg-white p-5 sm:p-6";

export function SecuritySettings({ enabled, required, enrollment, manageOrganization, organizationRequired }: {
  enabled: boolean;
  required: boolean;
  enrollment: boolean;
  manageOrganization: boolean;
  organizationRequired: boolean;
}) {
  return enabled
    ? <ActiveTotp required={required} manageOrganization={manageOrganization} organizationRequired={organizationRequired} />
    : <TotpSetup enrollment={enrollment} />;
}

function CodeField({ id }: { id: string }) {
  return (
    <Field label="Código do aplicativo" htmlFor={id}>
      <Input id={id} name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required />
    </Field>
  );
}

function TotpSetup({ enrollment }: { enrollment: boolean }) {
  const [setup, generate, generating] = useActionState(async () => beginTotpSetup(), null);
  return (
    <section className={surface} data-ph-no-capture>
      {enrollment && <Alert title="Ativação obrigatória">Configure o autenticador para continuar a entrar na sua conta.</Alert>}
      {setup?.ok ? (
        <ConfirmTotp key={setup.ticket} ticket={setup.ticket} qr={setup.qr} secret={setup.secret} regenerate={generate} generating={generating} />
      ) : (
        <form action={generate} className="space-y-4">
          <FormFeedback error={setup?.error} />
          <Button type="submit" variant="cta" loading={generating}>Gerar código QR</Button>
        </form>
      )}
    </section>
  );
}

function ConfirmTotp({ ticket, qr, secret, regenerate, generating }: {
  ticket: string;
  qr: string;
  secret: string;
  regenerate: () => void;
  generating: boolean;
}) {
  const [result, confirm, confirming] = useActionState(activateTotp, null);
  if (result?.ok) {
    return (
      <div className="ph-no-capture ph-no-record space-y-4">
        <Alert tone="success" title="Verificação em duas etapas ativada">
          Para entrar novamente, aguarde o próximo código do autenticador ou use um código de recuperação.
        </Alert>
        <h2 className="text-base font-semibold text-ink">Códigos de recuperação</h2>
        <p className="text-sm text-neutral">Guarde estes códigos agora. Cada um pode ser usado uma vez se você perder acesso ao autenticador. Eles aparecem apenas nesta etapa.</p>
        <ul className="grid grid-cols-1 gap-2 rounded-control bg-paper p-3 font-mono text-xs text-ink min-[350px]:grid-cols-2">
          {result.recoveryCodes.map((code) => <li key={code} className="select-all break-all">{code}</li>)}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <CopyButton value={result.recoveryCodes.join("\n")} label="Copiar códigos" />
          <ButtonLink href="/login" prefetch={false} variant="cta">Entrar com o autenticador</ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="ph-no-capture ph-no-record space-y-3">
        <p className="text-sm text-neutral">Escaneie o código QR ou adicione a chave manualmente ao seu aplicativo autenticador.</p>
        <Image src={qr} alt="Código QR para adicionar a conta ao autenticador" width={192} height={192} unoptimized className="rounded-control border border-ink/10 bg-white" />
        <div className="flex flex-wrap items-center gap-2">
          <code className="select-all break-all text-xs text-ink">{secret}</code>
          <CopyButton value={secret} label="Copiar chave" />
        </div>
      </div>
      <form action={confirm} className="space-y-4">
        <input type="hidden" name="ticket" value={ticket} />
        <CodeField id="activation-code" />
        <FormFeedback error={result?.error} />
        <Button type="submit" variant="cta" loading={confirming} disabled={generating}>Ativar verificação</Button>
      </form>
      <form action={regenerate}>
        <Button type="submit" variant="outline" loading={generating} disabled={confirming}>Gerar outro código QR</Button>
      </form>
    </>
  );
}

function ActiveTotp({ required, manageOrganization, organizationRequired }: {
  required: boolean;
  manageOrganization: boolean;
  organizationRequired: boolean;
}) {
  const [deactivation, deactivate, pending] = useActionState(deactivateTotp, null);
  const [policy, setPolicy, saving] = useActionState(setOrganizationTotp, null);
  const teamRequiresTotp = policy?.ok ? policy.required : organizationRequired;
  const canDeactivate = manageOrganization ? !teamRequiresTotp : !required;

  if (deactivation?.ok) {
    return (
      <section className={surface}>
        <FormFeedback info="Verificação em duas etapas desativada. Entre novamente para acessar a sua conta." />
        <ButtonLink href="/login" prefetch={false} variant="cta">Voltar ao login</ButtonLink>
      </section>
    );
  }

  return (
    <>
      <section className={surface} data-ph-no-capture>
        <Alert tone="success" title="Verificação em duas etapas ativa" />
        {canDeactivate ? (
          <form action={deactivate} className="space-y-4">
            <CodeField id="deactivation-code" />
            <FormFeedback error={deactivation?.error} />
            <Button type="submit" variant="destructive" loading={pending} disabled={saving}>Desativar verificação</Button>
          </form>
        ) : (
          <p className="text-sm text-neutral">A verificação em duas etapas é obrigatória para este acesso.</p>
        )}
      </section>
      {manageOrganization && (
        <form action={setPolicy} className={surface}>
          <h2 className="text-base font-semibold text-ink">Acesso da equipe</h2>
          <p className="text-sm text-neutral">
            {teamRequiresTotp
              ? "A equipe precisa usar o autenticador para entrar."
              : "Se exigir a verificação, as pessoas que ainda não configuraram o autenticador terão de ativá-lo antes de entrar."}
          </p>
          <FormFeedback error={policy?.ok === false ? policy.error : undefined} info={policy?.ok ? "Regra de acesso atualizada." : undefined} />
          <Button type="submit" name="required" value={String(!teamRequiresTotp)} variant="outline" loading={saving} disabled={pending}>
            {teamRequiresTotp ? "Tornar opcional para a equipe" : "Exigir verificação da equipe"}
          </Button>
        </form>
      )}
    </>
  );
}
