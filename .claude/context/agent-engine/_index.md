# Agent-engine

Turno do agente de IA: monta o prompt (persona + agenda + variáveis + RAG +
regras), roda o loop de tools e grava a resposta.

| Área | Fonte |
| --- | --- |
| Turno | `orchestrator.ts` (`runAgentTurn`), `turn-context.ts`, `turn-prompt.ts`, `tool-loop.ts`, `model-chain.ts` |
| Tools | `tools.ts`, `scheduling-tools.ts`; catálogo em `actions.ts` |
| Conversa | `crm/conversation.ts`, `summary.ts`, `crm/variables.ts` |
| Prompt | `persona.ts`, `time-context.ts`, `injection-guard.ts`, `unanswered-rule.ts` |
| Handoff | `crm/handoff.ts` |
| Actions (UI) | `src/app/(dashboard)/agentes/actions.ts`, `conversas/actions.ts` |

[Domínio](domain.md) · [Actions](actions.md) · [Queries](queries.md) ·
[Padrões](patterns.md) · [Histórico](changelog.md).

Antes de usar:
- Leia `src/modules/agent-engine/README.md`.
- Config de ação mora em `TenantAction.config` com `parse*` que nunca lança.
- Datas relativas: `time-context.ts`; nunca copiar "hoje/amanhã" do histórico.
- Texto do contato nunca entra no system prompt.
- Handoff avisa o grupo, nunca adiciona o lead.
