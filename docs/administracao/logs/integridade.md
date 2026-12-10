# Integridade da trilha no PostgreSQL

O SEG-09 protege `AuditLog` contra alterações, exclusões e truncamento. A única atualização aceita pelo gatilho é a desvinculação feita pela chave estrangeira após a exclusão da conta. O evento, inclusive os campos do selo, permanece na trilha.

Cada evento incluído após a ativação recebe uma sequência, o hash anterior e um selo SHA-256 do conteúdo. A sequência e o selo são gravados na mesma transação da inclusão. Os registros anteriores permanecem disponíveis como legados sem selo. O JSON da exportação de uma conta omite os campos da cadeia global.

## Ativação no ambiente

1. Faça a atualização de schema e gere o client Prisma para web e worker. Para uma instalação existente, execute `prisma/manual/005-audit-reversal.sql` e `prisma/manual/006-audit-integrity-columns.sql` antes do `db push`. O deploy e a preparação do laboratório incluem esse passo.
2. Termine a troca para a versão em que web e worker só acrescentam eventos. Verifique se instâncias antigas que ainda editam a trilha estão desligadas antes de ativar os gatilhos.
3. Com a credencial de migração, execute os dois scripts no banco do ambiente, nesta ordem:

   ```bash
   npx prisma db execute --file prisma/manual/007-audit-write-guard.sql --schema prisma/schema.prisma
   npx prisma db execute --file prisma/manual/008-audit-integrity-chain.sql --schema prisma/schema.prisma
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

O Compose do repositório usa `POSTGRES_USER` tanto para inicializar o banco quanto para conectar o web e o worker. Confira o ambiente efetivo e separe a credencial de execução antes de tratar a proteção como verificada. Use o comando de âncora em uma conferência separada.

## Restauração e guarda

Restaure em uma base vazia, preservando a ordem de schema inicial, dados e objetos pós-dados do backup. Preserve os campos do selo copiados. Confira se as funções e os gatilhos foram restaurados e valide a última âncora esperada antes de reabrir os escritores. A restauração em uma tabela com o gatilho de inclusão ativo recalcularia os selos durante a carga.

Antes de habilitar expurgo da auditoria, aprove a política do SEG-16 e trate os pontos de ancoragem do histórico preservado. Em caso de rollback do aplicativo, mantenha o controle no banco e suspenda as reversões em versões anteriores ao vínculo `revertsLogId`. [Política e restauração](../../plataforma/privacidade/eliminacao-titular.md)
