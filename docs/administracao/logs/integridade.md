# Integridade da trilha no PostgreSQL

O SEG-09 protege `AuditLog` contra alterações, exclusões e truncamento. A única atualização aceita pelo gatilho é a desvinculação feita pela chave estrangeira após a exclusão da conta. O evento, inclusive os campos do selo, permanece na trilha.

Cada evento incluído após a ativação recebe uma sequência, o hash anterior e um selo SHA-256 do conteúdo. A sequência e o selo são gravados na mesma transação da inclusão. Os registros anteriores permanecem disponíveis como legados sem selo. O JSON da exportação de uma conta omite os campos da cadeia global.

## Ativação no ambiente

1. Faça a atualização de schema e gere o client Prisma para web e worker. Para uma instalação existente, execute `prisma/manual/005-audit-reversal.sql` e `prisma/manual/006-audit-integrity-columns.sql` antes do `db push`. O deploy e a preparação do laboratório incluem esse passo.
2. Prepare `fechai_runtime` com senha própria e configure o canal de alertas. Durante a primeira troca, suspenda reversões e exclusões de logs em versões antigas. Os gatilhos passam a recusar essas operações assim que são instalados. [Preparação do login](../../../README.docker.md#primeira-subida)
3. O deploy com `DEPLOY_DB_PUSH=1` e o laboratório online aplicam os scripts abaixo após o schema. Em uma instalação manual, use a credencial de migração e siga a mesma ordem.

   ```bash
   npx prisma db execute --file prisma/manual/007-audit-write-guard.sql --schema prisma/schema.prisma
   npx prisma db execute --file prisma/manual/008-audit-integrity-chain.sql --schema prisma/schema.prisma
   npx prisma db execute --file prisma/manual/009-runtime-privileges.sql --schema prisma/schema.prisma
   ```

4. Mantenha a credencial web e worker como papel de execução separado do dono das tabelas e do papel de migração. Para `AuditLog`, o aplicativo usa `SELECT` e `INSERT`. Revise permissões efetivas de `UPDATE` (inclusive por coluna), `DELETE`, `TRUNCATE` e herança de papéis. O papel de execução também precisa ficar sem privilégios de DDL e de alteração de `session_replication_role`. O dono da tabela ou superusuário continua capaz de administrar os gatilhos.
5. Verifique um evento novo em homologação e registre a primeira âncora fora do banco, em local de acesso controlado. Valide também a desvinculação de uma conta sintética e a recusa de alteração com a credencial real de execução.

## Verificar e registrar a âncora

Com `DATABASE_URL` do ambiente a conferir, use a consulta somente leitura:

```bash
npx tsx scripts/verifica-integridade-auditoria.ts
npx tsx scripts/verifica-integridade-auditoria.ts --ancora "$AUDIT_ANCHOR"
```

Use como `AUDIT_ANCHOR` o valor `SEQUENCIA:HASH` do campo `ancora` de uma verificação confiável. A âncora anterior continua válida após novas inclusões. Guarde o resultado com data e ambiente fora do PostgreSQL e compare com a última âncora antes de registrar uma nova.

O verificador recalcula os selos, confere as posições, os vínculos entre eventos, a âncora fornecida e os três gatilhos. Sai com código `0` se a trilha selada estiver íntegra, `1` se detectar inconsistências e `2` em erro de uso, conexão ou instalação. Use os códigos na monitoração do ambiente. As saídas contêm contagens e hashes. Perder eventos no final da cadeia pode deixar uma cadeia internamente válida. A comparação com a âncora externa é o que detecta a perda de um trecho já conferido.

## Conferir a credencial de execução

Use a `DATABASE_URL` do próprio web ou worker em cada verificação. Conecte diretamente com a credencial de execução, sem assumir o papel a partir de uma sessão administrativa. Este modo do comando consulta somente o catálogo do PostgreSQL 16 ou posterior.

```bash
npx tsx scripts/verifica-integridade-auditoria.ts --papel-execucao
```

O JSON confirma leitura e inserção e indica permissões para alterar linhas, excluir, truncar, mexer nas proteções ou ignorar gatilhos. A conferência abrange permissões herdadas, `UPDATE` por coluna, papéis alcançáveis com `SET ROLE`, proprietários dos objetos da trilha e o parâmetro `session_replication_role`. Saída `0` indica os privilégios exigidos. Saída `1` indica ao menos uma divergência. Erro de configuração ou de conexão retorna `2`. O resultado pode ser guardado sem copiar dados da trilha. [Verificação de privilégios do PostgreSQL](https://www.postgresql.org/docs/16/functions-info.html#FUNCTIONS-INFO-ACCESS-TABLE)

O Compose reserva `POSTGRES_USER` para o banco e o serviço de migração `schema`. O papel `fechai_runtime` precisa de leitura e inclusão em `AuditLog` e de leitura e escrita nas demais tabelas do Fechai. O script 009 confere o papel e concede permissões nas tabelas do mesmo proprietário no schema público da base dedicada. O deploy executa a verificação antes de subir cada versão web e worker. Use o comando de âncora em uma conferência separada.

## Monitoração

Configure `AUDIT_ALERT_WEBHOOK_URL` com o destino HTTPS da equipe. O Fechai encaminha mensagens fixas quando a gravação falha, há divergência de permissões ou integridade, ou a verificação fica indisponível. O processo limita o mesmo alerta a um envio por cinco minutos e permite nova tentativa em um minuto após falha do canal. Os logs locais registram a indisponibilidade.

O worker de produção confere a credencial e a trilha diariamente às 05:00 UTC. A fila guarda apenas contagens. Atualize `AUDIT_ANCHOR` com uma âncora previamente validada e conservada fora do banco, depois de comparar a nova leitura com a anterior. Uma âncora inválida reprova a verificação. Confirme em homologação que o canal recebe os alertas e que os eventos posteriores preservam a âncora confiável.

## Restauração e guarda

Restaure em uma base vazia, preservando a ordem de schema inicial, dados e objetos pós-dados do backup. Preserve os campos do selo copiados. Confira se as funções e os gatilhos foram restaurados e valide a última âncora esperada antes de reabrir os escritores. A restauração em uma tabela com o gatilho de inclusão ativo recalcularia os selos durante a carga.

Antes de habilitar expurgo da auditoria, aprove a política do SEG-16 e trate os pontos de ancoragem do histórico preservado. Em caso de rollback do aplicativo, mantenha o controle no banco e suspenda as reversões em versões anteriores ao vínculo `revertsLogId`. [Política e restauração](../../plataforma/privacidade/eliminacao-titular.md)
