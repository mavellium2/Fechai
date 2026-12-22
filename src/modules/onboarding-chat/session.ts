import type { OnboardingStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { planOf } from "@/modules/billing/plans";
import { answerLabels, selectedOf, type Answers } from "@/modules/signup/questions";
import { getProfile, setProfileField } from "@/modules/agent-profile/service";
import { audienceOf, nicheOf, type Niche, type ProfileView } from "@/modules/agent-profile/fields";
import { WELCOME_CHOICES } from "./discovery";
import type { ChatOptions } from "./tools";

/** Ligado para todos os nichos; `ONBOARDING_CHAT=0` volta ao passo a passo. */
export const chatOnboardingEnabled = () => process.env.ONBOARDING_CHAT !== "0";

export type ChatMessage = { id: string; role: "user" | "assistant"; content: string; options: ChatOptions | null };

export const toChatMessage = (m: { id: string; role: "user" | "assistant"; content: string; options: unknown }): ChatMessage => ({
  id: m.id,
  role: m.role,
  content: m.content,
  options: (m.options as ChatOptions | null) ?? null,
});

/** O que o /cadastro já respondeu entra "a confirmar", para não perguntar do zero. */
async function prefill(tenantId: string, niche: Niche, answers: Answers, businessType: string | null) {
  const save = (field: string, value: unknown) => setProfileField(tenantId, { field, value, origin: "cadastro", confirmed: false });
  if (niche === "odontologia") {
    const model = selectedOf(answers, "serviceModel")[0];
    const treatments = selectedOf(answers, "treatments");
    if (model) await save("attendance", model);
    if (treatments.length) await save("treatments", treatments);
  } else if (niche === "imobiliaria") {
    const deal = selectedOf(answers, "dealTypes")[0];
    const types = selectedOf(answers, "propertyTypes");
    if (deal) await save("operation", deal);
    if (types.length) await save("propertyTypes", types);
  } else if (businessType) {
    await save("businessType", businessType);
  }
}

/** Em "outro", o que a pessoa escreveu no cadastro; contas antigas guardam o ramo no próprio segmento. */
function typedSegment(segment: string | null, nicheOther: string | null | undefined): string | null {
  const typed = nicheOther?.trim() || (segment && !["odontologia", "imobiliaria", "outro"].includes(segment) ? segment.trim() : "");
  return typed && typed.length >= 2 ? typed : null;
}

export const welcomeOptions = (pain: string | undefined, niche: Niche = "odontologia"): ChatOptions | null =>
  pain && niche !== "outro" ? { multiple: false, items: Object.values(WELCOME_CHOICES) } : null;

/** Primeiro diz o que é isto, depois pergunta. Texto fixo, sem chamar a IA. */
export function welcome(userName: string, pain: string | undefined, niche: Niche = "odontologia", businessType: string | null = null): string {
  const first = userName.trim().split(/\s+/)[0];
  const who = audienceOf(niche);
  const yours = niche === "odontologia" ? "da sua clínica" : niche === "imobiliaria" ? "da sua imobiliária" : "da sua empresa";
  const ask =
    niche === "outro"
      ? businessType
        ? `Antes de tudo, quero entender o seu negócio. No cadastro você escreveu “${businessType}”. Me conta com as suas palavras: o que a empresa faz e quem são os seus clientes?`
        : "Antes de tudo, quero entender o seu negócio: o que a sua empresa faz e quem são os seus clientes?"
      : pain
        ? `Antes de tudo, quero entender o que você precisa. No cadastro você disse que a maior dor é “${pain.toLowerCase()}”. O agente é para resolver isso, tem mais coisa para ele fazer, ou é para outra coisa?`
        : "Antes de tudo, quero entender o que você precisa: o que você quer que o agente faça?";
  return [
    `Oi${first ? `, ${first}` : ""}! Este é o onboarding do Fechai.`,
    `O Fechai coloca um agente de IA para atender os ${who} ${yours} no WhatsApp, e é aqui que você ensina como ele deve atender.`,
    "Funciona como uma conversa: eu pergunto, você responde, e a ficha “Seu agente” vai se preenchendo. Leva uns 10 minutos, dá para parar e voltar depois, e para corrigir é só clicar no campo.",
    ask,
  ].join("\n\n");
}

export type SessionState = { sessionId: string; messages: ChatMessage[]; profile: ProfileView; agentLimit: number; clinicorpConnected: boolean; status: OnboardingStatus };

/** Cria a conversa na primeira visita; depois, retoma de onde parou. */
export async function openSession(tenantId: string, userId: string): Promise<SessionState> {
  let session = await prisma.onboardingSession.findUnique({ where: { tenantId }, select: { id: true, status: true } });

  if (!session) {
    const [tenant, user] = await Promise.all([
      prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { signupAnswers: true, businessSegment: true, profile: { select: { nicheOther: true } } },
      }),
      prisma.user.findFirst({ where: { id: userId, tenantId }, select: { name: true } }),
    ]);
    const niche = nicheOf(tenant?.businessSegment);
    const answers = (tenant?.signupAnswers ?? {}) as Answers;
    const pain = answerLabels(niche, answers, "pains")?.split(", ")[0];
    const businessType = niche === "outro" ? typedSegment(tenant?.businessSegment ?? null, tenant?.profile?.nicheOther) : null;

    // `upsert` porque duas abas abrindo juntas não podem criar duas conversas.
    session = await prisma.onboardingSession.upsert({
      where: { tenantId },
      create: {
        tenantId,
        userId,
        niche,
        messages: {
          create: { tenantId, role: "assistant", content: welcome(user?.name ?? "", pain, niche, businessType), options: welcomeOptions(pain, niche) ?? undefined },
        },
      },
      update: {},
      select: { id: true, status: true },
    });
    await prefill(tenantId, niche, answers, businessType);
  }

  const [messages, profile, account, clinicorp] = await Promise.all([
    prisma.onboardingMessage.findMany({ where: { tenantId, sessionId: session.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    getProfile(tenantId),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { planKey: true } }),
    prisma.clinicorpIntegration.findUnique({ where: { tenantId }, select: { tenantId: true } }),
  ]);
  return { sessionId: session.id, messages: messages.map(toChatMessage), profile, agentLimit: planOf(account?.planKey).maxAgents, clinicorpConnected: Boolean(clinicorp), status: session.status };
}
