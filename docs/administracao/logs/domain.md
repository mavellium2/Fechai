# Logs de auditoria — Domínio

- `AuditLog` registra evento, alvo, `before` e `after`. `AUDIT_EVENTS` define rótulo e possibilidade de desfazer.
- Uma reversão nova registra `admin.revert` com `revertsLogId` apontando para o evento original. O índice único admite uma reversão por evento. Os campos antigos de reversão continuam disponíveis para leitura do histórico.
- `LoginAttempt` mantém as tentativas de login e `BlockedIp` guarda decisões de bloqueio de autenticação.
