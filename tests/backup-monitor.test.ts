import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sendMail = vi.hoisted(() => vi.fn())
vi.mock('../src/lib/mail', () => ({ sendMail }))

import { notifyBackupFailure, reportBackupSuccess, validateBackupMonitoring } from '../scripts/backup-monitor'

const fetchMock = vi.fn()
const base = 'https://monitor.example.test/heartbeat-sintetico'
const webhook = 'https://equipe.example.test/webhook-sintetico'
const mailbox = 'backup@example.test'

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('BACKUP_HEARTBEAT_URL', base)
  vi.stubEnv('BACKUP_ALERT_WEBHOOK_URL', webhook)
  vi.stubEnv('BACKUP_ALERT_EMAIL', mailbox)
  vi.stubEnv('RESEND_API_KEY', 'chave-sintetica-para-teste')
  vi.stubEnv('MAIL_FROM', 'Fechai Teste <test@example.test>')
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fetchMock.mockReset().mockImplementation(async () => new Response('OK'))
  sendMail.mockReset().mockResolvedValue({ ok: true })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('monitoramento externo do backup', () => {
  it('basta um canal de alerta, e o monitor externo é opcional', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubEnv('BACKUP_HEARTBEAT_URL', '')
    vi.stubEnv('BACKUP_ALERT_WEBHOOK_URL', '')
    expect(validateBackupMonitoring).not.toThrow()
    await reportBackupSuccess()
    expect(warn).toHaveBeenCalledOnce()
    expect(fetchMock).not.toHaveBeenCalled()

    await notifyBackupFailure('upload')
    expect(sendMail).toHaveBeenCalledOnce()
    expect(console.error).not.toHaveBeenCalled()

    vi.stubEnv('BACKUP_ALERT_EMAIL', '')
    expect(validateBackupMonitoring).toThrow(/BACKUP_ALERT_EMAIL ou BACKUP_ALERT_WEBHOOK_URL/)
  })

  it('recusa canal ou monitor preenchido com valor inválido', () => {
    expect(validateBackupMonitoring).not.toThrow()
    vi.stubEnv('BACKUP_HEARTBEAT_URL', 'http://outro.example.test/token-privado')
    vi.stubEnv('BACKUP_ALERT_WEBHOOK_URL', 'https://login:senha@example.test/hook')
    vi.stubEnv('RESEND_API_KEY', '')
    expect(validateBackupMonitoring).toThrow(/RESEND_API_KEY.*BACKUP_ALERT_WEBHOOK_URL.*BACKUP_HEARTBEAT_URL/)
    expect(validateBackupMonitoring).not.toThrow(/token-privado|login:senha/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('confirma o sucesso por POST sem metadados, com prazo e sem seguir redirecionamento', async () => {
    await reportBackupSuccess()
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(new URL(base), {
      method: 'POST', redirect: 'error', signal: expect.any(AbortSignal),
    })
  })

  it('rejeita HTTP 200 que não confirma o sinal', async () => {
    fetchMock.mockResolvedValueOnce(new Response('not found'))
    await expect(reportBackupSuccess()).rejects.toThrow('O monitor externo não confirmou o backup.')
    fetchMock.mockRejectedValueOnce(new Error(base))
    await expect(reportBackupSuccess()).rejects.not.toThrow('heartbeat-sintetico')
  })

  it('sinaliza a falha pelo e-mail, pelo canal da equipe e no monitor sem enviar detalhes internos', async () => {
    const unsafe = 'postgres://login:segredo-sintetico@banco.example.test/db'
    vi.stubEnv('BACKUP_HEARTBEAT_URL', `${base}/`)
    fetchMock.mockImplementation(async (url: URL) => String(url) === webhook ? new Response(null, { status: 204 }) : new Response('OK'))
    await notifyBackupFailure(unsafe)

    const [[mail]] = sendMail.mock.calls
    expect(mail).toMatchObject({ to: mailbox, subject: 'Fechai · Falha no backup', sensitive: true })
    expect(mail.text).toContain('O ciclo de backup falhou.')
    expect(JSON.stringify(mail)).not.toContain(unsafe)
    expect(fetchMock).toHaveBeenCalledWith(new URL(webhook), expect.objectContaining({ method: 'POST', body: JSON.stringify({ text: mail.text }) }))
    expect(fetchMock).toHaveBeenCalledWith(new URL(`${base}/fail`), {
      method: 'POST', redirect: 'error', signal: expect.any(AbortSignal),
    })
    expect(console.error).not.toHaveBeenCalled()
  })

  it('preserva as tentativas independentes quando o e-mail falha e o monitor está mal configurado', async () => {
    vi.stubEnv('BACKUP_HEARTBEAT_URL', 'http://monitor.example.test/token-nao-enviar')
    sendMail.mockRejectedValue(new Error('segredo-do-provedor'))
    await notifyBackupFailure('encryption')

    expect(sendMail).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(new URL(webhook), expect.objectContaining({
      body: expect.stringContaining('A cifra obrigatória do backup está indisponível.'),
    }))
    expect(console.error).toHaveBeenCalledWith('[backup] alerta indisponível via e-mail.')
    expect(console.error).toHaveBeenCalledWith('[backup] alerta indisponível via monitor externo.')
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/segredo-do-provedor|token-nao-enviar/)
  })
})
