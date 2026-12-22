# ADR-008: adotar o `prisma migrate`

**Data:** 2026-12-22 · **Status:** proposto. O deploy continua com `prisma db push` até a etapa 5.2 do [plano](../plans/2026-12-22-manutencao-do-codigo.md), que exige aprovação.

## Contexto

O deploy roda `prisma db push` entre arquivos SQL manuais ([`apply-schema.sh`](../../deploy/apply-schema.sh)). O banco chega ao estado certo, mas não registra quais mudanças recebeu nem em que ordem. Além disso, o `db push` recusa índice único novo sem `--accept-data-loss`, o que obriga a manter um SQL à parte.

## Decisão

Passar para migrações versionadas, com este ponto de partida:

| Parte | Origem | Observação |
| --- | --- | --- |
| `0_init` | Gerada do `schema.prisma` | Tabelas, índices e relações |
| `1_auditoria` | SQL 007 e 008 | Gatilhos e funções que o schema não descreve |
| Privilégios | SQL 009 | Fica fora das migrações e roda depois de cada uma, porque a concessão vale por tabela |

Os SQL 002 a 006 preparam bancos antigos para o `db push`. Num banco vazio, o `0_init` já inclui o resultado deles.

Um banco existente adota as duas migrações com `prisma migrate resolve --applied`, que só grava o histórico e não executa SQL.

## Ensaio

[`ensaio-migracoes.sh`](../../scripts/ensaio-migracoes.sh) sobe um Postgres descartável, cria um banco como o deploy faz hoje e outro só com as migrações, adota as migrações no primeiro e compara a estrutura dos dois.

Resultado em 22/12/2026: estruturas iguais, com 97 tabelas, 404 índices, 3 gatilhos e 97 concessões. Sem o SQL 008, o ensaio reprova, como deveria.

**O que o ensaio não prova:** que o banco de produção está igual ao schema. Isso só aparece na cópia restaurada do backup, que ainda não foi usada.

## Antes da troca (5.2)

1. Restaurar um backup recente e comparar a estrutura com a do ensaio. Qualquer diferença vira uma migração ou é corrigida antes.
2. Criar `prisma/migrations` com as migrações acima, já no schema que estiver em produção.
3. Trocar `db push` por `migrate deploy` nos dois deploys e no CI.
4. Marcar as migrações iniciais como aplicadas em cada ambiente, com backup conferido.

## Consequências

- Toda mudança de schema passa a levar uma migração revisável no mesmo commit.
- Índice único novo deixa de precisar de `--accept-data-loss`; a limpeza de duplicados entra na própria migração.
- Uma migração que falha no meio bloqueia as próximas até ser resolvida. O procedimento precisa estar no guia de deploy antes da 5.2.
- Voltar ao modelo atual é possível: a tabela `_prisma_migrations` não interfere na estrutura das demais.
