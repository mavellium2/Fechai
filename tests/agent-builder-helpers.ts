import type { AgentBrief } from "@/modules/agent-brief/types";

const AT = "2026-12-23T10:00:00.000Z";
export const field = <T>(value: T | null, state: "vazio" | "confirmado" | "pulado" = "confirmado") => ({ value, state, origin: "dono" as const, updatedAt: AT });

/** Ficha de clínica, "Atender e agendar", agenda anotada, sem preço. */
export function clinicBrief(over: Partial<AgentBrief> = {}): AgentBrief {
  return {
    version: 1,
    role: field("atender_agendar"),
    audience: field({ kind: "todos" as const }),
    tasks: field(["tirar dúvidas", "encaminhar para avaliação"]),
    schedulingMode: field("anotar"),
    pricePolicy: field("nao_fala"),
    ask: field(["nome"]),
    handoff: field({ triggers: ["pedido de reembolso"], who: "a recepção" }),
    agentHours: field("sempre"),
    knowledge: field({ know: "Trabalhamos com implante", never: "falar de concorrentes" }),
    startedAt: AT,
    ...over,
  } as AgentBrief;
}

export const goodBuilder = {
  quem_e: "Você é a Bia, assistente virtual da Clínica Exemplo. Postura de recepcionista experiente.",
  missao: "Fazer cada pessoa se sentir bem recebida e encaminhar para uma avaliação.",
  conhecimento_do_ramo: "O caminho normal é contato, avaliação, orçamento, tratamento e retorno.",
  como_conduzir: ["Cumprimente.", "Entenda o motivo.", "Relacione com a clínica.", "Ofereça a avaliação."],
  exemplos: [{ pessoa: "Quanto custa um implante?", agente: "O valor depende de cada caso, por isso o primeiro passo é uma avaliação." }],
  resumo_para_o_dono: "A Bia recebe quem chama, tira dúvidas e encaminha para a avaliação.",
  faltando: [] as string[],
  alertas: [] as string[],
};
