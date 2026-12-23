# Criar agente: telas, entradas e ativação

Telas do Fluxo B (`docs/SDD/roteiro-de-entrada.md`, fase 3). A conversa é do assistente (`agent-assistant`), a ficha e os bloqueios são do roteiro (`agent-brief`) e o prompt é do construtor (`agent-builder`). Esta parte cuida das entradas, da tela de criação, da ativação e de "Como este agente pensa".

## Entradas

| Entrada | De onde | O que acontece |
| --- | --- | --- |
| Primeiro agente | `/primeiro-agente` | Obtém o agente principal desligado (`resolveFirstAgent`) e abre o chat com `flow: { mode: "agent_flow", entry: "primeiro" }`. Mantém Testar, Conectar e Ativar da sessão de cadastro. |
| Novo agente | Botão "Criar agente" em `/agentes` | `startNewAgentAction` cria um rascunho (nome provisório "Novo agente", desligado, limite do plano) e leva a `/agentes/<id>/criar?entrada=novo`. Conta sem agente ativado nem rascunho entra por `primeiro`. |
| Copiar | "Copiar e ajustar" no menu do agente (lista e cabeçalho) | `startCopyAgentAction` cria o rascunho (sem nome nem público do original) e leva a `/agentes/<novoId>/criar?entrada=copia&de=<id>`. O assistente chama `copyBriefFrom`. |
| Continuar | Lista "Rascunhos" em `/agentes` | `/agentes/<id>/criar`; a entrada sai do que a conta já tem. O chat retoma na pergunta em que parou. |

Só `agentes:configurar` (dono e administrador) cria agentes. A origem da cópia só vale se for da conta.

## Tela de criação

`/agentes/[id]/criar`: duas colunas.

- Chat do assistente (`AssistantPanel` inline, com `flow`).
- "Seu agente": a ficha em blocos (função, público e número, tarefas, agenda, preço, perguntas, equipe, horário, conhecimento, nome e tom), cada um feito, a confirmar, pulado ou ainda não respondido. Clicar num item manda "Quero mudar…" ao chat. A barra de progresso conta blocos tratados (feito ou pulado), não perguntas.
- Aviso de impacto: o texto sob a ficha lembra que dados do negócio valem para todos os agentes; o cartão do assistente lista os afetados (`affectedAgents`).
- Agente já ativado: a tela redireciona para `/agentes/<id>`.

## Fechamento e ativação

`ActivationPanel`: três listas de `agentBriefService.closing` (Ele já faz, Ele não faz, Falta configurar com "Responder agora"), o teste final (a conversa de teste existente, `Sandbox`, com três situações sugeridas) e o botão **Ativar**.

Ativar fica bloqueado com o motivo escrito quando `activationBlockers` não está vazio ou não há WhatsApp conectado. A partir do segundo agente, o dono clica "Usar o número já conectado". "Conectar depois" guarda o rascunho e volta a `/agentes`.

`activateAgentById(tenantId, agentId)` (`src/modules/first-agent/activate.ts`):

- confere os bloqueios e pergunta ao provedor se o número está conectado;
- remonta o prompt se preciso (`rebuildIfNeeded`);
- é idempotente (agente já ligado não é religado nem auditado de novo);
- audita `agent.updated` e grava `completedAt` na ficha, para um agente desligado depois não voltar à lista de rascunhos;
- só no primeiro agente: avança a `OnboardingSession` para `ativo`, marca `onboardingCompleted` e avisa a Mavellium.

Rascunho = agente não arquivado, desligado, com ficha sem `completedAt` (`first-agent/drafts.ts`).

## Como este agente pensa

`/agentes/[id]/pensa`, somente leitura. Resumo em linguagem comum, botão "Ver instruções completas" (texto sem edição) e lista de versões. "Voltar a esta versão" pede confirmação e cria uma versão nova copiando a escolhida. Link no menu do agente (cabeçalho e lista). Alertas da construtora e a revisão da base do nicho não aparecem ao dono.

## Arquivos

`src/modules/first-agent/`: `activate.ts`, `channels.ts`, `create.ts`, `create-context.ts`, `drafts.ts`, `entry.ts`, `gate.ts`, `brief-panel.ts`, `think.ts`, `think-data.ts`. Telas em `src/app/(dashboard)/agentes/` (`criar-actions.ts`, `CopyAgentButton.tsx`, `[id]/criar/`, `[id]/pensa/`). Testes: `tests/primeiro-agente-ativacao.test.ts`, `tests/agente-fluxo-entradas.test.ts`, `tests/agente-fluxo-permissao.test.ts`.
