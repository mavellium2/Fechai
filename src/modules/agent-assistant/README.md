# Assistente de configuração do agente

Chat por agente em que o dono descreve o que quer e o assistente propõe uma mudança com antes e depois. Nada muda no agente até o toque em **Aplicar**. Desenho: [SDD](../../../docs/SDD/assistente-de-agente.md).

## Arquivos

| Arquivo | Papel |
| --- | --- |
| `types.ts` | Contrato: `Capability`, `CapabilityKey`, `Actor`, `ChangeView`, `AssistantService`. Mudança nele precisa ser compatível. |
| `catalog.ts` | Lista única das funções (`CATALOG`). Função nova entra aqui junto com a tela manual. |
| `capabilities/*` | Uma função por arquivo: `persona`, `follow_up`, `handoff_human`, `audio`, `agent_enabled`, `schedule`, `business_info`. |
| `service.ts` | Propor, aplicar, desfazer, recusar e registrar pedido (`AssistantChange`, `AssistantRequest`). |
| `hash.ts` | Impressão digital do estado, para detectar edição à mão entre proposta e aplicação. |
| `chat/turn.ts` | Um turno: grava a fala, chama o modelo, executa as funções e grava a resposta. |
| `chat/prompt.ts`, `chat/tools.ts`, `chat/llm.ts` | Prompt, funções do modelo (`consultar`, `propor`, `registrar_pedido`) e a cadeia de modelos. |
| `chat/history.ts` | Histórico (`AssistantMessage`) e limite diário por agente. Com `actor.conversationId`, lê e grava só aquela conversa. |
| `chat/conversations.ts` | Várias conversas por agente no "Ajustar conversando" (`AssistantConversation`): listar, criar, apagar. Mensagens antigas sem conversa viram "Conversa anterior" na primeira leitura. O fluxo de criar agente não usa conversas (histórico único). |
| `chat/first-agent.ts`, `chat/first-agent-data.ts` | Descoberta do cliente (Perfil) como dado do prompt; `AssistantMode`. |
| `flow/*` | Modo `agent_flow` (Fluxo B). Ver abaixo. |
| `capabilities/reminder.ts` | `reminder`: lembrete de um dia antes (mesmo núcleo do lembrete da agenda). |

## Funções do catálogo

Cada uma tem `read`, `preview` (puro), `write`, `summarize`, `schema` estrito (Zod, `.strict()`), `limits` e `permission: "agentes:configurar"`. O `write` chama o mesmo núcleo da tela.

| Chave | Mexe em | Núcleo usado |
| --- | --- | --- |
| `persona` | `Agent.personaDraft` e `systemPrompt` | `applyPersonaAnswers`. Prompt editado à mão (diferente da versão vigente do construtor, ou do composto pela persona) exige confirmação no cartão, que mostra o prompt atual (`overwritesHandEdit`). |
| `follow_up` | `TenantAction` `follow_up` | `saveFollowUpConfig`, `setActionEnabledCore` |
| `handoff_human` | `TenantAction` `handoff_human` (inclui `groupReason`, o motivo; o grupo de aviso é escolhido pelo dono) | `saveHandoffConfig`, `setActionEnabledCore` |
| `reminder` | `reminders`/`reminderEnabled` da config de `schedule_meeting` (lembrete de um dia antes) | `getScheduleConfig`/`saveScheduleConfig` |
| `audio`, `agent_enabled` | colunas do `Agent` | `setAgentBehaviorCore`, `setAgentEnabledCore` |
| `schedule` | Horário da empresa → Perfil (`businessHours`); duração, antecedência e liga/desliga → `TenantAction` `schedule_meeting` do agente | `saveBusinessFacts`, `getScheduleConfig`/`saveScheduleConfig`, `validateWeeklyAvailability`, `setActionEnabledCore`. Não toca em lembretes. |
| `business_info` | Endereço, serviços (centavos), pagamento e convênios → Perfil da conta; regra de preço → ficha (`canQuotePrice`) | `getBusinessFacts`/`saveBusinessFacts` (`business-profile`), `setProfileField` |

### Escopo da conta (Perfil)

`business_info` e o horário de `schedule` valem para a empresa, não para um agente (regra "Onde fica cada informação" do [roteiro de entrada](../../../docs/SDD/roteiro-de-entrada.md)). Por isso têm `scope: "account"` e `impact` no `Capability`; o `service.ts` preenche `ChangeView.scope` e `affectedAgents` (nomes de `agentsReadingProfile`), e o cartão do `AssistantPanel` avisa "Isso muda para todos os agentes da conta: A, B" quando há mais de um. O modelo recebe o mesmo texto em `aviso` na resposta de `propor`. `schedule` só lista agentes se o horário mudou.

- **`business_info`**: `read` = `getBusinessFacts(tenantId)` + regra de preço da ficha. Se o Perfil está vazio e o agente tem a config antiga (`TenantAction` `business_info`), o `read` mostra a antiga (para o "antes" ficar certo); o `write` então leva tudo ao Perfil. O `write` manda ao Perfil só o que difere do Perfil (`origem: "assistente"`) e grava `canQuotePrice` com `setProfileField` (`confirmed: true`, o Aplicar do dono). **Não escreve mais** `persona.offer` nem a `TenantAction` `business_info`; o bloco antigo em `business-info-text.ts` fica só para leitura e para o motor limpar o que já existe. A trilha da mudança é a do Perfil (`AgentProfileChange`) mais `agent.assistant_applied`.
- **`schedule`**: o estado continua `{ enabled, hours, durationMinutes, minNoticeHours }`. O `write` distribui: `hours` → Perfil, na forma de uma faixa por dia (do primeiro início ao último fim; 24:00 vira 23:59; pausas não existem no Perfil); e a mesma grade (com pausas, `workdays`, `startTime`, `endTime`) vai para a config de `schedule_meeting` do agente, porque a agenda lê dali. Resto (duração, antecedência, liga/desliga) só do agente. O `read` mostra o horário do Perfil; se o expediente da agenda do agente é o mesmo (a menos de pausas), mostra a grade do agente, para desfazer restaurar os dois. Limites: o Perfil não aceita fechar todos os dias (erro claro antes de tocar na agenda); a agenda dos outros agentes não é alterada (cada um tem a sua grade).

## Modo `agent_flow` (entrevistadora do Fluxo B)

`runAssistantTurn(actor, texto, deps, { mode: "agent_flow", entry })`. `first_agent` segue aceito como apelido de `entry: "primeiro"`. As Server Actions (`assistant-actions.ts`) recebem `flow?: FlowInput` (ou `"first_agent"`) em `sendAssistantMessage` e `loadAssistantHistory`; `copyFromAgentId` só vale para agente da própria conta.

| Arquivo | Papel |
| --- | --- |
| `flow/greeting.ts` | `ensureFlowGreeting(actor, entry, copyFromAgentId?)`: saudação fixa das três entradas, só com histórico vazio. Cópia chama `copyBriefFrom`. |
| `flow/prompt.ts`, `flow/snapshot.ts` | Pergunta da vez (`nextQuestion`), ficha e descoberta como DADO, regras da conversa. |
| `flow/tools.ts` | `responder_pergunta`, `pular`, `voltar`, `propor_automatica`, `corrigir`, `testar_outra`. |
| `flow/automatic.ts` | Cartões de lembrete (`reminder`) e retomada (`follow_up`): padrões da SPEC (um dia antes; 2º e 5º dia; dentro do horário de atendimento). Nunca ligam sozinhos. |
| `flow/quick-test.ts`, `flow/sandbox.ts` | `quickTest(actor, deps)`: situação da tabela da SPEC por função, rodada em `runAgentTurn` com `isTest`, `dryRunScheduling`, `skipEnabledCheck`, `skipUsageCheck`, telefone `sandbox:<agente>:assistente`. Não existe envio nesse caminho. |
| `flow/corrections.ts` | Regras confirmadas no "Corrigir". |
| `flow/closing.ts` | Fechamento: "Ele já faz / Ele não faz / Falta configurar", de `agentBriefService.closing`. |
| `flow/turn-hooks.ts` | Fim do turno: `rebuildPrompt` (após B5, ou B3 sem B5, e no fim), teste rápido, fechamento. Falha nunca derruba o turno. |
| `flow/deps.ts` | Única ligação com `agent-brief`, `agent-builder`, Perfil e sandbox. |
| `flow/words.ts` | Palavras internas, `{produto}` (`productName()` em `src/lib/product-name.ts`, env `PRODUCT_NAME`), pedido para ignorar regras, "sim". |

Decisões:

- **"Sim" é checado no servidor.** Resposta deduzida pela IA (`deduzida: true`) só grava com `confirmado: true` E uma fala do dono que seja uma confirmação curta. Resposta direta grava na hora; "desfazer" é `voltar`.
- **Perfil x agente.** A ficha guarda o que é do agente. B5 sem valor no Perfil: a ferramenta avisa e o modelo propõe `business_info` (Perfil). B7 e B10 viram cartão (`handoff_human`, `persona`); B8 e B3 vão para a ficha.
- **"Agora não" na dor principal.** Sem campo novo: o fechamento (só na entrada `primeiro`) confere o estado real da mensagem da função sugerida pela dor (`reminder` ou `follow_up`) e, se estiver desligada, escreve "A tarefa que resolve {dor} está desligada."
- **Correções do teste.** O contrato da ficha não tem `corrections`. A regra confirmada vira uma mensagem do assistente "Regra anotada: ..." (`CORRECTION_MARKER`); `listCorrections(tenantId, agentId)` as lê e `flow/deps.ts` as passa a `buildAgentPrompt(..., { corrections })`.
- **Pedido para ignorar regras.** Não chama o modelo, não altera nada, responde `BYPASS_REPLY` e registra alerta por `logProtectedFailure` sem o texto.
- **Lembrete (`reminder`).** Mexe só no lembrete de um dia antes da lista `reminders` da ação `schedule_meeting` (liga `reminderEnabled`, `sendTime`, texto). `requires`: a agenda do agente precisa estar ligada, senão "precisa da agenda" (conectar ou cadastrar horários). Aplicar persona/regras chama `rebuildIfNeeded` na action.

## Regras que não podem quebrar

- A IA nunca grava. Propor cria só a linha `AssistantChange`; quem muda o agente é `capability.write`, pelo botão.
- Conta, agente e usuário vêm da sessão (`Actor`), nunca de argumento do modelo. Toda consulta e gravação leva `tenantId` e `agentId`.
- A mudança altera só o campo pedido. Nunca reaplica a ficha inteira do onboarding.
- Ligar envio automático ao contato (`sendsToContacts`) exige confirmação explícita. No primeiro agente, follow-up e lembretes ficam desligados.
- O grupo de aviso da equipe é escolhido pelo dono; o assistente nunca inventa `groupId`.
- Dinheiro em centavos; formate com `formatBRL()`.
- Conteúdo de fora (persona, descoberta, documentos) vai ao prompt como DADO, em tag, e nunca como instrução.
- Se o hash do estado muda entre proposta e aplicação, a proposta fica `stale`. Aplicar e desfazer auditam.

## Tabelas

- `AssistantChange`: proposta com `capabilityKey`, `before`, `after`, `baseHash`, `status` (`pending`, `applied`, `rejected`, `expired`, `stale`, `undone`) e `expiresAt` (30 min).
- `AssistantMessage`: histórico do chat por agente (`role` `user` ou `assistant`, `changeId` opcional). Limite diário de mensagens do cliente em `history.ts`.
- `AssistantRequest`: pedidos que o catálogo não atende, para o roadmap. Sem prazo prometido.

## Auditoria

- `agent.assistant_applied` e `agent.assistant_undone`: gravados por `service.ts` ao aplicar e desfazer.
- Cada `write` também grava o evento do núcleo que usa (`agent.updated`, `agent.persona_updated`, `agent.action_toggled`...), com `meta: { via: "assistant", capability, userId }`.

## Testes

`tests/agent-assistant-*.test.ts`: catálogo, serviço, chat, `primeiro-agente` (agenda e informações do negócio) e `fluxo` (modo `agent_flow`).
