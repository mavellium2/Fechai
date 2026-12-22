"use client";

import { useActionState, useState } from "react";
import Image from "next/image";
import { Download, KeyRound, Shield, ShieldCheck } from "lucide-react";
import { Alert, FormFeedback } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { activateTotp, beginTotpSetup } from "./actions";
import { SectionHeading, SecurityCard, Step } from "./security-ui";

type Setup = { ticket: string; qr: string; secret: string };

export function TotpSetup({ enrollment }: { enrollment: boolean }) {
  const [setup, generate, generating] = useActionState(async () => beginTotpSetup(), null);
  if (setup?.ok) return <ConfirmTotp key={setup.ticket} setup={setup} regenerate={generate} generating={generating} />;

  return (
    <SecurityCard className="space-y-6">
      {enrollment && <Alert title="Sua equipe exige esta verificação">Configure o autenticador para continuar a entrar na sua conta.</Alert>}
      <SectionHeading icon={<Shield size={24} />} title="Sua conta usa só a senha ou o Google" badge={<Badge>Desativada</Badge>}>
        Com a verificação ativa, quem descobrir sua senha ainda precisa de um código do seu celular para entrar.
      </SectionHeading>
      <ol className="grid gap-4 border-t border-ink/10 pt-6 panel:border-white/10 @3xl:grid-cols-3 @3xl:gap-6">
        <Step number={1} title="Tenha um aplicativo autenticador">Google Authenticator, Microsoft Authenticator, Authy ou outro de sua preferência.</Step>
        <Step number={2} title="Escaneie o código QR">O aplicativo passa a gerar um código novo a cada 30 segundos.</Step>
        <Step number={3} title="Guarde os códigos de recuperação">Eles permitem entrar se você perder o celular.</Step>
      </ol>
      <form action={generate} className="space-y-4">
        <FormFeedback error={setup?.error} />
        <Button type="submit" variant="cta" loading={generating} className="w-full text-ink sm:w-auto">Ativar verificação</Button>
      </form>
    </SecurityCard>
  );
}

function ConfirmTotp({ setup, regenerate, generating }: { setup: Setup; regenerate: () => void; generating: boolean }) {
  const [result, confirm, confirming] = useActionState(activateTotp, null);
  if (result?.ok) return <RecoveryCodes codes={result.recoveryCodes} />;
  const error = result?.error;

  return (
    <SecurityCard className="space-y-6">
      <ol className="space-y-8">
        <Step number={1} title="Escaneie o código QR">
          <p>Abra o aplicativo autenticador, escolha adicionar uma conta e aponte a câmera.</p>
          <Image src={setup.qr} alt="Código QR para adicionar a conta ao autenticador" width={192} height={192} unoptimized className="mt-4 rounded-control border border-ink/10 bg-white" />
          <details className="mt-4">
            <summary className="w-fit cursor-pointer rounded-control font-medium text-iris underline-offset-4 panel:text-white hover:underline focus-visible:outline-2 focus-visible:outline-iris">
              Não consegue escanear?
            </summary>
            <p className="mt-2">Digite esta chave no aplicativo e escolha o tipo baseado em tempo.</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="select-all break-all rounded-control bg-paper px-3 py-2 font-mono text-xs text-ink panel:bg-white/10 panel:text-white">{setup.secret}</code>
              <CopyButton value={setup.secret} label="Copiar chave" />
            </div>
          </details>
        </Step>
        <Step number={2} title="Digite o código que apareceu">
          <form action={confirm} className="mt-2 space-y-4">
            <input type="hidden" name="ticket" value={setup.ticket} />
            <Field label="Código de seis dígitos" htmlFor="activation-code" error={error}>
              <Input
                {...fieldProps("activation-code", { error })}
                name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required
                className="h-12 max-w-48 font-mono text-xl tracking-widest"
              />
            </Field>
            <Button type="submit" variant="cta" loading={confirming} disabled={generating} className="w-full text-ink sm:w-auto">Confirmar e ativar</Button>
          </form>
        </Step>
      </ol>
      <form action={regenerate} className="flex flex-wrap items-center gap-2 border-t border-ink/10 pt-4 panel:border-white/10 text-sm text-neutral panel:text-white/70">
        <span>O código QR vale por cinco minutos.</span>
        <Button type="submit" variant="ghost" size="sm" loading={generating} disabled={confirming}>Gerar outro</Button>
      </form>
    </SecurityCard>
  );
}

function downloadCodes(codes: string[]) {
  const text = `Códigos de recuperação do Fechai\nCada código funciona uma vez.\n\n${codes.join("\n")}\n`;
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "fechai-codigos-de-recuperacao.txt";
  link.click();
  URL.revokeObjectURL(url);
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copyError, setCopyError] = useState<string | null>(null);
  return (
    <SecurityCard className="space-y-6">
      <div role="status">
        <SectionHeading icon={<ShieldCheck size={24} />} tone="success" title="Verificação ativada" badge={<Badge tone="success" className="text-ink panel:text-success">Ativa</Badge>}>
          Falta guardar seus códigos de recuperação.
        </SectionHeading>
      </div>
      <div className="space-y-4 border-t border-ink/10 pt-6 panel:border-white/10">
        <div className="flex items-start gap-2 rounded-control border border-warn/40 bg-warn/10 p-4 text-sm leading-relaxed text-ink panel:text-white/90">
          <KeyRound size={16} aria-hidden className="mt-1 shrink-0" />
          <p><strong className="font-semibold">Estes códigos só aparecem agora.</strong> Cada um funciona uma vez e substitui o aplicativo se você perder o celular. Guarde-os em um lugar seguro.</p>
        </div>
        <ul aria-label="Códigos de recuperação" className="grid grid-cols-1 gap-2 rounded-control bg-paper p-4 font-mono text-xs text-ink panel:bg-white/5 panel:text-white/90 sm:grid-cols-2">
          {codes.map((code) => <li key={code} className="select-all break-all">{code}</li>)}
        </ul>
        <div className="flex flex-wrap gap-2">
          <CopyButton value={codes.join("\n")} label="Copiar códigos" onCopyError={setCopyError} />
          <Button type="button" variant="outline" size="sm" onClick={() => downloadCodes(codes)}><Download size={14} aria-hidden />Baixar códigos</Button>
        </div>
        <FormFeedback error={copyError} />
      </div>
      <div className="space-y-4 border-t border-ink/10 pt-6 panel:border-white/10">
        <p className="text-sm text-neutral panel:text-white/70">Por segurança, suas sessões foram encerradas. Entre de novo com o próximo código do aplicativo.</p>
        <ButtonLink href="/login" prefetch={false} variant="cta" className="w-full text-ink sm:w-auto">Já guardei, entrar de novo</ButtonLink>
      </div>
    </SecurityCard>
  );
}
