import type { Email } from './copy'
import type { Env } from './env'

/** Send one plain-text email. With EMAIL_PROVIDER=console (local dev) it only logs. */
export async function sendEmail(env: Env, to: string, { subject, text }: Email): Promise<void> {
  if (env.EMAIL_PROVIDER !== 'resend') {
    console.log(`[email -> ${to}] ${subject}\n${text}`)
    return
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
  })
  if (!res.ok) throw new Error(`Resend error ${res.status}: ${await res.text()}`)
}
