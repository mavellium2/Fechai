/**
 * Um turno da conversa de onboarding: grava o que o cliente disse, chama a IA,
 * executa as funções validadas e emite a ficha a cada campo gravado.
 */
import { logProtectedFailure } from "@/lib/protected-log";
import { prisma } from "@/lib/prisma";
import type { LlmMessage } from "@/modules/ai";
import { planOf } from "@/modules/billing/plans";
import { answerLabels, type Answers } from "@/modules/signup/questions";
import { fieldByKey, missingFields, type FieldKey, type ProfileView } from "@/modules/agent-profile/fields";
import { getProfile, setProfileField } from "@/modules/agent-profile/service";
import { askConfirm, askSeparations, buttons, foundIn, needQuestion, nextQuestion, outOfScriptMessage, planMessage, quickAnswer, usesClinicorp, type Say } from "./discovery";
import { completeOnboarding } from "./llm";
import { systemPrompt } from "./prompt";
import { toChatMessage, type ChatMessage } from "./session";
import { onboardingTools, runOnboardingTool, type ChatOptions, type ToolOutcome } from "./tools";
import { writtenButtons } from "./written-buttons";

export type TurnEvent =
  | { type: "profile.updated"; field: FieldKey; profile: ProfileView }
  | { type: "message"; message: ChatMessage }
  /** A IA errou o mesmo campo vezes demais: a tela abre o editor dele no chat. */
  | { type: "form_field"; field: FieldKey }
  | { type: "error"; message: string };

const MAX_ROUNDS = 6;
const MAX_REJECTIONS = 3;
const HISTORY = 20;

export const AI_DOWN = "Não consegui responder agora. Você pode preencher pela ficha ou tentar de novo em instantes.";

export async function runOnboardingTurn(
  input: { tenantId: string; sessionId: string; text: string },
  emit: (event: TurnEvent) => void,
): Promise<void> {
  const { tenantId, sessionId } = input;
  const [session, tenant] = await Promise.all([
    prisma.onboardingSession.findFirst({ where: { id: sessionId, tenantId }, select: { userId: true } }),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, planKey: true, signupAnswers: true } }),
  ]);
  if (!session || !tenant) return emit({ type: "error", message: "Conversa não encontrada." });
  const user = await prisma.user.findFirst({ where: { id: session.userId, tenantId }, select: { name: true } });

  await prisma.onboardingMessage.create({ data: { tenantId, sessionId, role: "user", content: input.text } });
  const recent = await prisma.onboardingMessage.findMany({
    where: { tenantId, sessionId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: HISTORY,
  });
  const asked = new Set(recent.flatMap((m) => (m.options as ChatOptions | null)?.field ?? []));
  // Só o texto: qualquer anotação sobre os botões a IA passa a imitar.
  const history: LlmMessage[] = recent.reverse().map((m) => ({ role: m.role, content: m.content }));

  const exchanged: LlmMessage[] = [];
  const log: { name: string; arguments: unknown; result: unknown }[] = [];
  const rejections = new Map<FieldKey, number>();
  let profile = await getProfile(tenantId);
  const { niche } = profile;
  let tokens = 0;
  let reply = "";
  let options: ChatOptions | null = null;

  const answers = (tenant.signupAnswers ?? {}) as Answers;
  const limit = planOf(tenant.planKey).maxAgents;
  const pains = answerLabels(niche, answers, "pains");
  const hadPlan = Boolean(profile.values.separations);
  const hadBusinessType = Boolean(profile.values.businessType) && !profile.unconfirmed.includes("businessType");
  const hadTasks = JSON.stringify(profile.values.tasks ?? null);
  let changed = false;
  /** Fala do sistema que substitui a da IA enquanto a necessidade não está fechada. */
  let outOfScript: string | undefined;
  const scripted = (): Say | null => {
    if (outOfScript) return outOfScriptMessage(outOfScript, niche);
    // "Outro": sabendo o que a empresa faz, a conversa passa para a necessidade.
    const knowsBusiness = Boolean(profile.values.businessType) && !profile.unconfirmed.includes("businessType");
    if (niche === "outro" && !hadBusinessType && knowsBusiness && !profile.values.tasks) {
      const need = needQuestion(pains?.split(", ")[0]);
      return { ...need, content: `Anotado.\n\n${need.content}` };
    }
    if (!hadPlan && profile.values.separations) return planMessage(profile, limit, usesClinicorp(answers, niche));
    const newTasks = JSON.stringify(profile.values.tasks ?? null) !== hadTasks;
    if (newTasks && !profile.values.separations) return askSeparations(profile);
    // Avançou e o próximo já veio do cadastro: confere em vez de perguntar do zero.
    const next = changed ? missingFields(profile.values, profile.unconfirmed, niche)[0] : undefined;
    if (!next || !profile.unconfirmed.includes(next.key)) return null;
    const confirm = askConfirm(next, profile.values[next.key], foundIn(profile, next.key));
    return { ...confirm, content: `Anotado.\n\n${confirm.content}` };
  };
  const send = async (content: string, buttons: ChatOptions | null) => {
    const saved = await prisma.onboardingMessage.create({
      data: {
        tenantId,
        sessionId,
        role: "assistant",
        content,
        options: buttons ?? undefined,
        toolCalls: log.length ? JSON.parse(JSON.stringify(log)) : undefined,
      },
    });
    emit({ type: "message", message: toChatMessage(saved) });
  };

  // Clique em botão não precisa de IA: o sistema grava e já faz a próxima pergunta.
  const lastOptions = history.length > 1 ? ((recent.at(-2)?.options ?? null) as ChatOptions | null) : null;
  const quick = !hadPlan || lastOptions?.field || lastOptions?.connect ? quickAnswer(input.text, lastOptions, answers, profile) : null;
  if (quick && "say" in quick) return send(quick.say.content, quick.say.options);
  if (quick) {
    const saved = await setProfileField(tenantId, { ...quick.save, origin: "chat", confirmed: true });
    if (saved.ok) {
      profile = saved.profile;
      changed = true;
      emit({ type: "profile.updated", field: saved.field.key, profile });
      let say = scripted();
      if (!say && lastOptions?.field) {
        const next = nextQuestion(profile);
        say = { ...next, content: `Anotado.\n\n${next.content}` };
      }
      if (say) return send(say.content, say.options);
    }
  }

  /** A pergunta de campo que a mensagem do cliente está respondendo. */
  const pending = lastOptions?.field;
  let reasked = false;

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const prompt = systemPrompt({
        businessName: tenant.name,
        userName: user?.name ?? "o responsável",
        pains,
        agentLimit: limit,
        profile,
        answering: changed ? undefined : pending,
      });
      // Na última rodada a IA fica sem funções, para não terminar sem resposta.
      const tools = round === MAX_ROUNDS - 1 ? [] : onboardingTools(niche);
      const result = await completeOnboarding([{ role: "system", content: prompt }, ...history, ...exchanged], tools);
      tokens += result.usage?.totalTokens ?? 0;

      if (!result.toolCalls.length) {
        reply = result.content.trim();
        break;
      }

      exchanged.push({ role: "assistant", content: result.content, toolCalls: result.toolCalls });
      let offered: { question: string; options: ChatOptions } | undefined;
      let refused = false;
      for (const call of result.toolCalls) {
        // Devolver a mesma pergunta sem ter gravado nada é barrado uma vez: a IA
        // precisa gravar a resposta, ou explicar por que ela não serve.
        const sameQuestion = call.name === "oferecer_opcoes" && Boolean(pending) && (call.arguments as { campo?: string }).campo === pending;
        const blocked: boolean = sameQuestion && !changed && !reasked;
        reasked ||= blocked;
        const outcome: ToolOutcome = blocked
          ? { result: { ok: false, erro: "Você já fez essa pergunta e o cliente respondeu. Grave a resposta com a função do campo (fora_das_opcoes: true se nenhuma opção disser o mesmo). Se for uma dúvida, responda antes de perguntar de novo." } }
          : await runOnboardingTool(tenantId, call, niche, asked);
        log.push({ name: call.name, arguments: call.arguments, result: outcome.result });
        exchanged.push({ role: "tool", toolCallId: call.id, content: JSON.stringify(outcome.result) });
        offered = outcome.offer ?? offered;
        outOfScript = outcome.result.ok ? (outcome.outOfScript ?? outOfScript) : outOfScript;
        if (!outcome.result.ok) refused = true;
        if (outcome.profile && outcome.field) {
          profile = outcome.profile;
          changed = true;
          rejections.delete(outcome.field);
          emit({ type: "profile.updated", field: outcome.field, profile });
        }
        if (outcome.rejected) {
          const count = (rejections.get(outcome.rejected) ?? 0) + 1;
          rejections.set(outcome.rejected, count);
          if (count === MAX_REJECTIONS) emit({ type: "form_field", field: outcome.rejected });
        }
      }
      if (outOfScript) break;
      // Pergunta com botões encerra o turno, a não ser que algo tenha sido
      // recusado junto: aí a IA precisa ler o erro antes de falar.
      if (offered && !refused) {
        reply = offered.question;
        options = offered.options;
        break;
      }
    }
  } catch {
    logProtectedFailure("[onboarding] turno falhou");
    // O que já foi gravado fica: a tela recebeu a ficha atualizada.
    return emit({ type: "error", message: AI_DOWN });
  } finally {
    if (tokens) {
      await prisma.onboardingSession.updateMany({ where: { id: sessionId, tenantId }, data: { llmTokens: { increment: tokens } } });
    }
  }

  const written = writtenButtons(reply, niche);
  const fromAi: Say = { content: written.content || "Anotado. Pode me contar mais?", options: options ?? written.options };

  // A IA perguntou por escrito: os botões vêm do sistema.
  const answeringField = pending ? fieldByKey(pending, niche) : null;
  const next = changed && profile.values.separations ? missingFields(profile.values, profile.unconfirmed, niche)[0] : undefined;
  if (!fromAi.options && next?.options) {
    const ack = fromAi.content.replace(/[^.!?\n]*\?\s*$/, "").trim();
    fromAi.content = `${ack || "Anotado."}\n\n${next.question}`;
    fromAi.options = buttons(next.key, next.kind === "multi", niche);
  } else if (!fromAi.options && !changed && answeringField?.options && fromAi.content.endsWith("?")) {
    fromAi.options = buttons(answeringField.key, answeringField.kind === "multi", niche);
  }

  const say = scripted() ?? fromAi;
  // Nada foi gravado e a pergunta voltou igual: dizer isso, para não parecer travado.
  const repeated = !changed && history.length > 1 && say.content === history.at(-2)!.content;
  const content = repeated
    ? `Não consegui encaixar “${input.text.slice(0, 80)}” na ficha. ${say.options ? "Qual destas chega mais perto?" : "Pode dizer de outro jeito?"}`
    : say.content;
  await send(content, say.options);
}
