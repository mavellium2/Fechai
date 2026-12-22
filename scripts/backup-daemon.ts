import * as cron from 'node-cron'
import { runBackup, type BackupType } from './backup'

let running = false

async function executeBackup(type: BackupType): Promise<void> {
  if (running) {
    console.warn('[backup] já há um ciclo em andamento no daemon')
    return
  }
  running = true
  const start = Date.now()
  try {
    console.log(`[${new Date().toISOString()}] Iniciando backup ${type}`)
    const cycle = await runBackup(type)
    const seconds = ((Date.now() - start) / 1_000).toFixed(1)
    console.log(`[${new Date().toISOString()}] Backup ${cycle.id} confirmado no storage externo em ${seconds}s`)
  } catch (error) {
    // runBackup só repassa mensagens fixas e já cuida dos alertas.
    console.error(`[${new Date().toISOString()}] Backup ${type} falhou:`, error instanceof Error ? error.message : 'falha inesperada')
  } finally {
    running = false
  }
}

cron.schedule('0 2 * * *', () => executeBackup('daily'), { timezone: 'UTC', noOverlap: true })
console.log('[backup] ciclo diário às 02:00 UTC, com cópias semanais às segundas e mensais no dia 1')

if (process.env.BACKUP_ON_BOOT !== 'false') void executeBackup('manual')
