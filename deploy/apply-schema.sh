#!/usr/bin/env bash
# Compartilhado pelos dois deploys. COMPOSE aponta para o projeto do ambiente.
apply_schema() {
  # Confirme o login dedicado antes de alterar o banco de uma instalação existente.
  echo "==> Conferindo a conexão do aplicativo antes da migração..."
  printf 'SELECT 1;\n' | "${COMPOSE[@]}" run --rm --no-deps -T "$1" \
    npx prisma db execute --stdin --schema prisma/schema.prisma
  local file
  local -a migration=("${COMPOSE[@]}" --profile maintenance run --rm --no-deps schema npx prisma)
  for file in 002-broadcast-retry-index 003-crm-tenant-id-unique 004-unidades 005-audit-reversal 006-audit-integrity-columns; do
    "${migration[@]}" db execute --file "prisma/manual/${file}.sql" --schema prisma/schema.prisma
  done
  "${migration[@]}" db push --skip-generate
  for file in 007-audit-write-guard 008-audit-integrity-chain 009-runtime-privileges; do
    "${migration[@]}" db execute --file "prisma/manual/${file}.sql" --schema prisma/schema.prisma
  done
}

check_runtime() {
  echo "==> Conferindo a credencial de execução de $1..."
  "${COMPOSE[@]}" run --rm --no-deps "$1" npx tsx scripts/verifica-integridade-auditoria.ts --papel-execucao
}
