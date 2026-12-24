# Agentes no admin e MCP — Domínio

- A clonagem personalizada (`AgentCloneRecord` e `Agent.clonedFromAgentId`) aplica barreira obrigatória no backend: jamais copia conversas, contatos, memórias, variáveis extraídas, aprendizados derivados de interações reais (`KnowledgeGap`), arquivos enviados (`fileUrl`), vozes gravadas pelo cliente, credenciais/tokens, grupos internos de WhatsApp, endereços/recessos, IDs Clinicorp ou templates Meta.
- Documentos da base nascem com `reusable: false` (fail-closed) e rastreiam `sourceKind`, `retrievalCount` e `lastRetrievedAt`; `TenantAction` rastreia `usageCount` e `lastUsedAt` em turnos reais (ignorando simulações/testes). Documentos vinculados a `KnowledgeGap` ou arquivos privados não podem ser promovidos para reutilizáveis.
- Só os dados que a pessoa marcou vão na cópia: lista vazia de dados a coletar significa nenhum. Título e texto dos documentos passam pela mesma troca do nome da empresa que as instruções.
- A atividade por mês conta todos os registros do banco (`activityDates`), e não só os que cabem no mapa. Abrir a tela de inteligência gera auditoria, mas não conta como mudança no agente (`auditWhere`).
- Os totais da tela contam tudo o que está no banco. O mapa carrega até 24 documentos, 24 dúvidas e 24 mudanças, e o resto vem por página ou pela busca. Toda lista paginada desempata a ordem por `id`, para não pular nem repetir itens.
- A ficha técnica soma o banco inteiro (`loadTechTotals`). Conexão só conta como ativa quando está conectada ou sincronizando.
- Em **O que aprendeu**, só entra correção aplicada, e dúvida descartada fica de fora.
- Pergunta de contato sai do servidor com `maskText` no mapa, no detalhe, na linha do tempo e no aprendizado.
- Visualizar aprendizados por empresa no mapa neural é estritamente de consulta (somente superadmin, com mascaramento LGPD) e nunca autoriza clonagem ou transferência para outra conta.
- Tokens MCP têm validade, revogação e escopos definidos pelo módulo. Uma proposta carrega o diff de persona e o estado de decisão.
