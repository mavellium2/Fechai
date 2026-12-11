import type { OnboardingStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { planOf } from "@/modules/billing/plans";
import { answerLabels, selectedOf, type Answers } from "@/modules/signup/questions";
import { getProfile, setProfileField } from "@/modules/agent-profile/service";
import type { ProfileView } from "@/modules/agent-profile/fields";
import { WELCOME_CHOICES } from "./discovery";
import type { ChatOptions } from "./tools";

/** Só a Fase 1 por enquanto: o roteiro existe apenas para clínica odontológica. */
export const chatOnboardingEnabled = () => process.env.ONBOARDING_CHAT === "1";

export type ChatMessage = { id: string; role: "user" | "assistant"; content: string; options: ChatOptions | null };

export const toChatMessage = (m: { id: string; role: "user" | "assistant"; content: string; options: unknown }): ChatMessage => ({
  id: m.id,
  role: m.role,
  content: m.content,
  options: (m.options as ChatOptions | null) ?? null,
});

/** O que o /cadastro já respondeu entra "a confirmar", para não perguntar do zero. */
async function prefill(tenantId: string, answers: Answers) {
  const model = selectedOf(answers, "serviceModel")[0];
  const treatments = selectedOf(answers, "treatments");
  if (model) await setProfileField(tenantId, { field: "attendance", value: model, origin: "cadastro", confirmed: false });
  if (treatments.length) await setProfileField(tenantId, { field: "treatments", value: treatments, origin: "cadastro", confirmed: false });
}

export const welcomeOptions = (pain: string | undefined): ChatOptions | null =>
  pain ? { multiple: false, items: Object.values(WELCOME_CHOICES) } : null;

/** Primeiro diz o que é isto, depois pergunta. Texto fixo, sem chamar a IA. */
export function welcome(userName: string, pain: string | undefined): string {
  const first = userName.trim().split(/\s+/)[0];
  return [
    `Oi${first ? `, ${first}` : ""}! Este é o onboarding do Fechai.`,
    "O Fechai coloca um agente de IA para atender os pacientes da sua clínica no WhatsApp, e é aqui que você ensina como ele deve atender.",
    "Funciona como uma conversa: eu pergunto, você responde, e a ficha “Seu agente” vai se preenchendo. Leva uns 10 minutos, dá para parar e voltar depois, e para corrigir é só clicar no campo.",
    pain
      ? `Antes de tudo, quero entender o que você precisa. No cadastro você disse que a maior dor é “${pain.toLowerCase()}”. O agente é para resolver isso, tem mais coisa para ele fazer, ou é para outra coisa?`
      : "Antes de tudo, quero entender o que você precisa: o que você quer que o agente faça?",
  ].join("\n\n");
}

export type SessionState = { sessionId: string; messages: ChatMessage[]; profile: ProfileView; agentLimit: number; clinicorpConnected: boolean; status: OnboardingStatus };

/** Cria a conversa na primeira visita; depois, retoma de onde parou. */
export async function openSession(tenantId: string, userId: string): Promise<SessionState> {
  let session = await prisma.onboardingSession.findUnique({ where: { tenantId }, select: { id: true, status: true } });

  if (!session) {
    const [tenant, user] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { signupAnswers: true } }),
      prisma.user.findFirst({ where: { id: userId, tenantId }, select: { name: true } }),
    ]);
    const answers = (tenant?.signupAnswers ?? {}) as Answers;
    const pain = answerLabels("odontologia", answers, "pains")?.split(", ")[0];

    // `upsert` porque duas abas abrindo juntas não podem criar duas conversas.
    session = await prisma.onboardingSession.upsert({
      where: { tenantId },
      create: {
        tenantId,
        userId,
        niche: "odontologia",
        messages: { create: { tenantId, role: "assistant", content: welcome(user?.name ?? "", pain), options: welcomeOptions(pain) ?? undefined } },
      },
      update: {},
      select: { id: true, status: true },
    });
    await prefill(tenantId, answers);
  }

  const [messages, profile, account, clinicorp] = await Promise.all([
    prisma.onboardingMessage.findMany({ where: { tenantId, sessionId: session.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    getProfile(tenantId),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { planKey: true } }),
    prisma.clinicorpIntegration.findUnique({ where: { tenantId }, select: { tenantId: true } }),
  ]);
  return { sessionId: session.id, messages: messages.map(toChatMessage), profile, agentLimit: planOf(account?.planKey).maxAgents, clinicorpConnected: Boolean(clinicorp), status: session.status };
}
