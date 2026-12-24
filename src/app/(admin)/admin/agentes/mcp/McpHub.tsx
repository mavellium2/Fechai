"use client";

import { useState } from "react";
import { GitPullRequestArrow, KeyRound, Plus } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ViewPanel, ViewTabs, type ViewTab } from "@/components/ui/view-tabs";
import type { ProposalRow, TokenRow } from "./mcp-list";
import { McpTokenIssuer } from "./McpTokenIssuer";
import { ProposalList } from "./ProposalList";
import { TokenCreated, type IssuedToken } from "./TokenCreated";
import { TokenList } from "./TokenList";

export type McpTab = "tokens" | "novo" | "propostas";
type Props = { tenants: { id: string; name: string }[]; tokens: TokenRow[]; proposals: ProposalRow[]; serverUrl: string; now: string; initialTab: McpTab };

/** Acesso de ferramentas de IA aos agentes. A aba aberta fica na URL. */
export function McpHub({ tenants, tokens, proposals, serverUrl, now, initialTab }: Props) {
  const [tab, setTab] = useState<McpTab>(initialTab);
  // Fica aqui, e não no formulário: trocar de aba não pode perder o token que só aparece uma vez.
  const [issued, setIssued] = useState<IssuedToken | null>(null);

  function go(next: McpTab) {
    setTab(next);
    window.history.replaceState(null, "", `/admin/agentes/mcp${next === "tokens" ? "" : `?aba=${next}`}`);
  }

  const tabs: ViewTab<McpTab>[] = [
    { id: "tokens", label: "Tokens", icon: KeyRound, count: tokens.filter((token) => token.state === "active").length },
    { id: "novo", label: "Novo token", icon: Plus },
    { id: "propostas", label: "Propostas", icon: GitPullRequestArrow, count: proposals.filter((proposal) => proposal.status === "pending").length },
  ];

  return (
    <div className="space-y-6">
      <ViewTabs tabs={tabs} active={tab} onChange={go} label="Acesso MCP" idBase="mcp" />
      <ViewPanel idBase="mcp" active={tab}>
        {tab === "tokens" && <TokenList rows={tokens} onCreate={() => go("novo")} />}
        {tab === "novo" && issued && <TokenCreated issued={issued} serverUrl={serverUrl} onAnother={() => setIssued(null)} onList={() => { setIssued(null); go("tokens"); }} />}
        {tab === "novo" && !issued && (tenants.length === 0
          ? <div className="rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5"><EmptyState icon={KeyRound} title="Nenhuma empresa ativa" description="Um token vale para uma empresa. Cadastre ou reative uma em Clientes." /></div>
          : <McpTokenIssuer tenants={tenants} serverUrl={serverUrl} now={now} onIssued={setIssued} />)}
        {tab === "propostas" && <ProposalList rows={proposals} />}
      </ViewPanel>
    </div>
  );
}
