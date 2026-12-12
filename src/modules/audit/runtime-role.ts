import type { Prisma } from "@prisma/client";

type RuntimePermissions = {
  papelDireto: boolean;
  leitura: boolean;
  insercao: boolean;
  podeAtualizar: boolean;
  podeExcluir: boolean;
  podeTruncar: boolean;
  podeAlterarProtecao: boolean;
  podeIgnorarGatilhos: boolean;
  protecoesAtivas: boolean;
};

/** Verifica as permissões efetivas da credencial e dos papéis acessíveis por SET ROLE. */
export async function verifyAuditRuntimeRole(db: Pick<Prisma.TransactionClient, "$queryRaw">) {
  const [permissions] = await db.$queryRaw<RuntimePermissions[]>`
    WITH alvo AS (
      SELECT tabela.oid, tabela.relowner, esquema.oid AS esquema_id,
             esquema.nspowner, banco.datdba
      FROM pg_catalog.pg_class AS tabela
      JOIN pg_catalog.pg_namespace AS esquema ON esquema.oid = tabela.relnamespace
      JOIN pg_catalog.pg_database AS banco ON banco.datname = current_database()
      WHERE esquema.nspname = 'public' AND tabela.relname = 'AuditLog' AND tabela.relkind = 'r'
    ), principal AS (
      SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user
    ), papeis AS (
      SELECT papel.oid, papel.rolsuper, papel.rolcreaterole
      FROM pg_catalog.pg_roles AS papel, principal
      WHERE papel.oid = principal.oid OR pg_catalog.pg_has_role(principal.oid, papel.oid, 'SET')
    ), donos_das_funcoes AS (
      SELECT funcao.proowner
      FROM pg_catalog.pg_proc AS funcao
      JOIN alvo ON alvo.esquema_id = funcao.pronamespace
      WHERE funcao.proname IN ('audit_log_require_append_only', 'audit_integrity_tenant_hash',
                              'audit_integrity_row_hash', 'audit_integrity_seal', 'verify_audit_integrity')
    )
    SELECT current_user = session_user AS "papelDireto",
      pg_catalog.has_schema_privilege(principal.oid, alvo.esquema_id, 'USAGE')
        AND pg_catalog.has_table_privilege(principal.oid, alvo.oid, 'SELECT') AS leitura,
      pg_catalog.has_schema_privilege(principal.oid, alvo.esquema_id, 'USAGE')
        AND pg_catalog.has_table_privilege(principal.oid, alvo.oid, 'INSERT') AS insercao,
      EXISTS (SELECT 1 FROM papeis WHERE pg_catalog.has_any_column_privilege(papeis.oid, alvo.oid, 'UPDATE')) AS "podeAtualizar",
      EXISTS (SELECT 1 FROM papeis WHERE pg_catalog.has_table_privilege(papeis.oid, alvo.oid, 'DELETE')) AS "podeExcluir",
      EXISTS (SELECT 1 FROM papeis WHERE pg_catalog.has_table_privilege(papeis.oid, alvo.oid, 'TRUNCATE')) AS "podeTruncar",
      EXISTS (
        SELECT 1 FROM papeis
        WHERE papeis.rolsuper OR papeis.rolcreaterole
          OR pg_catalog.has_table_privilege(papeis.oid, alvo.oid, 'TRIGGER')
          OR pg_catalog.has_schema_privilege(papeis.oid, alvo.esquema_id, 'CREATE')
          OR pg_catalog.pg_has_role(papeis.oid, alvo.relowner, 'USAGE')
          OR pg_catalog.pg_has_role(papeis.oid, alvo.nspowner, 'USAGE')
          OR pg_catalog.pg_has_role(papeis.oid, alvo.datdba, 'USAGE')
          OR EXISTS (SELECT 1 FROM donos_das_funcoes WHERE pg_catalog.pg_has_role(papeis.oid, proowner, 'USAGE'))
      ) AS "podeAlterarProtecao",
      pg_catalog.current_setting('session_replication_role') = 'replica' OR EXISTS (
        SELECT 1 FROM papeis WHERE pg_catalog.has_parameter_privilege(papeis.oid, 'session_replication_role', 'SET, ALTER SYSTEM')
      ) AS "podeIgnorarGatilhos",
      pg_catalog.to_regprocedure('public.verify_audit_integrity(bigint,text)') IS NOT NULL AND (
        SELECT count(*) = 3 FROM pg_catalog.pg_trigger AS t
        WHERE t.tgrelid = alvo.oid AND t.tgenabled IN ('O', 'A')
          AND (t.tgname, t.tgtype, t.tgfoid) IN (
            ('audit_integrity_seal_insert', 7, pg_catalog.to_regprocedure('public.audit_integrity_seal()')),
            ('audit_log_append_only_rows', 27, pg_catalog.to_regprocedure('public.audit_log_require_append_only()')),
            ('audit_log_append_only_truncate', 34, pg_catalog.to_regprocedure('public.audit_log_require_append_only()'))
          )
      ) AS "protecoesAtivas"
    FROM alvo, principal
  `;
  if (!permissions) throw new Error("Trilha de auditoria indisponível.");
  const ok = permissions.protecoesAtivas && permissions.papelDireto && permissions.leitura && permissions.insercao
    && !permissions.podeAtualizar && !permissions.podeExcluir && !permissions.podeTruncar
    && !permissions.podeAlterarProtecao && !permissions.podeIgnorarGatilhos;
  return { ok, ...permissions };
}
