import { redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { requirePagePermission } from "@/lib/session";
import { resolveFirstAgent } from "@/modules/first-agent/resolve";
import { loadFirstAgentContext } from "@/modules/first-agent/state";
import { FIRST_AGENT_STATUSES } from "@/modules/first-agent/redirect";
import { FirstAgent } from "./FirstAgent";

export const metadata = { title: "Seu primeiro agente" };

/**
 * Primeiro agente: o chat do assistente ao lado de Testar, Conectar o WhatsApp
 * e Ativar. Esta página nunca redireciona para si mesma: quem manda para cá é o
 * layout do painel, e ele só olha o cookie que a rota `entrar` grava.
 */
export default async function FirstAgentPage() {
  const { tenantId } = await requirePagePermission("conta:gerenciar");
  await requirePagePermission("agentes:configurar");

  const context = await loadFirstAgentContext(tenantId);
  if (!context || context.suspended) redirect("/inicio");
  // Descoberta incompleta: volta para ela. Primeiro agente já ativado (ou sem sessão): painel.
  if (!context.onboardingCompleted) redirect("/onboarding");
  if (!context.status || !FIRST_AGENT_STATUSES.includes(context.status)) redirect("/inicio");

  const resolved = await resolveFirstAgent(tenantId);
  if (!resolved.ok) {
    return (
      <div className="p-8">
        <Alert tone="danger">{resolved.error}</Alert>
      </div>
    );
  }

  return (
    <FirstAgent
      agentId={resolved.agent.id}
      agentName={resolved.agent.name}
      initialStatus={context.status}
      person={context.dental ? "paciente" : "cliente"}
      audience={context.dental ? "pacientes" : "clientes"}
    />
  );
}
