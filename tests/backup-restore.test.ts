import { EventEmitter } from 'node:events'
import { createWriteStream } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGzip, gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const subprocess = vi.hoisted(() => ({ spawn: vi.fn() }))
vi.mock('node:child_process', () => ({ spawn: subprocess.spawn }))

import { createEncryptStream } from '../scripts/backup-crypto'
import { getRestorePgCommand, restoreBackupFile } from '../scripts/restore'

const databaseUrl = 'postgresql://laboratorio:p%40ss-sintetico@127.0.0.1:5433/fechai_recovery_test?sslmode=disable'
const options = { databaseUrl, context: { mode: 'local' as const } }
const plaintext = 'CREATE TABLE sintese (id int);\n'
let directory: string
let received: Buffer[]
let exitCode: number

beforeEach(async () => {
  directory = await mkdtemp(path.join(path.resolve(tmpdir()), 'fechai-restore-test-'))
  vi.stubEnv('BACKUP_ENCRYPTION_KEY', 'chave-de-backup-sintetica-com-mais-de-32-caracteres')
  received = []
  exitCode = 0
  subprocess.spawn.mockReset().mockImplementation(() => {
    const child = new EventEmitter()
    const stdin = new Writable({
      write(chunk: Buffer, _encoding, done) {
        received.push(Buffer.from(chunk))
        done()
      },
      final(done) {
        done()
        setImmediate(() => child.emit('close', exitCode))
      },
    })
    return Object.assign(child, { stdin, kill: vi.fn() })
  })
})

afterEach(async () => {
  vi.unstubAllEnvs()
  if (path.dirname(directory) === path.resolve(tmpdir()) && path.basename(directory).startsWith('fechai-restore-test-')) {
    await rm(directory, { recursive: true, force: true })
  }
})

async function writeEncrypted(name: string) {
  const file = path.join(directory, name)
  await pipeline(Readable.from([plaintext]), createGzip(), createEncryptStream(), createWriteStream(file))
  return file
}

describe('motor de restauração de backup', () => {
  it('autentica, descomprime e envia somente o SQL ao psql nativo', async () => {
    const file = await writeEncrypted('app com espaço.sql.gz.enc')
    await restoreBackupFile(file, options)

    expect(Buffer.concat(received).toString()).toBe(plaintext)
    expect(subprocess.spawn).toHaveBeenCalledExactlyOnceWith(
      process.platform === 'win32' ? 'psql.exe' : 'psql',
      expect.arrayContaining([
        '--host=127.0.0.1', '--port=5433', '--dbname=fechai_recovery_test', '--no-psqlrc',
        '--set=ON_ERROR_STOP=1', '--single-transaction', '--file=-',
      ]),
      expect.objectContaining({ stdio: ['pipe', 'ignore', 'ignore'] }),
    )
    const [, args, { env }] = subprocess.spawn.mock.calls[0]
    expect(args.join(' ')).not.toContain('p@ss-sintetico')
    expect(env.PGPASSWORD).toBe('p@ss-sintetico')
    expect(env.PGSSLMODE).toBe('disable')
    expect(env).not.toHaveProperty('BACKUP_ENCRYPTION_KEY')
    expect(await readdir(directory)).toEqual(['app com espaço.sql.gz.enc'])
  })

  it('descarta o staging se a tag falhar, sem abrir qualquer conexão', async () => {
    const encrypted = await writeEncrypted('app.sql.gz.enc')
    const altered = await readFile(encrypted)
    altered[altered.length - 1] ^= 1
    await writeFile(encrypted, altered)
    await expect(restoreBackupFile(encrypted, options)).rejects.toThrow('Confira a chave, a integridade')
    expect(subprocess.spawn).not.toHaveBeenCalled()
  })

  it('também verifica gzip legado antes de iniciar e repassa o código de falha do PostgreSQL', async () => {
    const file = path.join(directory, 'app.sql.gz')
    const compressed = gzipSync(plaintext)
    await writeFile(file, compressed.subarray(0, -4))
    await expect(restoreBackupFile(file, options)).rejects.toThrow('Não foi possível preparar')
    expect(subprocess.spawn).not.toHaveBeenCalled()
    await writeFile(file, compressed)
    exitCode = 3
    await expect(restoreBackupFile(file, options)).rejects.toThrow('O PostgreSQL recusou')
    expect(subprocess.spawn).toHaveBeenCalledTimes(1)
  })

  it('mantém dumps custom via stdin do Docker sem senha ou arquivo temporário no container', async () => {
    const file = path.join(directory, 'app.dump')
    await writeFile(file, 'PGDMP sintético')
    await restoreBackupFile(file, { databaseUrl, context: { mode: 'docker', containerName: 'pg-laboratorio' } })
    expect(subprocess.spawn).toHaveBeenCalledWith('docker', [
      'exec', '-i', '-e', 'PGPASSWORD', '-e', 'PGCONNECT_TIMEOUT', '-e', 'PGSSLMODE', 'pg-laboratorio', 'pg_restore',
      '--host=127.0.0.1', '--port=5432', '--username=laboratorio', '--dbname=fechai_recovery_test', '--no-password',
      '--clean', '--if-exists', '--single-transaction',
    ], expect.any(Object))
    expect(Buffer.concat(received).toString()).toBe('PGDMP sintético')
  })

  it('recusa parâmetros que o libpq interpretaria como outra conexão', () => {
    const redirected = 'postgresql://lab:exemplo@127.0.0.1/host%3Doutro'
    expect(() => getRestorePgCommand(redirected, 'psql', options.context)).toThrow('URL do PostgreSQL inválida')
    expect(() => getRestorePgCommand(databaseUrl, 'psql', {
      mode: 'docker', containerName: '--privileged',
    })).toThrow('Container PostgreSQL inválido')
    expect(subprocess.spawn).not.toHaveBeenCalled()
  })
})
