"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Card, CardTitle } from "@/components/ui/card";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { useActionToast } from "@/components/ui/toast/use-save-feedback";
import { dateTimeLabel } from "@/lib/format";
import type { HistoryRecoveryView } from "@/modules/inbound/history-recovery-types";
import { recoverWhatsappHistory } from "./history-recovery-actions";

const active = (run: HistoryRecoveryView | null) => run?.status === "queued" || run?.status === "running";

export function WhatsappHistoryRecovery({ initial }: { initial: HistoryRecoveryView | null }) {
  const router = useRouter();
  const [result, action, pending] = useActionState(recoverWhatsappHistory, null);
  useActionToast(result, pending, { entity: "recuperação do histórico", action: "create", gender: "f" });
  const [polled, setPolled] = useState<HistoryRecoveryView | null>(null);
  const [pollError, setPollError] = useState(false);
  const latest = result?.run ?? initial;
  const run = polled && (!latest || polled.id === latest.id || polled.updatedAt > latest.updatedAt) ? polled : latest;
  const running = active(run);
  const completion = useMemo(() => run?.status === "completed"
    ? { ok: true, info: `Varredura concluída: ${run.stats.imported} mensagens recuperadas. Confira as ressalvas no resultado.` }
    : run?.status === "failed" ? { ok: false, error: run.error ?? "A recuperação foi interrompida. Confira o resultado parcial." } : null,
  [run]);
  useActionToast(completion, false, { entity: "recuperação do histórico", gender: "f" });

  useEffect(() => {
    if (!running) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const poll = async () => {
      try {
        const response = await fetch("/api/whatsapp/historico", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("read failed");
        const data = await response.json() as { run: HistoryRecoveryView | null };
        if (stopped) return;
        setPolled(data.run);
        setPollError(false);
        if (!active(data.run)) { router.refresh(); return; }
      } catch {
        if (stopped) return;
        setPollError(true);
      }
      timer = setTimeout(poll, 3_000);
    };
    timer = setTimeout(poll, 1_000);
    return () => { stopped = true; clearTimeout(timer); controller.abort(); };
  }, [running, run?.id, router]);

  const stats = run?.stats;
  const unresolved = stats ? stats.invalid + stats.unresolvedPhone + stats.unsupported + stats.ambiguousPhone : 0;
  const status = running ? "Recuperação em andamento" : run?.status === "completed"
    ? unresolved || stats?.mediaWithoutFile ? "Varredura concluída com ressalvas" : "Varredura concluída"
    : run?.status === "failed" ? "Recuperação interrompida" : null;

  const notes = [
    "As datas originais são mantidas e as conversas existentes seguem como estão.",
    "Só recupera o que ainda está guardado na origem. Áudios e anexos entram como registro; os arquivos não.",
    "Começa depois de dois minutos. Conversas novas ficam pausadas para revisão.",
  ];
  const tiles: [string, string | number][] = stats ? [
    ["Registros conferidos", run.total === null ? `${stats.scanned}` : `${stats.scanned} de ${run.total}`],
    ["Mensagens recuperadas", stats.imported],
    ["Já estavam no Fechai", stats.existing],
    ["Para conferir", unresolved],
  ] : [];

  return <Card className="space-y-4 p-4 md:p-5">
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-80">
        <CardTitle>Recuperar histórico do WhatsApp</CardTitle>
        <p className="mt-1 text-sm text-neutral panel:text-white/75">
          Traz as mensagens dos últimos 30 dias que não chegaram, sem duplicar e sem enviar resposta.
        </p>
      </div>
      <form action={action}>
        <Button type="submit" loading={pending || running} loadingLabel="Recuperando histórico">
          {run?.status === "failed" ? "Conferir novamente" : "Recuperar 30 dias"}
        </Button>
      </form>
    </div>
    <details className="group text-sm">
      <summary className="cursor-pointer text-neutral panel:text-white/70">O que acontece</summary>
      <ul className="mt-2 space-y-1.5">
        {notes.map((note) => (
          <li key={note} className="flex items-start gap-2 text-neutral panel:text-white/75">
            <Check size={15} aria-hidden className="mt-0.5 shrink-0 text-success" />
            {note}
          </li>
        ))}
      </ul>
    </details>
    {run && stats && <div className="space-y-4 border-t border-ink/10 pt-5 panel:border-white/10" aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-medium text-ink panel:text-white">{status}</p>
        <p className="text-sm text-neutral panel:text-white/70">{dateTimeLabel(new Date(run.since))} até {dateTimeLabel(new Date(run.until))}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-ink/10 p-3.5 panel:border-white/10 panel:bg-white/[0.03]">
            <dd className="font-mono text-xl text-ink panel:text-white">{value}</dd>
            <dt className="mt-0.5 text-xs text-neutral panel:text-white/70">{label}</dt>
          </div>
        ))}
      </dl>
      <p className="text-sm text-neutral panel:text-white/70">
        {stats.blocked} de bloqueados · {stats.test} de testes · {stats.survey} de pesquisas · {stats.ignored} de grupos ou eventos · {stats.outsideWindow} fora do período.
      </p>
      {!!unresolved && <p className="text-sm text-neutral panel:text-white/70">
        Não recuperadas: {stats.unresolvedPhone} sem telefone identificável, {stats.ambiguousPhone} com cadastro ambíguo, {stats.unsupported} com conteúdo não suportado e {stats.invalid} com dados inválidos ou conflito de identificação.
      </p>}
      {!!stats.mediaWithoutFile && <p className="text-sm text-neutral panel:text-white/70">{stats.mediaWithoutFile} registros de mídia sem o arquivo original.</p>}
      {run.error && <Alert tone="warn" title="Resultado parcial">{run.error}</Alert>}
      {pollError && <Alert tone="warn" title="Atualização indisponível">A recuperação continua no servidor. Esta tela tentará atualizar novamente.</Alert>}
      <ButtonLink href="/conversas" variant="outline" size="sm">Ver conversas</ButtonLink>
    </div>}
  </Card>;
}
