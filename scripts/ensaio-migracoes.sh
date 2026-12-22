#!/usr/bin/env bash
# Ensaio do `prisma migrate` (ADR-008). Não lê nem altera nenhuma base real: sobe
# um Postgres descartável, cria um banco como o deploy faz hoje e outro só com as
# migrações, e compara os dois.
#
#   bash scripts/ensaio-migracoes.sh            # precisa de Docker e Node 22
set -Eeuo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

NAME="fechai-ensaio-migracoes-$$"
WORK="node_modules/.cache/ensaio-migracoes-$$"
cleanup() { docker rm -f "${NAME}" >/dev/null 2>&1 || true; rm -rf "${WORK}"; }
trap cleanup EXIT

docker run -d --rm --name "${NAME}" -e POSTGRES_PASSWORD=ensaio -p 127.0.0.1::5432 pgvector/pgvector:pg16 >/dev/null
PORT="$(docker port "${NAME}" 5432/tcp | head -n 1 | sed 's/.*://')"
psql_in() { docker exec -i "${NAME}" psql -X -q -v ON_ERROR_STOP=1 -U postgres "$@"; }
# A imagem reinicia o servidor uma vez ao criar o cluster: espera a porta TCP.
for _ in $(seq 60); do docker exec "${NAME}" pg_isready -q -h 127.0.0.1 -U postgres && break; sleep 1; done

psql_in -c "CREATE ROLE fechai_runtime LOGIN PASSWORD 'ensaio'"
for db in hoje migracoes; do psql_in -c "CREATE DATABASE ${db}"; done
url() { echo "postgresql://postgres:ensaio@127.0.0.1:${PORT}/$1?schema=public"; }
sql_file() { psql_in -d "$1" < "$2" >/dev/null; }

echo "==> Banco como o deploy cria hoje (apply-schema.sh)"
for file in 002-broadcast-retry-index 003-crm-tenant-id-unique 004-unidades 005-audit-reversal 006-audit-integrity-columns; do
  sql_file hoje "prisma/manual/${file}.sql"
done
DATABASE_URL="$(url hoje)" npx prisma db push --skip-generate >/dev/null
for file in 007-audit-write-guard 008-audit-integrity-chain 009-runtime-privileges; do
  sql_file hoje "prisma/manual/${file}.sql"
done

echo "==> Migrações geradas a partir do schema"
mkdir -p "${WORK}/migrations/0_init" "${WORK}/migrations/1_auditoria"
cp prisma/schema.prisma "${WORK}/schema.prisma"
printf 'provider = "postgresql"\n' > "${WORK}/migrations/migration_lock.toml"
npx prisma migrate diff --from-empty --to-schema-datamodel "${WORK}/schema.prisma" --script > "${WORK}/migrations/0_init/migration.sql"
cat prisma/manual/007-audit-write-guard.sql prisma/manual/008-audit-integrity-chain.sql > "${WORK}/migrations/1_auditoria/migration.sql"

echo "==> Banco vazio criado só pelas migrações"
DATABASE_URL="$(url migracoes)" npx prisma migrate deploy --schema "${WORK}/schema.prisma" >/dev/null
# Privilégios valem por tabela: continuam sendo reaplicados depois de cada migração.
sql_file migracoes prisma/manual/009-runtime-privileges.sql

echo "==> Banco existente adota as migrações sem executá-las"
psql_in -d hoje -c "INSERT INTO \"Tenant\" (id, name) VALUES ('ensaio', 'Ensaio')"
for migration in 0_init 1_auditoria; do
  DATABASE_URL="$(url hoje)" npx prisma migrate resolve --applied "${migration}" --schema "${WORK}/schema.prisma" >/dev/null
done
DATABASE_URL="$(url hoje)" npx prisma migrate deploy --schema "${WORK}/schema.prisma" | grep -q "No pending migrations"
[[ "$(psql_in -d hoje -At -c "SELECT count(*) FROM \"Tenant\" WHERE id = 'ensaio'")" == "1" ]]

echo "==> Comparando os dois bancos"
for db in hoje migracoes; do
  # As versões novas do pg_dump escrevem uma chave aleatória em \restrict.
  docker exec "${NAME}" pg_dump -U postgres --schema-only "${db}" | grep -vE '^\\(un)?restrict ' > "${WORK}/${db}.sql"
done
if ! diff -u "${WORK}/hoje.sql" "${WORK}/migracoes.sql"; then
  echo "Os bancos ficaram diferentes: as migrações não reproduzem o deploy de hoje." >&2
  exit 1
fi
echo "Iguais: $(grep -c '^CREATE TABLE' "${WORK}/hoje.sql") tabelas, $(grep -c 'INDEX' "${WORK}/hoje.sql") índices, $(grep -c '^CREATE TRIGGER' "${WORK}/hoje.sql") gatilhos e $(grep -c '^GRANT' "${WORK}/hoje.sql") concessões."
