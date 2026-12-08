import { spawn } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, open, rm, rmdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'
import * as dotenv from 'dotenv'
import { ENCRYPTED_SUFFIX, isEncryptedBackup, openBackupDecipher } from './backup-crypto'
import { resolvePgContext, type PgExecContext } from './pg-bin'

type PgExecutable = 'psql' | 'pg_restore'
type RestoreOptions = { databaseUrl: string; context?: PgExecContext }
const SSL_MODES = new Set(['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'])

function parseDatabaseUrl(connectionString: string) {
  try {
    const url = new URL(connectionString)
    const database = decodeURIComponent(url.pathname.slice(1))
    const user = decodeURIComponent(url.username)
    const password = decodeURIComponent(url.password)
    const sslmode = url.searchParams.get('sslmode')
    // O libpq interpreta --dbname com "=" como outra string de conexão.
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username
      || !database || database.includes('=') || database.includes('/') || database.includes('\\')
      || [database, user, password].some((value) => value.includes('\0'))
      || url.hash || (sslmode !== null && !SSL_MODES.has(sslmode))) throw new Error()
    const port = Number(url.port || '5432')
    if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error()
    return {
      host: url.hostname.replace(/^\[|\]$/g, ''),
      port: String(port),
      user,
      password,
      database,
      sslmode: sslmode ?? undefined,
    }
  } catch {
    throw new Error('URL do PostgreSQL inválida para a restauração.')
  }
}

/** Argumentos de conexão. Credenciais e configuração de outros serviços não passam ao filho. */
export function getRestorePgCommand(databaseUrl: string, executable: PgExecutable, context?: PgExecContext) {
  const db = parseDatabaseUrl(databaseUrl)
  const ctx = context ?? resolvePgContext(db.port)
  const docker = ctx.mode === 'docker'
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: process.env.NODE_ENV,
    PATH: process.env.PATH ?? process.env.Path,
    SystemRoot: process.env.SystemRoot,
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE,
    DOCKER_HOST: process.env.DOCKER_HOST,
    DOCKER_CONTEXT: process.env.DOCKER_CONTEXT,
    DOCKER_CONFIG: process.env.DOCKER_CONFIG,
    DOCKER_TLS_VERIFY: process.env.DOCKER_TLS_VERIFY,
    DOCKER_CERT_PATH: process.env.DOCKER_CERT_PATH,
    XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR,
    PGPASSWORD: db.password,
    PGSSLMODE: db.sslmode,
    PGCONNECT_TIMEOUT: '15',
  }
  const args = [
    `--host=${docker ? '127.0.0.1' : db.host}`,
    `--port=${docker ? '5432' : db.port}`,
    `--username=${db.user}`,
    `--dbname=${db.database}`,
    '--no-password',
  ]
  if (docker) {
    if (!ctx.containerName || !/^[a-z0-9][a-z0-9_.-]*$/i.test(ctx.containerName)) {
      throw new Error('Container PostgreSQL inválido para a restauração.')
    }
    const dockerArgs = ['exec', '-i', '-e', 'PGPASSWORD', '-e', 'PGCONNECT_TIMEOUT']
    if (db.sslmode) dockerArgs.push('-e', 'PGSSLMODE')
    return { command: 'docker', args: [...dockerArgs, ctx.containerName, executable, ...args], env }
  }
  const binary = process.platform === 'win32' ? `${executable}.exe` : executable
  return { command: ctx.binPath ? path.join(ctx.binPath, binary) : binary, args, env }
}

async function stageDump(source: string, staging: string, encrypted: boolean, gzip: boolean) {
  if (!encrypted) {
    await pipeline(createReadStream(source), createGunzip(), createWriteStream(staging, { flags: 'wx', mode: 0o600 }))
    return
  }

  // Abre a origem e monta o decifrador antes de abrir a saída privada.
  const input = await open(source, 'r')
  try {
    const { ciphertext, decipher } = await openBackupDecipher(input)
    const output = createWriteStream(staging, { flags: 'wx', mode: 0o600 })
    if (gzip) await pipeline(ciphertext, decipher, createGunzip(), output)
    else await pipeline(ciphertext, decipher, output)
  } finally {
    await input.close()
  }
}

async function restoreFile(file: string, custom: boolean, { databaseUrl, context }: RestoreOptions) {
  const executable = custom ? 'pg_restore' : 'psql'
  const pg = getRestorePgCommand(databaseUrl, executable, context)
  const restoreArgs = custom
    ? ['--clean', '--if-exists', '--single-transaction']
    : ['--no-psqlrc', '--set=ON_ERROR_STOP=1', '--single-transaction', '--file=-']
  const errorMessage = 'O PostgreSQL recusou a restauração. Confira o formato, as ferramentas e o banco de destino.'
  const child = (() => {
    try {
      return spawn(pg.command, [...pg.args, ...restoreArgs], {
        env: pg.env, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true,
      })
    } catch {
      throw new Error(errorMessage)
    }
  })()
  const completed = new Promise<void>((resolve, reject) => {
    child.once('error', () => reject(new Error(errorMessage)))
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(errorMessage)))
  })
  const sent = pipeline(createReadStream(file), child.stdin)
  try {
    await Promise.all([sent, completed])
  } catch {
    child.kill()
    await Promise.allSettled([sent, completed])
    throw new Error(errorMessage)
  }
}

export async function restoreBackupFile(filePath: string, options: RestoreOptions): Promise<void> {
  const source = path.resolve(filePath)
  if (!(await stat(source).catch(() => null))?.isFile()) {
    throw new Error('Arquivo de backup ausente ou indisponível.')
  }
  const encrypted = isEncryptedBackup(source)
  const filename = encrypted ? source.slice(0, -ENCRYPTED_SUFFIX.length) : source
  const custom = filename.endsWith('.dump')
  const gzip = filename.endsWith('.gz')
  if (!custom && !gzip && !filename.endsWith('.sql')) {
    throw new Error('Formato de restauração inválido. Use um dump SQL ou custom do PostgreSQL.')
  }
  if (!encrypted && !gzip) {
    await restoreFile(source, custom, options)
    return
  }

  // Autentica e descomprime o dump inteiro com uso constante de memória.
  // A saída só pode chegar ao PostgreSQL depois do sucesso do pipeline.
  const directory = await mkdtemp(path.join(tmpdir(), 'fechai-restore-'))
  const staging = path.join(directory, 'dump')
  try {
    try {
      await stageDump(source, staging, encrypted, gzip)
    } catch {
      throw new Error('Não foi possível preparar o backup. Confira a chave, a integridade do arquivo e o espaço disponível.')
    }
    await restoreFile(staging, custom, options)
  } finally {
    try {
      await rm(staging, { force: true })
      await rmdir(directory)
    } catch {
      throw new Error('Não foi possível limpar o arquivo temporário da restauração. Revise o diretório temporário protegido.')
    }
  }
}

async function cli() {
  dotenv.config({ quiet: true })
  const filePath = process.argv[2]
  if (!filePath) throw new Error('Uso: npm run db:restore -- <caminho-do-backup>')
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) throw new Error('DATABASE_URL não definida no ambiente.')
  await restoreBackupFile(filePath, { databaseUrl })
  console.log('Restauração concluída.')
}

if (typeof require !== 'undefined' && require.main === module) {
  cli().catch((error: unknown) => {
    console.error('Erro ao restaurar backup:', error instanceof Error ? error.message : 'falha inesperada')
    process.exitCode = 1
  })
}
