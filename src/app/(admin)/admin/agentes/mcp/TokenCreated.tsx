"use client";

import { useEffect, useRef } from "react";
import { CircleCheck, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import type { IssueMcpTokenActionResult } from "./actions";
import { ConnectGuide } from "./ConnectGuide";

export type IssuedToken = Extract<IssueMcpTokenActionResult, { ok: true }>;

/** O token em claro, na única vez em que ele existe fora do servidor. */
export function TokenCreated({ issued, serverUrl, onAnother, onList }: { issued: IssuedToken; serverUrl: string; onAnother: () => void; onList: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-surface border border-ink/10 bg-white p-4 sm:p-6 panel:border-white/10 panel:bg-white/5">
        <div className="flex items-start gap-3">
          <CircleCheck size={24} aria-hidden className="mt-0.5 shrink-0 text-success" />
          <div className="min-w-0">
            <h2 ref={title} tabIndex={-1} className="font-display text-xl font-semibold text-ink focus:outline-none panel:text-white">Token criado</h2>
            <p className="mt-1 break-words text-sm text-neutral panel:text-white/65">{issued.label}, para {issued.tenantName}. Vale até {new Date(issued.expiresAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 rounded-control border border-warn/40 bg-warn/10 p-4">
          <div className="min-w-0 flex-[1_1_20rem] space-y-2">
            <p className="text-sm font-medium text-ink panel:text-white">Copie agora. Ele não é guardado e não aparece de novo.</p>
            <code data-testid="mcp-token-once" className="block select-all break-all font-mono text-sm text-ink panel:text-white">{issued.token}</code>
          </div>
          <CopyButton value={issued.token} label="Copiar token" size="default" variant="cta" className="text-ink" />
        </div>
      </section>
      <ConnectGuide serverUrl={serverUrl} title="Agora conecte a ferramenta" />
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="action" onClick={onList}>Ver tokens</Button>
        <Button type="button" variant="ghost" onClick={onAnother}><Plus size={16} aria-hidden />Criar outro</Button>
      </div>
    </div>
  );
}
