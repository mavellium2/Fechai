import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BackupCycle } from '../scripts/backup-dumps'
import { backupTiers, finishLocalCycle, readLocalBackupRetention } from '../scripts/backup-retention'

let root: string
const retention = { daily: 1, weekly: 1, monthly: 1, manual: 1 }

beforeEach(async () => { root = await mkdtemp(path.join(os.tmpdir(), 'fechai-backup-retention-')) })
afterEach(async () => {
  vi.unstubAllEnvs()
  if (path.dirname(root) === path.resolve(os.tmpdir()) && path.basename(root).startsWith('fechai-backup-retention-')) {
    await rm(root, { recursive: true, force: true })
  }
})

async function daily(time: string): Promise<BackupCycle> {
  const createdAt = new Date(time)
  const id = `fechai-daily-${createdAt.toISOString().replace(/[:.]/g, '-')}-${randomUUID()}`
  const directory = path.join(root, id)
  await mkdir(directory)
  return { id, type: 'daily', createdAt, directory, files: { app: '', evolution: '', manifest: '' } }
}

describe('retenção local por classe', () => {
  it('calcula as cópias semanais na segunda e mensais no primeiro dia em UTC', () => {
    expect(backupTiers('daily', new Date('2026-06-01T02:00:00Z'))).toEqual(['daily', 'weekly', 'monthly'])
    expect(backupTiers('daily', new Date('2026-06-02T02:00:00Z'))).toEqual(['daily'])
    expect(backupTiers('manual', new Date('2026-06-01T02:00:00Z'))).toEqual(['manual'])
  })

  it('preserva uma cópia mensal, o ciclo em andamento e os arquivos legados', async () => {
    const monthly = await daily('2026-06-01T02:00:00Z')
    await finishLocalCycle(monthly, ['daily', 'monthly'], true, retention)
    const oldDaily = await daily('2026-06-02T02:00:00Z')
    await finishLocalCycle(oldDaily, ['daily'], true, retention)
    const pending = await daily('2026-06-03T01:00:00Z')
    const current = await daily('2026-06-03T02:00:00Z')
    await writeFile(path.join(root, 'fechai-manual-legado.sql.gz.enc'), 'fixture')
    await finishLocalCycle(current, ['daily'], true, retention)

    const available = await readdir(root)
    expect(available).toEqual(expect.arrayContaining([monthly.id, current.id, pending.id, 'fechai-manual-legado.sql.gz.enc']))
    expect(available).not.toContain(oldDaily.id)
  })

  it('uma cópia externa confirmada sobrevive à rotação de tentativas de envio com falha', async () => {
    const completed = await daily('2026-06-01T02:00:00Z')
    await finishLocalCycle(completed, ['daily'], true, retention)
    const failures = []
    for (const day of ['02', '03', '04', '05']) {
      const attempt = await daily(`2026-06-${day}T02:00:00Z`)
      failures.push(attempt.id)
      await finishLocalCycle(attempt, ['daily'], false, retention)
    }
    const available = await readdir(root)
    expect(available).toEqual(expect.arrayContaining([completed.id, ...failures.slice(1)]))
    expect(available).not.toContain(failures[0])
  })

  it('recusa quantidade inválida antes de qualquer rotação', () => {
    vi.stubEnv('BACKUP_KEEP_DAILY', '0')
    expect(readLocalBackupRetention).toThrow('BACKUP_KEEP_DAILY')
  })
})
