# Agentes no admin e MCP — Ações

- `src/app/(admin)/admin/agentes/actions.ts` expõe `loadCloneBlueprintAction`, `cloneAgentCustomAction` (via `cloneAgentWithSelection`, com rollback em caso de falha na ingestão RAG e registro em `AgentCloneRecord`) e `toggleDocumentReusableAction` (via `setDocumentReusability`), todas protegidas por `requireSuperadmin()` e registradas na auditoria.
- As rotas `/api/admin/agents/[id]/intelligence`, `/intelligence/nodes`, `/intelligence/node`, `/intelligence/search` e `/learning` exigem sessão autenticada com papel `SUPERADMIN`.
- O MCP oferece, conforme escopo, simulação e criação de propostas por `propose_change`. A interface de revisão usa o fluxo de `proposal-decision.ts` para decidir.
