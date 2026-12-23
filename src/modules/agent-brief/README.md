# agent-brief

Dados e roteiro do Fluxo B (criar agente). Contrato em `types.ts` (não alterar sem combinar com as outras peças). Guia: [Criar agente](../../../docs/plataforma/criar-agente/_index.md).

## Arquivos

- `types.ts`: contrato compartilhado (`AgentBrief`, `AgentBriefService`, `Question`, `Closing`).
- `service.ts`: `agentBriefService` (getBrief, saveAnswer, applicableQuestions, nextQuestion, activationBlockers, closing) e `copyBriefFrom`.
- `constants.ts`: atalhos, tarefas padrão por função (B3), itens da B6, gatilhos da B7, textos das perguntas e `suggestFunctionByPain`. Sem banco.
- `rules.ts`: tabela de perguntas por função e o que conta como respondido. Puro.
- `answers.ts`: validação estrita (Zod) da resposta de cada pergunta.
- `evaluate.ts`: bloqueios de ativação e fechamento. Puro.
- `context.ts`: lê agente, Perfil, ações ligadas e agenda, sempre por `tenantId`.
- `copy.ts`: copiar a ficha de outro agente da mesma conta.

## Não faz

- Não monta prompt (`agent-builder`), não conversa (`agent-assistant`), não confere WhatsApp.
- Não grava no Perfil: quando falta dado do negócio, o assistente grava pelo `business-profile`.
- Não registra texto de resposta em evento nem em log.
