import { lstat, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { BackupCycle, BackupType } from './backup-dumps'

const DEFAULT_RETENTION = { daily: 7, weekly: 4, monthly: 6, manual: 10 }
const LOCAL_FAILED_TO_KEEP = 3
const TERMINAL_MARKER = '.backup-retention.json'
const CYCLE_DIRECTORY = /^fechai-(daily|weekly|monthly|manual)-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[0-9a-f-]{36}$/
type Retention = Record<BackupType, number>
type FinishedCycle = { id: string; createdAt: number; tiers: BackupType[]; uploaded: boolean }

export function backupTiers(type: BackupType, createdAt: Date): BackupType[] {
  if (type !== 'daily') return [type]
  const tiers: BackupType[] = ['daily']
  if (createdAt.getUTCDay() === 1) tiers.push('weekly')
  if (createdAt.getUTCDate() === 1) tiers.push('monthly')
  return tiers
}

export function readLocalBackupRetention(): Retention {
  const retention = { ...DEFAULT_RETENTION }
  for (const tier of Object.keys(retention) as BackupType[]) {
    const key = `BACKUP_KEEP_${tier.toUpperCase()}`
    const raw = process.env[key]?.trim()
    if (!raw) continue
    const value = Number(raw)
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1) {
      throw new Error(`${key} deve ser um inteiro positivo.`)
    }
    retention[tier] = value
  }
  return retention
}

async function readFinishedCycle(root: string, id: string): Promise<FinishedCycle | null> {
  const marker = path.join(root, id, TERMINAL_MARKER)
  try {
    const stateFile = await lstat(marker)
    if (!stateFile.isFile() || stateFile.size > 1_024) return null
    const value = JSON.parse(await readFile(marker, 'utf8')) as Partial<FinishedCycle>
    if (value.id === id && typeof value.createdAt === 'number' && Number.isFinite(value.createdAt)
      && typeof value.uploaded === 'boolean' && Array.isArray(value.tiers) && value.tiers.length > 0
      && value.tiers.every((tier) => Object.hasOwn(DEFAULT_RETENTION, tier))) {
      return { id, createdAt: value.createdAt, uploaded: value.uploaded, tiers: [...new Set(value.tiers)] }
    }
    return null
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/** Só remove ciclos deste formato que já finalizaram. Reutiliza o mesmo dump em todas as classes. */
export async function finishLocalCycle(cycle: BackupCycle, tiers: BackupType[], uploaded: boolean, retention: Retention) {
  const directory = path.resolve(cycle.directory)
  if (path.basename(directory) !== cycle.id || !CYCLE_DIRECTORY.test(cycle.id)) {
    throw new Error('Diretório de backup inválido.')
  }
  const root = path.dirname(directory)
  const current: FinishedCycle = { id: cycle.id, createdAt: +cycle.createdAt, tiers, uploaded }
  await writeFile(path.join(directory, TERMINAL_MARKER), JSON.stringify(current), { flag: 'wx', mode: 0o600 })
  const entries = await readdir(root, { withFileTypes: true })
  const finalized = (await Promise.all(entries
    .filter((entry) => entry.isDirectory() && CYCLE_DIRECTORY.test(entry.name))
    .map((entry) => readFinishedCycle(root, entry.name))))
    .filter((entry): entry is FinishedCycle => Boolean(entry))
    .sort((left, right) => right.createdAt - left.createdAt || right.id.localeCompare(left.id))
  const remaining = { ...retention }
  let failedRemaining = LOCAL_FAILED_TO_KEEP
  for (const entry of finalized) {
    // As classes compartilham o diretório, mas têm cotas independentes.
    let keep = entry.uploaded ? false : failedRemaining-- > 0
    if (entry.uploaded) {
      for (const tier of entry.tiers) {
        if (remaining[tier] <= 0) continue
        remaining[tier] -= 1
        keep = true
      }
    }
    const candidate = path.resolve(root, entry.id)
    if (!keep && entry.id !== cycle.id && path.dirname(candidate) === root) {
      await rm(candidate, { recursive: true, force: true })
    }
  }
}
