# Agentes no admin e MCP — Consultas

- `src/modules/agent-intelligence/` concentra `loadAdminAgentHubData` (frota, destinos e histórico), `buildCloneBlueprint` (inspeção pré-clonagem com bloqueios reais), `loadAgentIntelligenceGraph` (snapshot e grafo neural das 14 categorias), `loadCategoryNodesPage` (próximos itens de uma parte), `searchAgentItems` (busca em documentos, perguntas ensinadas, dúvidas e correções, com até 30 de cada), `loadNeuralNodeDetail` (detalhe sob demanda) `loadCompanyLearningPage` (próxima página de aprendizados) e `loadCompanyLearningView` (aprendizados por empresa e genealogia com mascaramento LGPD).
- `listAllProposals` (`agent-mcp/proposal-list.ts`) traz, só para o superadmin, todas as propostas que esperam decisão e as 50 últimas encerradas. Pendente fora do prazo conta como vencida.
- No MCP, `read.ts` monta a leitura de configuração dentro do escopo, `get_proposal` devolve a situação da proposta e `tools.ts` reúne contratos e disponibilidade por escopo.
