import { sendMail } from '../src/lib/mail'

const subject = 'Fechai · Ensaio mensal de recuperação'
const message = 'Execute o ensaio de recuperação em ambiente isolado e registre o tempo, a idade do backup e os resultados no histórico. Consulte docs/RECUPERACAO.md.'

async function sendTeamReminder(raw: string) {
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error()
  const result = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: `[${subject}] ${message}` }),
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  })
  await result.body?.cancel().catch(() => {})
  return result.ok
}

async function main() {
  const email = process.env.BACKUP_ALERT_EMAIL?.trim()
  if (!email) throw new Error()
  const webhook = process.env.BACKUP_ALERT_WEBHOOK_URL?.trim()
  const attempts = [sendMail({ to: email, subject, text: message, html: `<p>${message}</p>`, sensitive: true }).then(({ ok }) => ok)]
  if (webhook) attempts.push(sendTeamReminder(webhook))
  const results = await Promise.allSettled(attempts)
  if (results.some((result) => result.status === 'rejected' || !result.value)) throw new Error()
  console.log('[recuperação] lembrete entregue')
}

main().catch(() => {
  console.error('[recuperação] não foi possível entregar o lembrete nos destinos configurados')
  process.exitCode = 1
})
