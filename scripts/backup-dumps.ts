import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import * as path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'
import { createEncryptStream, isBackupEncryptionConfigured } from './backup-crypto'
import { resolvePgContext, type PgExecContext } from './pg-bin'

const TYPES = ['manual', 'daily', 'weekly', 'monthly'] as const
export type BackupType = typeof TYPES[number]
export type BackupCycle = {
  id: string
  type: BackupType
  createdAt: Date
  directory: string
  files: { app: string; evolution: string; manifest: string }
}

type Connection = {
  host: string
  port: string
  user: string
  password: string
  database: string
  sslmode?: string
}
type Source = { name: 'app' | 'evolution'; connection: Connection; context: PgExecContext }
type Dump = { file: string; bytes: number; sha256: string }

const CONTAINER_NAME = /^[a-z0-9][a-z0-9_.-]*$/i
const SSL_MODES = ['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full']

function databaseName(value: string) {
  if (!value || value.includes('=') || value.includes('/') || value.includes('\\')) throw new Error('Nome do banco inválido para pg_dump.')
  return value
}

function connectionFromUrl(name: string): Connection {
  const raw = process.env[name]
  if (!raw) throw new Error(`${name} não definida para o backup.`)
  try {
    const url = new URL(raw)
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username || url.hash) throw new Error()
    const port = Number(url.port || '5432')
    const sslmode = url.searchParams.get('sslmode') ?? undefined
    if (!Number.isInteger(port) || port < 1 || port > 65_535 || (sslmode && !SSL_MODES.includes(sslmode))) throw new Error()
    return {
      host: url.hostname.replace(/^\[|\]$/g, ''),
      port: String(port),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: databaseName(decodeURIComponent(url.pathname.slice(1))),
      sslmode,
    }
  } catch {
    throw new Error(`${name} inválida para o backup.`)
  }
}

function normalizeHost(host: string) {
  const name = host.toLowerCase().replace(/\.$/, '')
  return ['localhost', '127.0.0.1', '::1'].includes(name) ? 'localhost' : name
}

function sourceConfig(): [Source, Source] {
  const appConnection = connectionFromUrl('DATABASE_URL')
  const appContext = resolvePgContext(appConnection.port, {
    localOnly: !process.env.BACKUP_PG_CONTAINER && normalizeHost(appConnection.host) !== 'localhost',
  })
  const app: Source = { name: 'app', connection: appConnection, context: appContext }
  const evolutionContainer = process.env.BACKUP_EVOLUTION_PG_CONTAINER
  let evolution: Source
  if (evolutionContainer) {
    const { EVOLUTION_DB_USER, EVOLUTION_DB_PASSWORD, EVOLUTION_DB_NAME } = process.env
    if (!EVOLUTION_DB_USER || !EVOLUTION_DB_PASSWORD || !EVOLUTION_DB_NAME) {
      throw new Error('Defina EVOLUTION_DB_USER, EVOLUTION_DB_PASSWORD e EVOLUTION_DB_NAME para o backup da Evolution.')
    }
    evolution = {
      name: 'evolution',
      connection: {
        host: '127.0.0.1', port: '5432', user: EVOLUTION_DB_USER,
        password: EVOLUTION_DB_PASSWORD, database: databaseName(EVOLUTION_DB_NAME),
      },
      context: { mode: 'docker', containerName: evolutionContainer },
    }
  } else {
    const connection = connectionFromUrl('BACKUP_EVOLUTION_DATABASE_URL')
    evolution = { name: 'evolution', connection, context: resolvePgContext(connection.port, { localOnly: true }) }
  }

  for (const { context } of [app, evolution]) {
    if (context.mode === 'docker' && !CONTAINER_NAME.test(context.containerName ?? '')) {
      throw new Error('Nome de container PostgreSQL inválido.')
    }
  }
  const sameContainer = app.context.mode === 'docker' && evolution.context.mode === 'docker'
    && app.context.containerName?.toLowerCase() === evolution.context.containerName?.toLowerCase()
  const sameAddress = !evolutionContainer && normalizeHost(appConnection.host) === normalizeHost(evolution.connection.host)
    && appConnection.port === evolution.connection.port
  if ((sameContainer || sameAddress) && appConnection.database === evolution.connection.database) {
    throw new Error('O Fechai e a Evolution apontam para o mesmo banco de backup.')
  }
  return [app, evolution]
}

const DUMP_WRAPPER =
  'if command -v ionice >/dev/null 2>&1; then exec nice -n 19 ionice -c3 pg_dump "$@"; else exec nice -n 19 pg_dump "$@"; fi'

function spawnDump({ context, connection }: Source) {
  const docker = context.mode === 'docker'
  const args = [
    `--host=${docker ? '127.0.0.1' : connection.host}`,
    `--port=${docker ? '5432' : connection.port}`,
    `--username=${connection.user}`,
    `--dbname=${connection.database}`,
    '--no-password', '--format=plain',
  ]
  const env = {
    NODE_ENV: process.env.NODE_ENV,
    PATH: process.env.PATH ?? process.env.Path,
    HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, SystemRoot: process.env.SystemRoot,
    DOCKER_HOST: process.env.DOCKER_HOST, DOCKER_CONTEXT: process.env.DOCKER_CONTEXT, DOCKER_CONFIG: process.env.DOCKER_CONFIG,
    DOCKER_TLS_VERIFY: process.env.DOCKER_TLS_VERIFY, DOCKER_CERT_PATH: process.env.DOCKER_CERT_PATH,
    XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR,
    PGPASSWORD: connection.password, PGSSLMODE: connection.sslmode,
  }
  const options = { env, stdio: ['ignore', 'pipe', 'ignore'] as ['ignore', 'pipe', 'ignore'], windowsHide: true }
  if (docker) {
    const dockerArgs = ['exec', '-e', 'PGPASSWORD']
    if (connection.sslmode) dockerArgs.push('-e', 'PGSSLMODE')
    return spawn('docker', [...dockerArgs, context.containerName!, 'sh', '-c', DUMP_WRAPPER, 'sh', ...args], options)
  }
  const pgDump = process.platform === 'win32' ? 'pg_dump.exe' : 'pg_dump'
  return spawn(context.binPath ? path.join(context.binPath, pgDump) : pgDump, args, options)
}

async function dumpSource(source: Source, directory: string): Promise<Dump> {
  const file = `${source.name}.sql.gz.enc`
  const hash = createHash('sha256')
  let bytes = 0
  const checksum = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk)
      bytes += chunk.length
      callback(null, chunk)
    },
  })
  const encrypt = createEncryptStream()
  const child = spawnDump(source)
  const completed = new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error('pg_dump falhou.')))
  })
  const written = pipeline(
    child.stdout, createGzip({ level: 1 }), encrypt, checksum,
    createWriteStream(path.join(directory, file), { flags: 'wx', mode: 0o600 }),
  )
  try {
    await Promise.all([completed, written])
  } catch {
    child.kill()
    await Promise.allSettled([completed, written])
    throw new Error(`Não foi possível concluir o dump ${source.name === 'app' ? 'do Fechai' : 'da Evolution'}.`)
  }
  return { file, bytes, sha256: hash.digest('hex') }
}

export async function createBackupCycle(
  type: BackupType,
  { now = new Date(), directory = path.resolve('backups') }: { now?: Date; directory?: string } = {},
): Promise<BackupCycle> {
  if (!isBackupEncryptionConfigured()) throw new Error('Defina BACKUP_ENCRYPTION_KEY com pelo menos 32 caracteres.')
  if (!TYPES.includes(type)) throw new Error('Tipo de backup inválido.')
  const createdAt = new Date(now)
  const timestamp = createdAt.toISOString().replace(/[:.]/g, '-')
  const id = `fechai-${type}-${timestamp}-${randomUUID()}`
  const [appSource, evolutionSource] = sourceConfig()
  const root = path.resolve(directory)
  await mkdir(root, { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(path.join(root, '.partial-'))
  const completed = path.join(root, id)
  const manifest = 'manifest.json.enc'

  try {
    const app = await dumpSource(appSource, staging)
    const evolution = await dumpSource(evolutionSource, staging)
    await pipeline(
      Readable.from([JSON.stringify({ version: 1, id, type, createdAt, dumps: { app, evolution } })]),
      createEncryptStream(), createWriteStream(path.join(staging, manifest), { flags: 'wx', mode: 0o600 }),
    )
    await rename(staging, completed)
    return {
      id, type, createdAt, directory: completed,
      files: { app: path.join(completed, app.file), evolution: path.join(completed, evolution.file), manifest: path.join(completed, manifest) },
    }
  } catch (error) {
    if (path.dirname(staging) === root && path.basename(staging).startsWith('.partial-')) {
      await rm(staging, { recursive: true, force: true })
    }
    throw error
  }
}
