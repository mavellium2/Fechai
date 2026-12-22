"use client";

import { useMemo, useState, useTransition } from "react";
import { ArrowRight, Check, Copy, Minus } from "lucide-react";
import { adminReplicateAgent, type AdminAgentCopyResult } from "@/app/(admin)/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu, type SelectMenuOption } from "@/components/ui/select-menu";

type Source = { id: string; tenantId: string; name: string; tenantName: string; primary: boolean; enabled: boolean };
type Destination = { id: string; label: string; status: string; used: number; limit: number };

const COPIED = ["Personalidade e regras", "Cérebro", "Comportamentos", "Configurações das habilidades"];
const NOT_COPIED = ["Conversas", "Contatos", "Agenda"];

/** Copia um agente de uma empresa para outra: de onde sai, para onde vai e o que segue junto. */
export function AdminAgentReplicator({ sources, destinations }: { sources: Source[]; destinations: Destination[] }) {
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "");
  const [destinationId, setDestinationId] = useState(() => initialDestination(sources[0], destinations));
  const [name, setName] = useState("");
  const [result, setResult] = useState<AdminAgentCopyResult | null>(null);
  const [pending, startTransition] = useTransition();

  const source = sources.find((item) => item.id === sourceId);
  const destination = destinations.find((item) => item.id === destinationId);
  const full = Boolean(destination && destination.used >= destination.limit);

  const sourceOptions = useMemo(
    () => sources.map((item) => ({ value: item.id, label: item.name, hint: item.tenantName })),
    [sources],
  );
  const destinationOptions = useMemo(
    () => destinations.map((item) => ({
      value: item.id,
      label: item.label,
      hint: item.used >= item.limit ? "Sem vaga no plano" : undefined,
      disabled: item.used >= item.limit,
    })),
    [destinations],
  );

  function replicate() {
    setResult(null);
    startTransition(async () => {
      const next = await adminReplicateAgent({
        sourceAgentId: sourceId,
        destinationTenantId: destinationId,
        name: name.trim() || undefined,
      });
      setResult(next);
      if (next.ok) setName("");
    });
  }

  return (
    <div className="@container max-w-7xl space-y-4">
      <div className="grid items-stretch gap-3 @3xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] @3xl:gap-4">
        <Side
          id="replica-origem"
          step="De"
          label="Agente de origem"
          value={sourceId}
          options={sourceOptions}
          onChange={(value) => { setSourceId(value); setResult(null); }}
        >
          {source && (
            <>
              <p className="wrap-anywhere text-sm text-white/70">Da empresa <strong className="font-medium text-white">{source.tenantName}</strong></p>
              <p className="text-sm text-white/70">{source.primary ? "Agente principal" : "Agente secundário"} · {source.enabled ? "ligado" : "desligado"}</p>
            </>
          )}
        </Side>

        <span aria-hidden className="flex h-10 w-10 items-center justify-center self-center justify-self-center rounded-full border border-white/10 bg-white/5 text-white/70">
          <ArrowRight size={16} className="rotate-90 @3xl:rotate-0" />
        </span>

        <Side
          id="replica-destino"
          step="Para"
          label="Empresa de destino"
          value={destinationId}
          options={destinationOptions}
          onChange={(value) => { setDestinationId(value); setResult(null); }}
        >
          {destination && <Capacity destination={destination} full={full} />}
        </Side>
      </div>

      <section aria-label="Detalhes da cópia" className="rounded-surface border border-white/10 bg-white/5">
        <div className="grid gap-6 p-4 @2xl:grid-cols-2 @2xl:p-6">
          <CopyList title="Vai na cópia" items={COPIED} included />
          <CopyList title="Não vai" items={NOT_COPIED} />
        </div>

        <div className="border-t border-white/10 p-4 @2xl:p-6">
          {result?.error && <Alert tone="danger" className="mb-4">{result.error}</Alert>}
          {result?.info && <Alert tone="success" className="mb-4">{result.info}</Alert>}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <Field label="Nome da cópia" htmlFor="replica-agent-name" hint="Em branco, fica com o nome do agente de origem." optional className="min-w-[min(100%,18rem)] max-w-md flex-1">
              <Input
                {...fieldProps("replica-agent-name", { hint: true })}
                value={name}
                maxLength={60}
                placeholder={source?.name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Button
              type="button"
              onClick={replicate}
              loading={pending}
              loadingLabel="Copiando agente"
              disabled={!source || !destination || full}
              className="w-full @2xl:w-auto"
            >
              <Copy size={16} aria-hidden />
              Copiar agente
            </Button>
          </div>
          <p className="mt-4 max-w-prose text-sm leading-relaxed text-white/70">
            {full
              ? "Esta empresa já usa todos os agentes do plano. Escolha outra para continuar."
              : "A cópia nasce desligada e não vira o agente principal. Ligue na conta do cliente depois de revisar."}
          </p>
        </div>
      </section>
    </div>
  );
}

/** Outra empresa com vaga, se houver: abrir numa opção que não pode ser escolhida só atrasa. */
function initialDestination(source: Source | undefined, destinations: Destination[]) {
  const others = destinations.filter((item) => item.id !== source?.tenantId);
  return (others.find((item) => item.used < item.limit) ?? others[0] ?? destinations[0])?.id ?? "";
}

function Side({ id, step, label, value, options, onChange, children }: {
  id: string;
  step: string;
  label: string;
  value: string;
  options: SelectMenuOption[];
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-surface border border-white/10 bg-white/5 p-4 @2xl:p-6">
      <p className="text-sm text-white/60">{step}</p>
      <h2 id={id} className="font-display text-base font-semibold text-white">{label}</h2>
      <div className="mt-3">
        <SelectMenu label={label} labelledBy={id} value={value} options={options} onChange={onChange} searchable={options.length > 8} />
      </div>
      <div className="mt-4 space-y-2">{children}</div>
    </section>
  );
}

function Capacity({ destination, full }: { destination: Destination; full: boolean }) {
  const { used, limit, status } = destination;
  const left = Math.max(limit - used, 0);
  return (
    <>
      <p className="text-sm text-white/70">
        <strong className="font-medium text-white">{used} de {limit}</strong> {limit === 1 ? "agente" : "agentes"} do plano em uso
        {full ? ", sem vaga" : left === 1 ? ", cabe mais 1" : `, cabem mais ${left}`}
      </p>
      {/* A frase acima já diz a ocupação; a barra só ajuda a comparar. */}
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-ink/10 panel:bg-white/10">
        <div className={`h-full rounded-full ${full ? "bg-warn" : "bg-success"}`} style={{ width: `${Math.min(100, Math.round((used / Math.max(limit, 1)) * 100))}%` }} />
      </div>
      {status !== "active" && <p className="text-sm text-white/70">Esta conta está inativa.</p>}
    </>
  );
}

function CopyList({ title, items, included = false }: { title: string; items: string[]; included?: boolean }) {
  const Icon = included ? Check : Minus;
  return (
    <div>
      <h3 className="text-sm font-semibold text-white">{title}</h3>
      <ul className="mt-3 space-y-2 text-sm text-white/70">
        {items.map((item) => (
          <li key={item} className="flex items-center gap-2">
            <Icon size={16} aria-hidden className={included ? "shrink-0 text-success" : "shrink-0 text-white/60"} />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
