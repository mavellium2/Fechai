import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { planOf } from "@/modules/billing/plans";
import { ACTION_CATALOG } from "@/modules/agent-engine/actions";
import { composeSystemPrompt } from "@/modules/agent-engine/persona";
import { parseHandoffConfig } from "@/modules/agent-engine/handoff-config";
import { missingFields } from "@/modules/agent-profile/fields";
import { getProfile } from "@/modules/agent-profile/service";
import {
  confirmedValues,
  enabledActions,
  handoffReason,
  personaFromProfile,
  scheduleFromProfile,
  summarize,
  type AgentSummary,
} from "./agent-config";

/**
 * Contrato: transforma a ficha na configuração do agente principal. Idempotente
 * enquanto a conta não concluiu o onboarding; recusa depois disso.
 */
export type ApplyResult = { ok: true; agentId: string } | { ok: false; error: string };

const ALREADY_LIVE = "Seu agente já está em uso. Ajuste a configuração em Agentes.";

async function load(tenantId: string) {
  const [tenant, profile, knowledge, session, clinicorp] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, planKey: true, onboardingCompleted: true } }),
    getProfile(tenantId),
    prisma.knowledgeItem.findMany({
      where: { tenantId, active: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
      select: { question: true, answer: true },
    }),
    prisma.onboardingSession.findUnique({ where: { tenantId }, select: { status: true } }),
    prisma.clinicorpIntegration.findUnique({ where: { tenantId }, select: { tenantId: true } }),
  ]);
  return {
    tenant,
    profile,
    // Do mais antigo para o mais novo, que é a ordem em que foram ensinadas.
    knowledge: knowledge.reverse(),
    session,
    clinicorp: Boolean(clinicorp),
    missing: missingFields(profile.values, profile.unconfirmed, profile.niche).map((field) => field.label),
  };
}

/** O que o cliente confere antes de criar o agente. */
export async function getAgentSummary(tenantId: string): Promise<AgentSummary | null> {
  const { tenant, profile, knowledge, clinicorp, missing } = await load(tenantId);
  if (!tenant) return null;
  return summarize({
    niche: profile.niche,
    values: profile.values,
    unconfirmed: profile.unconfirmed,
    missing,
    knowledgeCount: knowledge.length,
    actionLimit: planOf(tenant.planKey).maxActiveActions,
    clinicorp,
  });
}

/**
 * Grava o agente desligado (quem liga é a etapa de ativação) e leva a conversa
 * para o teste. Não conclui o onboarding.
 */
export async function applyProfileToAgent(tenantId: string): Promise<ApplyResult> {
  const { tenant, profile, knowledge, session, missing } = await load(tenantId);
  if (!tenant) return { ok: false, error: "Conta não encontrada." };
  if (tenant.onboardingCompleted || session?.status === "ativo") return { ok: false, error: ALREADY_LIVE };
  if (!session) return { ok: false, error: "Conversa não encontrada." };
  if (missing.length) return { ok: false, error: `Falta preencher ou confirmar: ${missing.join(", ")}.` };

  const values = confirmedValues(profile.values, profile.unconfirmed);
  const actions = enabledActions(values, planOf(tenant.planKey).maxActiveActions);
  const persona = personaFromProfile(values, knowledge, tenant.name, actions, profile.niche);

  return prisma.$transaction(async (tx: Prisma.TransactionClient): Promise<ApplyResult> => {
    // Trava a linha da conta e confere de novo: o passo a passo pode ter
    // concluído o onboarding em outra aba.
    const open = await tx.tenant.updateMany({ where: { id: tenantId, onboardingCompleted: false }, data: { onboardingCompleted: false } });
    if (!open.count) return { ok: false, error: ALREADY_LIVE };

    const agent = await tx.agent.findFirst({
      where: { tenantId, archived: false },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    if (!agent) return { ok: false, error: "Agente não encontrado." };

    const current = await tx.tenantAction.findMany({ where: { tenantId, agentId: agent.id }, select: { key: true, config: true } });
    const configOf = (key: string) => current.find((action) => action.key === key)?.config;
    const configs: Record<string, object> = {
      schedule_meeting: scheduleFromProfile(values, configOf("schedule_meeting"), profile.niche),
      // Só o motivo: o grupo de aviso é escolhido pelo dono, nunca inventado.
      handoff_human: { ...parseHandoffConfig(configOf("handoff_human")), groupReason: handoffReason(values, profile.niche) },
    };

    await tx.agent.update({
      where: { tenantId, id: agent.id },
      data: {
        name: persona.agentName || tenant.name,
        systemPrompt: composeSystemPrompt(persona),
        objective: persona.objective,
        personaDraft: persona,
        enabled: false,
      },
    });
    for (const { key } of ACTION_CATALOG) {
      const data = {
        enabled: actions.includes(key),
        ...(configs[key] ? { config: configs[key] as Prisma.InputJsonObject } : {}),
      };
      await tx.tenantAction.upsert({
        where: { tenantId, agentId_key: { agentId: agent.id, key } },
        create: { tenantId, agentId: agent.id, key, ...data },
        update: data,
      });
    }
    // Só avança: reaplicar depois do teste não volta quem já está conectando.
    await tx.onboardingSession.updateMany({ where: { tenantId, status: "coletando" }, data: { status: "testando" } });
    return { ok: true, agentId: agent.id };
  });
}
