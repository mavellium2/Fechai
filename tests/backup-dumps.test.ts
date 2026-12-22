import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { Readable } from 'node:stream'
import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:child_process')>(),
  spawn,
}))

import { decryptBackup } from '../scripts/backup-crypto'
import { createBackupCycle } from '../scripts/backup-dumps'

const APP_SQL = "INSERT INTO synthetic_app VALUES ('arquivo do app');"
const EVOLUTION_SQL = "INSERT INTO synthetic_evolution VALUES ('arquivo do gateway');"
const CREATED_AT = new Date('2026-12-08T02:00:00.000Z')
let directory: string

function dump(sql: string, code = 0) {
  const stdout = Readable.from([sql])
  const child = Object.assign(new EventEmitter(), { stdout, kill: vi.fn() })
  stdout.once('end', () => child.emit('close', code))
  return child
}

beforeEach(async () => {
  spawn.mockReset()
  vi.stubEnv('BACKUP_ENCRYPTION_KEY', 'chave-sintetica-da-bateria-de-testes-de-backup')
  vi.stubEnv('DATABASE_URL', 'postgresql://app:app%40password@127.0.0.1:63001/fake_app?schema=public')
  vi.stubEnv('BACKUP_EVOLUTION_DATABASE_URL', 'postgresql://gw:gateway%40password@localhost:63001/fake_gateway')
  vi.stubEnv('BACKUP_PG_CONTAINER', '')
  vi.stubEnv('BACKUP_EVOLUTION_PG_CONTAINER', '')
  vi.stubEnv('PGBIN', 'binario-sintetico')
  directory = await mkdtemp(path.join(os.tmpdir(), 'fechai-backup-dumps-'))
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(directory, { recursive: true, force: true })
})

function runBackup() {
  return createBackupCycle('daily', { directory, now: CREATED_AT })
}

describe('conjunto de backup do Fechai e da Evolution', () => {
  it('falha antes de configurar acesso ao banco ou criar diretórios sem chave adequada', async () => {
    vi.stubEnv('BACKUP_ENCRYPTION_KEY', 'curta')
    vi.stubEnv('DATABASE_URL', '')
    await expect(runBackup()).rejects.toThrow('BACKUP_ENCRYPTION_KEY')
    expect(spawn).not.toHaveBeenCalled()
    expect(await readdir(directory)).toEqual([])
  })

  it('publica os dois arquivos cifrados com os tamanhos e hashes no manifesto cifrado', async () => {
    spawn.mockReturnValueOnce(dump(APP_SQL)).mockReturnValueOnce(dump(EVOLUTION_SQL))
    const cycle = await runBackup()
    expect(cycle.id).toMatch(/^fechai-daily-2026-12-08T02-00-00-000Z-[a-f0-9-]+$/)
    expect(path.basename(cycle.directory)).toBe(cycle.id)
    expect(cycle.createdAt).toEqual(CREATED_AT)
    expect(await readdir(directory)).toEqual([cycle.id])
    expect((await readdir(cycle.directory)).sort()).toEqual(['app.sql.gz.enc', 'evolution.sql.gz.enc', 'manifest.json.enc'])

    const [app, evolution, manifest] = await Promise.all([
      readFile(cycle.files.app), readFile(cycle.files.evolution), readFile(cycle.files.manifest),
    ])
    expect(app.includes(Buffer.from(APP_SQL))).toBe(false)
    expect(evolution.includes(Buffer.from(EVOLUTION_SQL))).toBe(false)
    expect(gunzipSync(decryptBackup(app)).toString()).toBe(APP_SQL)
    expect(gunzipSync(decryptBackup(evolution)).toString()).toBe(EVOLUTION_SQL)
    expect(JSON.parse(decryptBackup(manifest).toString())).toEqual({
      version: 1, id: cycle.id, type: 'daily', createdAt: CREATED_AT.toISOString(),
      dumps: {
        app: { file: 'app.sql.gz.enc', bytes: app.length, sha256: createHash('sha256').update(app).digest('hex') },
        evolution: { file: 'evolution.sql.gz.enc', bytes: evolution.length, sha256: createHash('sha256').update(evolution).digest('hex') },
      },
    })
  })

  it('entrega ao Docker as credenciais pelo ambiente e escolhe o container certo para cada dump', async () => {
    vi.stubEnv('PGBIN', '')
    vi.stubEnv('BACKUP_PG_CONTAINER', 'fechai-postgres-1')
    vi.stubEnv('BACKUP_EVOLUTION_PG_CONTAINER', 'fechai-evolution-postgres-1')
    vi.stubEnv('EVOLUTION_DB_USER', 'outro_user')
    vi.stubEnv('EVOLUTION_DB_PASSWORD', 'outra_senha')
    vi.stubEnv('EVOLUTION_DB_NAME', 'outro_banco')
    spawn.mockReturnValueOnce(dump(APP_SQL)).mockReturnValueOnce(dump(EVOLUTION_SQL))
    await runBackup()

    const [[commandApp, appArgs, appOptions], [commandGw, gwArgs, gwOptions]] = spawn.mock.calls
    expect(commandApp).toBe('docker')
    expect(commandGw).toBe('docker')
    expect(appArgs.slice(0, 4)).toEqual(['exec', '-e', 'PGPASSWORD', 'fechai-postgres-1'])
    expect(gwArgs.slice(0, 4)).toEqual(['exec', '-e', 'PGPASSWORD', 'fechai-evolution-postgres-1'])
    expect(appArgs).toEqual(expect.arrayContaining(['--dbname=fake_app', '--format=plain']))
    expect(gwArgs).toEqual(expect.arrayContaining(['--dbname=outro_banco', '--username=outro_user']))
    expect(appArgs.join(' ')).not.toContain('app@password')
    expect(gwArgs.join(' ')).not.toContain('outra_senha')
    expect(appOptions.env.PGPASSWORD).toBe('app@password')
    expect(gwOptions.env.PGPASSWORD).toBe('outra_senha')
    expect(appOptions.env).not.toHaveProperty('BACKUP_ENCRYPTION_KEY')
  })

  it('usa pg_dump local no endereço explícito da Evolution mesmo com Docker para o Fechai', async () => {
    vi.stubEnv('PGBIN', '')
    vi.stubEnv('BACKUP_PG_CONTAINER', 'fechai-postgres-1')
    spawn.mockReturnValueOnce(dump(APP_SQL)).mockReturnValueOnce(dump(EVOLUTION_SQL))
    await runBackup()
    expect(spawn.mock.calls[0][0]).toBe('docker')
    expect(path.basename(spawn.mock.calls[1][0])).toMatch(/^pg_dump(\.exe)?$/)
    expect(spawn.mock.calls[1][1]).toEqual(expect.arrayContaining(['--port=63001', '--dbname=fake_gateway']))
  })

  it('recusa usar o mesmo banco para os dois arquivos', async () => {
    vi.stubEnv('BACKUP_EVOLUTION_DATABASE_URL', 'postgresql://gw:x@localhost:63001/fake_app')
    await expect(runBackup()).rejects.toThrow('mesmo banco')
    expect(spawn).not.toHaveBeenCalled()
  })

  it('remove o conjunto incompleto quando falha o segundo dump', async () => {
    spawn.mockReturnValueOnce(dump(APP_SQL)).mockReturnValueOnce(dump(EVOLUTION_SQL, 1))
    await expect(runBackup()).rejects.toThrow('dump da Evolution')
    expect(await readdir(directory)).toEqual([])
  })
})
