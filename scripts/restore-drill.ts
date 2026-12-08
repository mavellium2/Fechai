import { execFile } from 'node:child_process'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import * as dotenv from 'dotenv'
import { resolvePgContext } from './pg-bin'
import { downloadLatestRecoverySet, verifyRecoverySet } from './recovery-set'
import { getRestorePgCommand, restoreBackupFile } from './restore'
import { checkRecoveryLogin } from './recovery-login'

const HOURS = 3_600_000
const RPO_HOURS = 24
const RTO_HOURS = 4
const LOOPBACK = new Set(['127.0.0.1', '[::1]', 'localhost'])
const exec = promisify(execFile)
type Database = 'app' | 'evolution'
type Source = { local: string } | { latestS3: true }

function sameDatabase(left: URL, right: URL) {
  const host = (url: URL) => LOOPBACK.has(url.hostname) ? 'loopback' : url.hostname
  return host(left) === host(right) && (left.port || '5432') === (right.port || '5432')
    && decodeURIComponent(left.pathname) === decodeURIComponent(right.pathname)
}

export function recoveryDatabaseTarget(kind: Database, env = process.env) {
  const name = kind === 'app' ? 'RECOVERY_APP_DATABASE_URL' : 'RECOVERY_EVOLUTION_DATABASE_URL'
  const expected = kind === 'app' ? /^fechai_recovery_test(?:_[a-z0-9]+)*$/ : /^evolution_recovery_test(?:_[a-z0-9]+)*$/
  let url: URL
  try {
    url = new URL(env[name] ?? '')
  } catch {
    throw new Error(`Defina ${name} para um banco vazio do laboratório.`)
  }
  const db = url.pathname.slice(1)
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !LOOPBACK.has(url.hostname) || !url.port
    || !url.username || url.hash || !expected.test(db) || [...url.searchParams].some(([key, value]) => key !== 'schema' || value !== 'public')) {
    throw new Error(`${name} precisa usar loopback, porta explícita e o nome reservado de laboratório.`)
  }
  for (const configured of [env.DATABASE_URL, env.BACKUP_EVOLUTION_DATABASE_URL]) {
    if (!configured) continue
    let live: URL
    try {
      live = new URL(configured)
    } catch {
      throw new Error('A URL de uma origem configurada é inválida. Confira as variáveis antes do ensaio.')
    }
    if (sameDatabase(url, live)) throw new Error('O destino do ensaio coincide com uma origem configurada.')
  }
  url.search = ''
  return { db, databaseUrl: url.href, context: resolvePgContext(url.port, { localOnly: true }) }
}

type Target = ReturnType<typeof recoveryDatabaseTarget>

const USER_OBJECTS = `FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_%'
  AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')`
const READINESS = `SELECT json_build_object('db', current_database(), 'objects', (SELECT count(*) ${USER_OBJECTS}))`
const BASE_TABLES = `(SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE')`
const SUMMARY = {
  app: `SELECT json_build_object('tables', ${BASE_TABLES}, 'tenants', (SELECT count(*) FROM public."Tenant"),
    'users', (SELECT count(*) FROM public."User"), 'lastMessageAt', (SELECT max("createdAt") FROM public."Message"))`,
  evolution: `SELECT json_build_object('tables', ${BASE_TABLES}, 'instances', (SELECT count(*) FROM public."Instance"),
    'lastInstanceAt', (SELECT max("updatedAt") FROM public."Instance"))`,
}

async function readDatabase<T>(target: Target, sql: string): Promise<T> {
  const { command, args, env } = getRestorePgCommand(target.databaseUrl, 'psql', target.context)
  try {
    const { stdout } = await exec(command, [...args, '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1',
      '-c', 'SET statement_timeout = 180000', '-c', sql], { env, timeout: 185_000, maxBuffer: 65_536, windowsHide: true })
    const lines = stdout.trim().split(/\r?\n/)
    return JSON.parse(lines.at(-1) ?? '') as T
  } catch {
    throw new Error('Não foi possível conferir a estrutura do PostgreSQL no laboratório.')
  }
}

async function requireEmpty(target: Target) {
  const result = await readDatabase<{ db: string; objects: number }>(target, READINESS)
  if (result.db !== target.db || result.objects !== 0) {
    throw new Error('Use bancos novos e vazios para o ensaio. Nenhuma tabela será removida automaticamente.')
  }
}

export async function runRecoveryDrill(source: Source) {
  const began = new Date()
  const timer = performance.now()
  const app = recoveryDatabaseTarget('app')
  const evolution = recoveryDatabaseTarget('evolution')
  await Promise.all([requireEmpty(app), requireEmpty(evolution)])

  const tempParent = 'latestS3' in source ? await realpath(tmpdir()) : undefined
  const temporary = tempParent ? await mkdtemp(path.join(tempParent, 'fechai-recovery-')) : undefined
  try {
    if (temporary) await downloadLatestRecoverySet(temporary)
    const set = await verifyRecoverySet('local' in source ? source.local : temporary!)
    const ageMs = +began - +set.createdAt
    if (!Number.isFinite(ageMs) || ageMs < 0) throw new Error('O horário do backup está à frente do início do ensaio. Confira os relógios.')
    // Revalida os dois bancos após a etapa potencialmente demorada de baixar e conferir os arquivos.
    await Promise.all([requireEmpty(app), requireEmpty(evolution)])
    await restoreBackupFile(set.files.app, app)
    await restoreBackupFile(set.files.evolution, evolution)
    const [fechai, whatsapp] = await Promise.all([
      readDatabase<{ tables: number; tenants: number; users: number; lastMessageAt: string | null }>(app, SUMMARY.app),
      readDatabase<{ tables: number; instances: number; lastInstanceAt: string | null }>(evolution, SUMMARY.evolution),
    ])
    const elapsed = performance.now() - timer
    return {
      scope: 'databases',
      source: 'local' in source ? 'local' : 's3',
      cycle: set.id,
      backupStartedAt: set.createdAt.toISOString(),
      drillStartedAt: began.toISOString(),
      elapsedSeconds: Math.round(elapsed / 10) / 100,
      backupAgeSeconds: Math.round(ageMs / 10) / 100,
      backupAgeHours: Math.round(ageMs / (HOURS / 1_000)) / 1_000,
      rpoTargetHours: RPO_HOURS,
      backupWithinRpo: ageMs <= RPO_HOURS * HOURS,
      serviceRtoTargetHours: RTO_HOURS,
      databasePhaseWithinRtoBudget: elapsed <= RTO_HOURS * HOURS,
      fechai,
      evolution: whatsapp,
    }
  } finally {
    if (temporary && path.dirname(temporary) === tempParent && path.basename(temporary).startsWith('fechai-recovery-')) {
      await rm(temporary, { recursive: true, force: true })
    }
  }
}

async function main(args: string[]) {
  if (args.length === 1 && args[0] === '--check-login') {
    await checkRecoveryLogin()
    console.log(JSON.stringify({ scope: 'login', passed: true }))
    return
  }
  const source = args.length === 2 && args[0] === '--local' ? { local: args[1] }
    : args.length === 1 && args[0] === '--latest-s3' ? { latestS3: true as const } : null
  if (!source) throw new Error('Use --local DIRETÓRIO, --latest-s3 ou --check-login.')
  const report = await runRecoveryDrill(source)
  console.log(JSON.stringify(report, null, 2))
  if (!report.backupWithinRpo || !report.databasePhaseWithinRtoBudget) process.exitCode = 1
}

if (typeof require !== 'undefined' && require.main === module) {
  dotenv.config({ quiet: true })
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error('[restauração]', error instanceof Error ? error.message : 'O ensaio falhou.')
    process.exitCode = 1
  })
}
