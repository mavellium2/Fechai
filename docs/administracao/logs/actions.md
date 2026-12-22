# Logs de auditoria — Ações

- `recordChange` calcula o diff antes de gravar. `recordAudit` registra um evento avulso.
- `revertAuditEvent` exige superadmin, altera o alvo elegível e registra a reversão na mesma transação. Os eventos gravados permanecem na trilha. `blockIpAddress` e `unblockIpAddress` administram os bloqueios.
