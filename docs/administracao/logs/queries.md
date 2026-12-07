# Logs de auditoria — Consultas

- `listAuditLogs(filters)` pagina por cursor, com 50 linhas por página. `getAuditLog(id)` abre o detalhe e `auditFilterOptions()` alimenta os filtros.
- Lista e detalhe resolvem as marcas de desfazimento pela reversão vinculada ou pelo registro legado. O filtro de eventos ainda reversíveis aplica essa regra no banco antes da paginação.
- Para eventos com alvo `Lead` e sem `targetLabel`, `listAuditLogs` faz uma consulta única por página, com um ramo `tenantId` + ids por conta, e devolve `leadLabel`. O nome não é copiado para o `AuditLog`.
- `ipSummaryFor(ip)` carrega o histórico apresentado no diálogo de bloqueio.
