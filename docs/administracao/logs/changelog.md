# Logs de auditoria — Histórico

## 2026-12-22 — Histórico de atividades em Configurações

A tela Logs virou a seção **Histórico de atividades** de [Configurações](../configuracoes/_index.md). `/admin/logs` redireciona para `/admin/configuracoes/historico` com os filtros da URL.

Os eventos passaram a ser agrupados por dia. **Bloquear IP** fica na linha só nas falhas ao entrar; nos demais acessos, está no detalhe.

## 2026-12-11 — Credenciais de execução e alertas

O deploy aplica os privilégios de `fechai_runtime` e verifica cada conexão. Falhas de gravação e de integridade acionam o webhook de auditoria. O worker confere a cadeia e a âncora diariamente. [Ativação e monitoração](integridade.md)

## 2026-12-10 — Verificação do papel de execução

O modo `--papel-execucao` confere as permissões do web e do worker na trilha, incluindo concessões por coluna e papéis assumíveis. [Verificação da credencial](integridade.md#conferir-a-credencial-de-execução)

## 2026-12-07 — Proteção da trilha no PostgreSQL

O SEG-09 adicionou gatilhos de proteção e selagem para ativação após a publicação do aplicativo compatível. O verificador read-only recalcula a cadeia dos novos eventos e confere uma âncora externa quando informada. [Ativação e verificação](integridade.md)

## 2026-12-07 — Reversão sem editar o evento original

A reversão e o evento que a registra passam a compartilhar uma transação. A tela, a ação do superadmin e a função de poda deixaram de oferecer exclusão de eventos. Os campos legados continuam disponíveis para consultas históricas.

## 2026-12-03 — Lead identificado nos eventos do CRM

Eventos como **Moveu um lead de etapa** mostravam só o identificador do registro, sem dizer quem era. A lista e o detalhe passam a mostrar o nome atual e o final do telefone, inclusive nos eventos antigos. A leitura é feita na hora, na tela restrita ao superadmin, e nada novo é gravado na trilha.

## 2026-12-02 — Retenção documentada

O guia técnico descreve a chamada explícita de `pruneAuditLogs()`, o prazo padrão e os registros preservados pela poda.

## 2026-11-23 — Guia por funcionalidade

Incluído o mapa de domínio, telas, consultas, ações e padrões desta área.
