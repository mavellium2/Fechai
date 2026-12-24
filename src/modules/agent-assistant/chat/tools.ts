/**
 * Funções que o modelo pode chamar. Ele nunca grava: `propor` cria uma proposta
 * pendente no serviço. Conta e agente vêm do `actor` (sessão), nunca dos argumentos.
 */
import { logProtectedFailure } from "@/lib/protected-log";
import type { LlmToolCall, LlmToolSchema } from "@/modules/ai";
import type { Actor, AssistantService, Capability, CapabilityKey, ChangeView, Json } from "../types";
import { impactNote } from "../capabilities/shared";
import { fenced } from "./prompt";
import type { FlowEffects } from "../flow/effects";
import { FLOW_TOOL_NAMES, flowTools, runFlowTool, type FlowToolCtx } from "../flow/tools";

export const UNMET_REPLY = "O Fechai ainda não faz isso. Registrei o pedido.";

export type ToolDeps = {
  service: AssistantService;
  getCapability: (key: string) => Capability | undefined;
};

export type ToolOutcome = {
  /** O que volta para o modelo. */
  result: Record<string, unknown>;
  proposal?: ChangeView;
  unmet?: boolean;
  /** Pedidos das ferramentas do fluxo para o fim do turno. */
  effects?: FlowEffects;
};

export function assistantTools(keys: string[], flow = false): LlmToolSchema[] {
  const key = { type: "string", enum: keys, description: "Chave da função do catálogo." };
  return [
    ...(flow ? flowTools() : []),
    {
      name: "consultar",
      description: "Lê o estado atual de uma função do catálogo.",
      parameters: { type: "object", properties: { key }, required: ["key"] },
    },
    {
      name: "propor",
      description: "Monta a mudança pedida para o cliente aplicar. Nada muda no agente até ele tocar em Aplicar. Envie só os campos que mudam.",
      parameters: {
        type: "object",
        properties: { key, params: { type: "object", description: "Parâmetros da função, conforme o JSON Schema do catálogo." } },
        required: ["key", "params"],
      },
    },
    {
      name: "registrar_pedido",
      description: "Registra um pedido que nenhuma função do catálogo atende. Use o texto do pedido com as palavras do cliente, sem dados pessoais.",
      parameters: { type: "object", properties: { texto: { type: "string" } }, required: ["texto"] },
    },
  ];
}

const fail = (erro: string): ToolOutcome => ({ result: { ok: false, erro } });

/**
 * Tipo do erro, sem a mensagem (ela pode trazer dado do cliente): "PrismaClientKnownRequestError P2022".
 * Vai para o modelo (que o repassa ao cliente) e não para o log, para a falha deixar de ser muda.
 */
export function errorKind(error: unknown): string {
  if (!(error instanceof Error)) return "erro desconhecido";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z0-9_]{2,20}$/.test(code) ? `${error.name} ${code}` : error.name;
}

export async function runAssistantTool(actor: Actor, call: LlmToolCall, deps: ToolDeps, flow?: FlowToolCtx): Promise<ToolOutcome> {
  const args = call.arguments ?? {};
  // Ferramentas do roteiro só existem no modo `agent_flow`.
  if ((FLOW_TOOL_NAMES as readonly string[]).includes(call.name)) {
    return flow ? runFlowTool(actor, call, flow) : fail("Esta função só existe na criação de um agente.");
  }
  try {
    if (call.name === "registrar_pedido") {
      const texto = typeof args.texto === "string" ? args.texto.trim().slice(0, 500) : "";
      if (!texto) return fail("Informe o texto do pedido.");
      await deps.service.recordUnmetRequest(actor, texto);
      return { result: { ok: true }, unmet: true };
    }

    const capability = typeof args.key === "string" ? deps.getCapability(args.key) : undefined;
    if (!capability) return fail("Função fora do catálogo. Se o pedido não cabe em nenhuma, use registrar_pedido.");

    const blocked = await capability.requires?.(actor.tenantId, actor.agentId);
    if (blocked) return fail(`Indisponível: ${fenced(blocked, 300)}`);

    if (call.name === "consultar") {
      return { result: { ok: true, estado: (await capability.read(actor.tenantId, actor.agentId)) as Json } };
    }

    if (call.name === "propor") {
      const params = args.params;
      if (!params || typeof params !== "object" || Array.isArray(params)) return fail("params precisa ser um objeto.");
      const proposed = await deps.service.proposeChange(actor, capability.key as CapabilityKey, params);
      if (!proposed.ok) return fail(fenced(proposed.error, 400));
      const change = proposed.value;
      return {
        result: { ok: true, resumo: change.summary, antes: change.before, depois: change.after, precisaConfirmacao: change.needsConfirmation, ...(impactNote(change.affectedAgents) ? { aviso: impactNote(change.affectedAgents) } : {}), mensagem: "Proposta criada. O cliente decide no cartão." },
        proposal: change,
      };
    }
    return fail("Função desconhecida.");
  } catch (error) {
    const kind = errorKind(error);
    // O log só aceita rótulo fixo (regra de privacidade); o tipo do erro vai na resposta ao modelo.
    logProtectedFailure("[assistente] ferramenta falhou");
    return fail(`Falha interna (${kind}). Diga isso ao cliente, sem tentar de novo mais de uma vez, e sugira ajustar pela tela ao lado.`);
  }
}
