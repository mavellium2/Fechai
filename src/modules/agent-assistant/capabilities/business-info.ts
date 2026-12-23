import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { formatBRL } from "@/lib/format";
import { getAgentOwned } from "@/modules/agents/manage";
import { getProfile, setProfileField } from "@/modules/agent-profile/service";
import { agentsReadingProfile, getBusinessFacts, saveBusinessFacts } from "@/modules/business-profile/service";
import type { BusinessFacts, BusinessFactsPatch } from "@/modules/business-profile/types";
import type { Capability, Json } from "../types";
import { BUSINESS_INFO_KEY, PRICE_RULES, parseBusinessInfo, type BusinessInfo } from "@/modules/business-profile/business-info-text";

const serviceSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    priceCents: z.number().int().min(0).max(100_000_000).nullable().optional().describe("Preço em CENTAVOS (R$ 150,00 = 15000). Omita se não houver preço."),
  })
  .strict();

const paramsSchema = z
  .object({
    address: z.string().trim().max(200).describe("Endereço do negócio."),
    services: z.array(serviceSchema).max(30).describe("Lista COMPLETA de serviços (substitui a atual). Preço em centavos."),
    payment: z.array(z.string().trim().min(1).max(40)).max(10).describe("Formas de pagamento aceitas (lista completa)."),
    insurances: z.array(z.string().trim().min(1).max(60)).max(30).describe("Convênios aceitos (lista completa)."),
    canQuotePrice: z.enum(PRICE_RULES).describe("O agente pode falar preço? sim | a_partir_de | nao."),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, { message: "Informe o que mudar nas informações do negócio." });
type Params = z.infer<typeof paramsSchema>;

/** Config antiga (por agente): só leitura, como reserva enquanto o Perfil da conta está vazio. */
async function readLegacy(tenantId: string, agentId: string): Promise<BusinessInfo> {
  const row = await prisma.tenantAction.findUnique({
    where: { tenantId, agentId_key: { agentId, key: BUSINESS_INFO_KEY } },
    select: { config: true },
  });
  return parseBusinessInfo(row?.config);
}

/** Fatos do Perfil da conta no formato do estado da função (preço ausente = null). */
function infoFromFacts(facts: BusinessFacts, canQuotePrice: BusinessInfo["canQuotePrice"]): BusinessInfo {
  return {
    address: facts.address ?? "",
    services: facts.services.map((s) => ({ name: s.name, priceCents: s.priceCents ?? null })),
    payment: facts.payment,
    insurances: facts.insurances,
    canQuotePrice,
  };
}

const factsEmpty = (f: BusinessFacts) => !f.address && !f.services.length && !f.payment.length && !f.insurances.length;

/** A regra de preço continua na ficha (campo `canQuotePrice`), fora dos fatos da empresa. */
async function readPriceRule(tenantId: string): Promise<BusinessInfo["canQuotePrice"]> {
  const value = (await getProfile(tenantId)).values.canQuotePrice;
  return PRICE_RULES.find((r) => r === value) ?? "";
}

async function readInfo(tenantId: string, agentId: string): Promise<BusinessInfo> {
  const [facts, rule] = await Promise.all([getBusinessFacts(tenantId), readPriceRule(tenantId)]);
  if (!factsEmpty(facts)) return infoFromFacts(facts, rule);
  const legacy = await readLegacy(tenantId, agentId);
  // Perfil vazio e agente com config antiga: o cartão mostra o "antes" real.
  return { ...legacy, canQuotePrice: rule || legacy.canQuotePrice };
}

/** Só o que difere do que o Perfil já tem (comparação pelo formato do estado). */
function patchFrom(next: BusinessInfo, current: BusinessInfo): BusinessFactsPatch {
  const patch: BusinessFactsPatch = {};
  if (next.address !== current.address) patch.address = next.address || null;
  if (JSON.stringify(next.services) !== JSON.stringify(current.services)) {
    patch.services = next.services.map((s) => (s.priceCents == null ? { name: s.name } : { name: s.name, priceCents: s.priceCents }));
  }
  if (JSON.stringify(next.payment) !== JSON.stringify(current.payment)) patch.payment = next.payment;
  if (JSON.stringify(next.insurances) !== JSON.stringify(current.insurances)) patch.insurances = next.insurances;
  return patch;
}

export const businessInfoCapability: Capability<Params> = {
  key: "business_info",
  label: "Informações do negócio",
  description:
    "Endereço, serviços com preço, formas de pagamento e convênios (da empresa: valem para todos os agentes da conta) e se o agente pode falar preço (regra da conta, na ficha). Sem permissão de preço, o valor nem chega ao agente.",
  limits: [
    "Preços ficam em centavos e só entram no que o agente lê se ele puder falar preço.",
    "Não cria perguntas e respostas da base de conhecimento nem lê documentos.",
    "Não muda o horário de atendimento (use a agenda) nem o tom (use a persona).",
  ],
  scope: "account",
  impact: async (tenantId) => agentsReadingProfile(tenantId),
  screen: (agentId) => `/agentes/${agentId}`,
  schema: paramsSchema,
  permission: "agentes:configurar",
  async requires(tenantId, agentId) {
    return (await getAgentOwned(tenantId, agentId)) ? null : "Agente não encontrado.";
  },
  async read(tenantId, agentId) {
    const agent = await getAgentOwned(tenantId, agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    return (await readInfo(tenantId, agentId)) as unknown as Json;
  },
  preview(current, params) {
    const base = parseBusinessInfo(current);
    return {
      ...base,
      ...params,
      ...(params.services ? { services: params.services.map((s) => ({ name: s.name, priceCents: s.priceCents ?? null })) } : {}),
    } as unknown as Json;
  },
  async write(actor, state) {
    const agent = await getAgentOwned(actor.tenantId, actor.agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    const next = parseBusinessInfo(state);
    // Base de comparação = o Perfil de verdade (sem a reserva antiga): com o Perfil vazio, tudo que o estado tem é gravado.
    const [facts, rule] = await Promise.all([getBusinessFacts(actor.tenantId), readPriceRule(actor.tenantId)]);
    const patch = patchFrom(next, infoFromFacts(facts, rule));
    if (Object.keys(patch).length) {
      const saved = await saveBusinessFacts(actor.tenantId, patch, "assistente");
      if (!saved.ok) throw new Error(saved.error);
    }
    if (next.canQuotePrice && next.canQuotePrice !== rule) {
      // Dono tocou em Aplicar: é a confirmação que o campo sensível exige.
      const saved = await setProfileField(actor.tenantId, { field: "canQuotePrice", value: next.canQuotePrice, origin: "chat", confirmed: true });
      if (!saved.ok) throw new Error(saved.error);
    }
  },
  summarize(before, after) {
    const b = parseBusinessInfo(before);
    const a = parseBusinessInfo(after);
    const parts: string[] = [];
    if (b.address !== a.address) parts.push(a.address ? `endereço: ${a.address}` : "remove o endereço");
    if (JSON.stringify(b.services) !== JSON.stringify(a.services)) {
      const list = a.services.map((s) => (s.priceCents != null ? `${s.name} ${formatBRL(s.priceCents)}` : s.name)).join(", ");
      parts.push(list ? `serviços: ${list}` : "remove os serviços");
    }
    if (b.payment.join() !== a.payment.join()) parts.push(`pagamento: ${a.payment.join(", ") || "nenhum"}`);
    if (b.insurances.join() !== a.insurances.join()) parts.push(`convênios: ${a.insurances.join(", ") || "nenhum"}`);
    if (b.canQuotePrice !== a.canQuotePrice) {
      const text = { sim: "pode falar preço", a_partir_de: "fala preço só como “a partir de”", nao: "não fala preço", "": "sem regra de preço" }[a.canQuotePrice];
      parts.push(`o agente ${text}`);
    }
    return parts.length ? `Informações do negócio: ${parts.join("; ")}` : "Informações do negócio sem mudança";
  },
};

