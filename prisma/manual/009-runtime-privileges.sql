-- Aplicar como dono do schema após o db push em um banco dedicado ao Fechai.
-- O login é criado à parte para que a senha fique fora dos scripts de migração.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog;

DO $runtime$
DECLARE
  runtime_role oid;
  relation_name name;
BEGIN
  SELECT oid INTO runtime_role FROM pg_roles
   WHERE rolname = 'fechai_runtime' AND rolcanlogin
     AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls);
  IF runtime_role IS NULL OR current_user = 'fechai_runtime'
     OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member = runtime_role)
     OR EXISTS (SELECT 1 FROM pg_database WHERE datname = current_database() AND datdba = runtime_role)
     OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'public' AND nspowner = runtime_role)
     OR EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relowner = runtime_role)
  THEN
    RAISE EXCEPTION 'Configure fechai_runtime como login dedicado sem privilégios administrativos ou outros papéis.';
  END IF;
  GRANT USAGE ON SCHEMA public TO fechai_runtime;
  REVOKE CREATE ON SCHEMA public FROM fechai_runtime;
  REVOKE ALL ON TABLE public."AuditLog" FROM fechai_runtime;
  GRANT SELECT, INSERT ON TABLE public."AuditLog" TO fechai_runtime;

  -- O aplicativo precisa de DML nas demais tabelas. Novas tabelas entram a cada deploy.
  FOR relation_name IN
    SELECT c.relname FROM pg_class AS c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
      AND c.relname NOT IN ('AuditLog', '_prisma_migrations')
      AND c.relowner = (SELECT relowner FROM pg_class WHERE oid = 'public."AuditLog"'::regclass)
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend WHERE classid = 'pg_class'::regclass AND objid = c.oid AND deptype = 'e'
      )
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO fechai_runtime', relation_name);
  END LOOP;
  GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO fechai_runtime;
END;
$runtime$;
COMMIT;
