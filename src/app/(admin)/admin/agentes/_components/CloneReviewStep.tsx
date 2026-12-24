import { ArrowRight, Check, Copy, History, Lock, ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import type { CloneBlueprint } from "@/modules/agent-intelligence/clone-policy";
import type { AdminDestinationTenant } from "@/modules/agent-intelligence/types";
import { CloneAlerts } from "./CloneContentStep";
import type { CloneStudioState } from "./useCloneStudio";

const card = "rounded-surface border border-ink/10 bg-white p-4 sm:p-6 panel:border-white/10 panel:bg-white/5";
const heading = "font-display text-base font-semibold text-ink panel:text-white";
const muted = "text-sm text-neutral panel:text-white/65";

/** Nomes suficientes para reconhecer. A lista inteira está no passo anterior. */
const NAMES_SHOWN = 6;

function Included({ studio, blueprint }: { studio: CloneStudioState; blueprint: CloneBlueprint }) {
  const { selection } = studio;
  const documents = blueprint.documents.filter((doc) => selection.documentIds.includes(doc.id));
  return (
    <section className={card}>
      <h2 className={heading}>Vai na cópia</h2>
      <dl className="mt-4 divide-y divide-ink/10 panel:divide-white/10">
        {blueprint.categories.map((category) => {
          const labels = category.id === "knowledge"
            ? documents.map((doc) => doc.title)
            : category.items.filter((item) => item.available && selection.items.includes(item.id)).map((item) => item.label);
          return labels.length > 0 && (
            <div key={category.id} className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-4">
              <dt className="text-sm font-medium text-ink panel:text-white">{category.label}</dt>
              <dd className={muted}>{labels.slice(0, NAMES_SHOWN).join(", ")}{labels.length > NAMES_SHOWN && ` e mais ${labels.length - NAMES_SHOWN}`}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

function StaysHome({ blueprint }: { blueprint: CloneBlueprint }) {
  return (
    <section className={card}>
      <h2 className={`${heading} flex items-center gap-2`}><Lock size={16} aria-hidden className="text-amber-700 panel:text-warn" />Nunca sai da empresa de origem</h2>
      <ul className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {blueprint.blockedItems.map((item) => (
          <li key={item.key} className="text-sm">
            <p className="flex justify-between gap-3 font-medium text-ink panel:text-white">{item.label}<span className="font-normal tabular-nums text-neutral panel:text-white/60">{item.count.toLocaleString("pt-BR")}</span></p>
            <p className="mt-1 text-neutral panel:text-white/60">{item.reason}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CloneReviewStep({ studio, blueprint, destination }: { studio: CloneStudioState; blueprint: CloneBlueprint; destination: AdminDestinationTenant }) {
  const { sourceAgent } = blueprint;
  return (
    <div className="space-y-4">
      <section className={card}>
        <div className="flex flex-col items-start gap-x-6 gap-y-2 sm:flex-row sm:items-center">
          <p><span className="block font-medium text-ink panel:text-white">{sourceAgent.name}</span><span className={muted}>{sourceAgent.tenantName}</span></p>
          <ArrowRight size={18} role="img" aria-label="será copiado para" className="shrink-0 rotate-90 text-neutral sm:rotate-0 panel:text-white/50" />
          <p><span className="block font-medium text-ink panel:text-white">{studio.name.trim() || sourceAgent.name}</span><span className={muted}>{destination.label}</span></p>
        </div>
        <p className={`mt-4 flex items-start gap-2 ${muted}`}><ShieldCheck size={16} aria-hidden className="mt-0.5 shrink-0 text-emerald-700 panel:text-success" />A cópia nasce desligada. Ela só atende depois que alguém revisar e ligar.</p>
      </section>
      <CloneAlerts alerts={studio.alerts} />
      <Included studio={studio} blueprint={blueprint} />
      <StaysHome blueprint={blueprint} />
      {studio.result?.error && <Alert tone="danger">{studio.result.error}</Alert>}
    </div>
  );
}

export function CloneDone({ studio, destinationName, onHistory }: { studio: CloneStudioState; destinationName: string; onHistory: () => void }) {
  const { result } = studio;
  if (!result?.ok) return null;
  return (
    <section role="status" className={`${card} space-y-6`}>
      <div className="flex items-start gap-4">
        <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-success/15 text-emerald-700 panel:text-success"><Check size={20} strokeWidth={3} /></span>
        <div>
          <h2 className="font-display text-xl font-semibold text-ink panel:text-white">{result.name} já está em {destinationName}</h2>
          <p className={`mt-2 ${muted}`}>A cópia está desligada. Abra o agente, confira os textos e ligue quando estiver pronto.</p>
        </div>
      </div>
      {Boolean(result.warnings?.length) && <Alert tone="warn" title="Confira na cópia"><ul className="space-y-1">{result.warnings?.map((text) => <li key={text}>{text}</li>)}</ul></Alert>}
      {Boolean(result.sanitizedFields?.length) && (
        <div>
          <h3 className="text-sm font-medium text-ink panel:text-white">O que foi retirado ou trocado</h3>
          <ul className={`mt-2 list-disc space-y-1 pl-5 ${muted}`}>{result.sanitizedFields?.map((text) => <li key={text}>{text}</li>)}</ul>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <ButtonLink href={`/admin/agentes/${result.agentId}/inteligencia`} variant="cta" className="text-ink">Abrir a cópia</ButtonLink>
        <Button type="button" variant="action" onClick={studio.restart}><Copy size={16} aria-hidden />Fazer outra cópia</Button>
        <Button type="button" variant="action" onClick={onHistory}><History size={16} aria-hidden />Ver cópias feitas</Button>
      </div>
    </section>
  );
}
