import type { ReactNode } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { cn } from "@/lib/utils";
import { mcpConfig } from "./mcp-list";

const muted = "text-neutral panel:text-white/65";
const code = "rounded-control bg-ink/5 font-mono text-xs text-ink panel:bg-white/10 panel:text-white";

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-signal/10 text-xs font-semibold tabular-nums text-signal-ink panel:text-signal">{number}</span>
      <div className="min-w-0 flex-1 space-y-2">
        <h3 className="text-sm font-medium leading-6 text-ink panel:text-white">{title}</h3>
        {children}
      </div>
    </li>
  );
}

/** Como ligar a ferramenta ao Fechai. O token não aparece aqui: o arquivo lê da variável de ambiente. */
export function ConnectGuide({ serverUrl, title }: { serverUrl: string; title: string }) {
  const config = mcpConfig(serverUrl);
  return (
    <section className="min-w-0 rounded-surface border border-ink/10 bg-white p-4 sm:p-6 panel:border-white/10 panel:bg-white/5">
      <h2 className="font-display text-base font-semibold text-ink panel:text-white">{title}</h2>
      <ol className="mt-4 space-y-6">
        <Step number={1} title="Guarde o token no computador">
          <p className={cn("text-sm", muted)}>Crie a variável de ambiente <code className={cn(code, "break-all px-1.5 py-0.5")}>FECHAI_MCP_TOKEN</code> com o token. Não cole o token em arquivos do projeto.</p>
        </Step>
        <Step number={2} title="Adicione o servidor">
          <p className={cn("text-sm", muted)}>No Claude Code, salve isto como <code className={cn(code, "px-1.5 py-0.5")}>.mcp.json</code> na pasta do projeto.</p>
          <pre tabIndex={0} aria-label="Conteúdo do arquivo .mcp.json" className={cn(code, "overflow-x-auto p-3 leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-ink panel:focus-visible:ring-signal")}>{config}</pre>
          <CopyButton value={config} label="Copiar arquivo" variant="action" />
        </Step>
        <Step number={3} title="Teste">
          <p className={cn("text-sm", muted)}>Reabra a ferramenta e peça: “liste os agentes do Fechai”.</p>
        </Step>
      </ol>
    </section>
  );
}
