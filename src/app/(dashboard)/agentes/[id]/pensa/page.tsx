import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requirePagePermission } from "@/lib/session";
import { getAgentOwned } from "@/modules/agents/manage";
import { loadThinking } from "@/modules/first-agent/think-data";
import { AgentsFrame } from "../../AgentsFrame";
import { ThinkView } from "./ThinkView";
import "./pensa.css";

export const metadata: Metadata = { title: "Como este agente pensa" };

/** Configurações avançadas, só leitura: o resumo em linguagem comum, as instruções completas e as versões. */
export default async function PensaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { tenantId } = await requirePagePermission("agentes:configurar");
  const agent = await getAgentOwned(tenantId, id);
  if (!agent || agent.archived) notFound();

  const thinking = await loadThinking(tenantId, agent.id);
  return (
    <AgentsFrame>
      <div className="pensa">
        <header className="pensa-header">
          <Link href={`/agentes/${agent.id}`} className="tenant-icon-button" aria-label={`Voltar para ${agent.name}`}><ChevronLeft size={20} aria-hidden /></Link>
          <div>
            <h1>Como {agent.name} pensa</h1>
            <p>Aqui você só lê. Para mudar, altere a resposta no chat ou no campo e o prompt é montado de novo.</p>
          </div>
        </header>
        <ThinkView agentId={agent.id} thinking={thinking} />
      </div>
    </AgentsFrame>
  );
}
