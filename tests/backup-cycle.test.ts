import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  hasKey: vi.fn(), prepare: vi.fn(), storage: vi.fn(), monitoring: vi.fn(), upload: vi.fn(),
  finish: vi.fn(), expire: vi.fn(), signal: vi.fn(), alert: vi.fn(),
}))
vi.mock('../scripts/backup-crypto', () => ({ isBackupEncryptionConfigured: mocks.hasKey }))
vi.mock('../scripts/backup-dumps', () => ({ createBackupCycle: mocks.prepare }))
vi.mock('../scripts/backup-offsite', () => ({
  requireBackupStorageConfiguration: mocks.storage, uploadBackupCycle: mocks.upload,
  expireExternalBackups: mocks.expire,
}))
vi.mock('../scripts/backup-monitor', () => ({
  validateBackupMonitoring: mocks.monitoring, reportBackupSuccess: mocks.signal, notifyBackupFailure: mocks.alert,
}))
vi.mock('../scripts/backup-retention', async (original) => ({
  ...await original<typeof import('../scripts/backup-retention')>(), finishLocalCycle: mocks.finish,
}))

import { runBackup } from '../scripts/backup'

const cycle = {
  id: 'ciclo-sintetico', createdAt: new Date('2026-06-01T02:00:00Z'), type: 'daily',
  directory: 'fixture', files: { app: 'app.enc', evolution: 'evolution.enc', manifest: 'manifest.enc' },
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.hasKey.mockReturnValue(true)
  mocks.prepare.mockResolvedValue(cycle)
  for (const mock of [mocks.upload, mocks.finish, mocks.expire, mocks.signal, mocks.alert]) mock.mockResolvedValue(undefined)
})

describe('ciclo de backup', () => {
  it('sem chave, alerta e recusa abrir a origem ou gravar qualquer dump', async () => {
    mocks.hasKey.mockReturnValue(false)
    await expect(runBackup('manual')).rejects.toThrow('BACKUP_ENCRYPTION_KEY')
    expect(mocks.alert).toHaveBeenCalledExactlyOnceWith('encryption')
    expect(mocks.prepare).not.toHaveBeenCalled()
    expect(mocks.upload).not.toHaveBeenCalled()
    expect(mocks.signal).not.toHaveBeenCalled()
  })

  it('usa um conjunto para os três níveis e só sinaliza sucesso depois da cópia externa', async () => {
    await expect(runBackup('daily')).resolves.toEqual(cycle)
    expect(mocks.prepare).toHaveBeenCalledTimes(1)
    expect(mocks.upload).toHaveBeenCalledExactlyOnceWith(cycle, ['daily', 'weekly', 'monthly'])
    expect(mocks.finish).toHaveBeenCalledWith(cycle, ['daily', 'weekly', 'monthly'], true, expect.any(Object))
    expect(mocks.upload.mock.invocationCallOrder[0]).toBeLessThan(mocks.signal.mock.invocationCallOrder[0])
    expect(mocks.alert).not.toHaveBeenCalled()
  })

  it('preserva a cópia local e alerta sem expor o erro interno do destino', async () => {
    mocks.upload.mockRejectedValue(new Error('erro-sintetico-sensivel'))
    await expect(runBackup('daily')).rejects.toThrow('não foi confirmado no storage externo')
    expect(mocks.finish).toHaveBeenCalledWith(cycle, ['daily', 'weekly', 'monthly'], false, expect.any(Object))
    expect(mocks.alert).toHaveBeenCalledExactlyOnceWith('upload')
    expect(mocks.signal).not.toHaveBeenCalled()
  })

  it('alerta se o monitor externo rejeitar o sinal do conjunto enviado', async () => {
    mocks.signal.mockRejectedValue(new Error('falha'))
    await expect(runBackup('daily')).rejects.toThrow('monitor externo')
    expect(mocks.alert).toHaveBeenCalledExactlyOnceWith('heartbeat')
  })
})
