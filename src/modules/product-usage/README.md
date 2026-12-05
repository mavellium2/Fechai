# Uso e resultados do cliente

Tela da Mavellium em `/admin/clientes/[tenantId]?secao=fechai`.

- Telas abertas: `UsageHit`, uma linha por pessoa, tela e hora (`/api/usage`, chamado pelo painel). Não guarda conteúdo. Personificação e superadmin não contam. Só há dado a partir da publicação desta versão.
- Ações: auditoria, mensagens enviadas pelo painel e movimentações do CRM, que já existiam.
- Resultados: `computePeriodReport`, as mesmas regras de `/relatorios`.
