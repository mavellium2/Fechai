/**
 * Mesma cadeia de modelos do atendimento e do onboarding (sem pôr credencial em
 * quarentena: configuração não pode deixar o atendimento sem chave). Sem cota do
 * plano nesta fase: só o registro de custo do provedor que a camada de IA já faz.
 */
export { completeOnboarding as completeAssistant } from "@/modules/onboarding-chat/llm";
