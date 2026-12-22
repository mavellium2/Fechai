import { z } from 'zod'
import { sendMail } from '../src/lib/mail'

const TIMEOUT_MS = 5_000
const SUBJECT = 'Fechai · Falha no backup'
const ALERT_DESCRIPTION = new Map([
  ['configuration', 'A configuração do backup precisa de revisão.'],
  ['encryption', 'A cifra obrigatória do backup está indisponível.'],
  ['dump', 'Não foi possível gerar o conjunto cifrado dos bancos.'],
  ['upload', 'A cópia no armazenamento externo ficou incompleta.'],
  ['retention', 'A limpeza das cópias antigas falhou.'],
  ['heartbeat', 'O monitor externo não confirmou o backup.'],
])

function httpsEndpoint(raw: string | undefined): URL | null {
  if (!raw?.trim()) return null
  try {
    const url = new URL(raw.trim())
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash ? url : null
  } catch {
    return null
  }
}

function readConfiguration() {
  const email = z.string().email().safeParse(process.env.BACKUP_ALERT_EMAIL?.trim())
  const mailConfigured = Boolean(process.env.RESEND_API_KEY?.trim() && process.env.MAIL_FROM?.trim())
  const heartbeat = httpsEndpoint(process.env.BACKUP_HEARTBEAT_URL)
  return {
    email: email.success ? email.data : null,
    mailConfigured,
    webhook: httpsEndpoint(process.env.BACKUP_ALERT_WEBHOOK_URL),
    heartbeat: heartbeat && heartbeat.pathname !== '/' ? heartbeat : null,
  }
}

const isSet = (name: string) => Boolean(process.env[name]?.trim())

/**
 * Exige um canal que avise sobre falhas. O outro canal e o monitor externo são
 * recomendados, mas a falta deles não pode impedir a cópia. Valor preenchido e
 * inválido é recusado, para não parecer que há um aviso ativo.
 */
export function validateBackupMonitoring(): void {
  const { email, mailConfigured, webhook, heartbeat } = readConfiguration()
  const invalid = [
    ...(isSet('BACKUP_ALERT_EMAIL') && !email ? ['BACKUP_ALERT_EMAIL'] : []),
    ...(email && !mailConfigured ? ['RESEND_API_KEY e MAIL_FROM'] : []),
    ...(isSet('BACKUP_ALERT_WEBHOOK_URL') && !webhook ? ['BACKUP_ALERT_WEBHOOK_URL'] : []),
    ...(isSet('BACKUP_HEARTBEAT_URL') && !heartbeat ? ['BACKUP_HEARTBEAT_URL'] : []),
  ]
  if (invalid.length) throw new Error(`Configuração de monitoramento inválida. Revise ${invalid.join(', ')}.`)
  if (!email && !webhook) throw new Error('Configure BACKUP_ALERT_EMAIL ou BACKUP_ALERT_WEBHOOK_URL para receber os avisos de falha.')
}

function post(url: URL, content?: { text: string }) {
  return fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...(content && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(content),
    }),
  })
}

async function pingHeartbeat(url: URL, failed = false): Promise<boolean> {
  if (failed) url.pathname = `${url.pathname.replace(/\/+$/, '')}/fail`
  try {
    const response = await post(url)
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => {})
      return false
    }
    // O Healthchecks.io também responde HTTP 200 quando o check não existe.
    return (await response.text()).trim() === 'OK'
  } catch {
    return false
  }
}

export async function reportBackupSuccess(): Promise<void> {
  const { heartbeat } = readConfiguration()
  if (!heartbeat && !isSet('BACKUP_HEARTBEAT_URL')) {
    console.warn('[backup] sem monitor externo: se o serviço parar, ninguém será avisado')
    return
  }
  if (!heartbeat) throw new Error('BACKUP_HEARTBEAT_URL inválida.')
  if (!(await pingHeartbeat(heartbeat))) throw new Error('O monitor externo não confirmou o backup.')
}

async function notifyEmail(email: string | null, text: string): Promise<boolean> {
  if (!email) return false
  const result = await sendMail({ to: email, subject: SUBJECT, text, html: `<p>${text}</p>`, sensitive: true })
  return result.ok
}

async function notifyWebhook(url: URL | null, text: string): Promise<boolean> {
  if (!url) return false
  const response = await post(url, { text })
  await response.body?.cancel().catch(() => {})
  return response.ok
}

export async function notifyBackupFailure(code: string): Promise<void> {
  const { email, mailConfigured, webhook, heartbeat } = readConfiguration()
  const detail = ALERT_DESCRIPTION.get(code) ?? 'O ciclo de backup falhou.'
  const text = `[Fechai] ${detail} Confira o serviço de backup e a última cópia externa completa.`
  const channels = [
    { name: 'e-mail', variable: 'BACKUP_ALERT_EMAIL' },
    { name: 'canal da equipe', variable: 'BACKUP_ALERT_WEBHOOK_URL' },
    { name: 'monitor externo', variable: 'BACKUP_HEARTBEAT_URL' },
  ]
  const results = await Promise.allSettled([
    notifyEmail(mailConfigured ? email : null, text),
    notifyWebhook(webhook, text),
    heartbeat ? pingHeartbeat(heartbeat, true) : Promise.resolve(false),
  ])
  for (const [index, result] of results.entries()) {
    const { name, variable } = channels[index]
    if (isSet(variable) && (result.status === 'rejected' || !result.value)) console.error(`[backup] alerta indisponível via ${name}.`)
  }
}
