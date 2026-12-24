# Módulo: agent-intelligence

## O que faz

Camada de leitura analítica e governança da inteligência dos agentes para o painel do SUPERADMIN (`/admin/agentes` e `/admin/agentes/[id]/inteligencia`). Monta o mapa neural interativo (itens, conexões, números do resumo, atividade por mês e aprendizado por empresa) a partir de dados reais do banco, com carregamento progressivo e separação explícita entre conhecimento reutilizável e dados exclusivos da empresa.

## Arquivos

- `types.ts` — Tipos puros e catálogo das 14 categorias cognitivas (sem import de Prisma; compartilhado com componentes client).
- `fleet.ts` — Leitura consolidada da frota de agentes, empresas destino, KPIs e histórico de clonagens (`AgentCloneRecord`) para `/admin/agentes`.
- `graph-builder.ts` — Funções puras que montam nós, arestas hierárquicas e cruzadas, métricas reais e timeline a partir do snapshot do agente.
- `graph-loader.ts` — Leitura do banco com `systemScope` (SUPERADMIN), sem credenciais e com as perguntas de contatos já mascaradas. `auditWhere` define quais registros contam como mudança no agente.
- `node-builders.ts` — Nós de documento, pergunta ensinada, dúvida, correção e auditoria, iguais no mapa inicial, nas páginas e na busca.
- `category-pages.ts` — Próximos itens de uma categoria, com contagem separada para cada lista que ela junta.
- `item-search.ts` — Busca no banco pelos itens que o mapa ainda não carregou.
- `node-detail.ts` — Detalhe completo sob demanda de um nó do mapa.
- `readable-values.ts` — Troca JSON gravado por texto legível.
- `company-learning.ts` — Visão de aprendizado por empresa (padrões, interações mascaradas, correções, consolidações e fronteira de isolamento).
- `learning-feed.ts` — Regras puras da lista de aprendizados: tipos, contagem e página.
- `document-governance.ts` — Classificação auditada de `KnowledgeDocument.reusable`, bloqueando documentos derivados de atendimento ou arquivos privados.
- `clone-policy.ts` / `clone-sanitizers.ts` / `clone-blueprint-categories.ts` / `clone-blueprint.ts` / `clone-service.ts` — Motor de clonagem personalizada e segura com seleção granular por categoria, detecção de dependências, sanitização obrigatória e barreira fail-closed no backend.
- `clone-selection.ts` — Regras puras da seleção (marcar categoria, documento, regra ou dado a coletar), usadas pela tela de cópia.

## Contratos expostos

```ts
loadAdminAgentHubData() -> AdminAgentHubData
loadAgentIntelligenceGraph(agentId, options?) -> AgentIntelligenceGraph | null
loadCategoryNodesPage(agentId, query) -> CategoryNodesPage | null
searchAgentItems(agentId, query) -> AgentItemSearch | null
loadNeuralNodeDetail(agentId, nodeId) -> NeuralNodeDetail | null
loadCompanyLearningView(agentId, tenantId?) -> CompanyLearningSnapshot | null
loadCompanyLearningPage(agentId, { tenantId, kind, offset }) -> CompanyLearningPage | null
setDocumentReusability(input) -> DocumentGovernanceResult
```

## O que NÃO faz

- Não executa turnos do agente nem chama LLMs.
- Não expõe credenciais, tokens criptografados, senhas ou dados pessoais não mascarados de contatos.
- Visualizar aprendizado de uma empresa aqui nunca concede autorização para clonar ou transferir dados privados para outra empresa.
