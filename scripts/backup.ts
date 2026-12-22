import * as dotenv from 'dotenv'
import { isBackupEncryptionConfigured } from './backup-crypto'
import { createBackupCycle, type BackupCycle, type BackupType } from './backup-dumps'
import { notifyBackupFailure, reportBackupSuccess, validateBackupMonitoring } from './backup-monitor'
import { expireExternalBackups, requireBackupStorageConfiguration, uploadBackupCycle } from './backup-offsite'
import { backupTiers, finishLocalCycle, readLocalBackupRetention } from './backup-retention'

dotenv.config({ quiet: true })

export type { BackupType } from './backup-dumps'

const types = new Set<string>(['manual', 'daily', 'weekly', 'monthly'])
type Stage = 'encryption' | 'configuration' | 'dump' | 'upload' | 'retention' | 'heartbeat'

const stageErrors: Record<Stage, string> = {
  encryption: 'Configure uma BACKUP_ENCRYPTION_KEY válida antes de gerar o backup.',
  configuration: 'Confira a configuração de destino, retenção e monitoramento do backup.',
  dump: 'Não foi possível gerar o conjunto cifrado dos bancos do Fechai e da Evolution.',
  upload: 'O conjunto cifrado não foi confirmado no storage externo.',
  retention: 'O conjunto foi enviado, mas a rotação das cópias antigas falhou.',
  heartbeat: 'O conjunto foi enviado, mas o monitor externo não confirmou o sinal de sucesso.',
}

export async function runBackup(type: BackupType, options?: { now?: Date; directory?: string }): Promise<BackupCycle> {
  let stage: Stage = 'encryption'
  try {
    if (!isBackupEncryptionConfigured()) throw new Error(stageErrors.encryption)

    stage = 'configuration'
    if (!types.has(type)) throw new Error('Tipo de backup inválido.')
    requireBackupStorageConfiguration()
    validateBackupMonitoring()
    const retention = readLocalBackupRetention()

    stage = 'dump'
    const cycle = await createBackupCycle(type, options)
    const tiers = backupTiers(type, cycle.createdAt)

    stage = 'upload'
    try {
      await uploadBackupCycle(cycle, tiers)
    } catch (error) {
      await finishLocalCycle(cycle, tiers, false, retention).catch(() => {
        console.error('[backup] não foi possível atualizar a retenção das cópias locais pendentes')
      })
      throw error
    }

    stage = 'retention'
    await finishLocalCycle(cycle, tiers, true, retention)
    await expireExternalBackups(tiers)
    stage = 'heartbeat'
    await reportBackupSuccess()
    return cycle
  } catch {
    await notifyBackupFailure(stage).catch(() => {
      console.error('[backup] não foi possível entregar os alertas de falha')
    })
    throw new Error(stageErrors[stage])
  }
}

if (typeof require !== 'undefined' && require.main === module) {
  const type = (process.argv[2] ?? 'manual') as BackupType
  runBackup(type)
    .then(({ directory }) => console.log(`Backup cifrado confirmado no storage externo: ${directory}`))
    .catch((error: Error) => {
      console.error('[backup]', error.message)
      process.exitCode = 1
    })
}
