# Agentes — Server Actions

As actions de `src/app/(dashboard)/agentes/` (`actions.ts`, `voice-actions.ts`, `schedule-actions.ts`, `automation-actions.ts` e `knowledge-actions.ts`) derivam o tenant da sessão. Operações sobre um agente verificam a posse com `requireAgent`; criação, duplicação e importação verificam a capacidade do plano.

| Função | Efeito e validação |
|---|---|
| `createAgentAction(prev, formData)`, `duplicateAgent(agentId)`, `importAgentAction(prev, formData)` | Criam agente conforme o plano. Importação valida o pacote. |
| `renameAgent(agentId, name)`, `setAgentEnabled(agentId, enabled)`, `setPrimaryAgent(agentId)`, `deleteAgent(agentId)` | Gerenciam identificação, estado e agente principal. A exclusão verifica quantos agentes restam. |
| `savePersona(prev, formData)`, `saveRules(prev, formData)`, `saveAgentVariables(agentId, definitions)` | Validam e gravam persona, regras e definições de variáveis. |
| `setActionEnabled(agentId, key, enabled)` | Verifica catálogo e teto das ações por agente ao ligar uma habilidade. |
| `saveAgentRecess(agentId, revision, id, change)` | Exige `agentes:configurar` via `requireAgent`. Cria com id nulo, edita ou cancela por id. Confere datas, sobreposição e revisão, preserva os registros anteriores e revalida a página do agente. |
| `saveScheduleConfigAction`, `saveFollowUpConfigAction`, `saveHandoffConfigAction` | Recebem `prev` e `FormData`, validam a configuração e persistem na ação correspondente. |
| `setAgentBehavior`, `setAgentVoiceStyle`, `saveVoicePrompt`, `saveSpeechBlocklist` | Atualizam comportamento e regras de fala. |
| `saveAgentVoice`, `setAgentCatalogVoice`, `previewCatalogVoice`, `deleteAgentVoice` | Gerenciam voz gravada, voz de catálogo e prévia. |

`GET /api/agents/[id]/export` exporta o pacote do agente. O endpoint `/api/sandbox` é a entrada do teste. As operações de documentos estão em [Base de conhecimento](../base-de-conhecimento/actions.md).

[Actions](../../../src/app/(dashboard)/agentes/actions.ts) · [Pacotes de agente](../../../src/modules/agent-engine/agent-package.ts) · [Sandbox](../../../src/app/api/sandbox/route.ts)

- `saveHandoffConfigAction` valida o formulário com `handoffConfigSchema` (`crm/handoff-form.ts`, o mesmo usado nos testes) e grava `TenantAction.config`, inclusive `whileWaiting`. Sem o campo, a IA continua respondendo.
- `loadBirthdayTemplatesAction` e `saveBirthdayReminderAction` em `birthday-actions.ts` exigem `agentes:configurar`, agente da conta e CRM ativo. A listagem usa a Meta da unidade principal. Ao trocar o modelo ou ativar o envio, o salvamento confere a aprovação e compara o conteúdo com o que a pessoa escolheu. Para ligar o envio com modelo da Meta, a action exige confirmação de autorização dos contatos e salva a configuração em `Agent.birthdayReminderConfig`.
- `birthdayReminderConfigSchema` valida o dia relativo ao aniversário, o horário local, o texto, a descrição do desconto e o conteúdo associado a cada variável da Meta. Configurações anteriores assumem o próprio dia, 09:00 e desconto vazio ao serem lidas.
