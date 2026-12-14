import type { Context } from 'hono'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'
import type { AppEnv, Env } from './env'
import { sendEmail } from './email'

type C = Context<AppEnv>

const now = () => Math.floor(Date.now() / 1000)
const CODE_TTL = 10 * 60
const RESEND_WAIT = 60
const MAX_ATTEMPTS = 5
const SESSION_TTL = 30 * 24 * 60 * 60
const COOKIE = 'session'

/** Lowercased, trimmed email if it looks valid, else null. */
export function normalizeEmail(input: string): string | null {
  const email = input.trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null
}

export function randomToken(bytes = 16): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---------- one-time codes ----------

export async function sendCode(env: Env, email: string): Promise<'sent' | 'wait'> {
  const row = await env.DB.prepare('SELECT sent_at FROM otp_codes WHERE email = ?')
    .bind(email)
    .first<{ sent_at: number }>()
  if (row && now() - row.sent_at < RESEND_WAIT) return 'wait'

  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
  await env.DB.prepare(
    `INSERT INTO otp_codes (email, code, expires_at, attempts, sent_at) VALUES (?, ?, ?, 0, ?)
     ON CONFLICT (email) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at,
       attempts = 0, sent_at = excluded.sent_at`,
  )
    .bind(email, code, now() + CODE_TTL, now())
    .run()
  await sendEmail(env, email, `Your Secret Santa code: ${code}`,
    `Your sign-in code is ${code}. It expires in 10 minutes.\n\nIf you didn't ask for this, you can ignore this email.`)
  return 'sent'
}

export async function verifyCode(env: Env, email: string, code: string): Promise<boolean> {
  const row = await env.DB.prepare('SELECT code, expires_at, attempts FROM otp_codes WHERE email = ?')
    .bind(email)
    .first<{ code: string; expires_at: number; attempts: number }>()
  if (!row || row.expires_at < now() || row.attempts >= MAX_ATTEMPTS) return false
  if (row.code !== code.trim()) {
    await env.DB.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE email = ?').bind(email).run()
    return false
  }
  await env.DB.prepare('DELETE FROM otp_codes WHERE email = ?').bind(email).run()
  return true
}

// ---------- session (signed cookie holding the verified email) ----------

export async function setSession(c: C, email: string): Promise<void> {
  // Expiry lives inside the signed value so an old cookie can't be replayed forever.
  await setSignedCookie(c, COOKIE, `${email}|${now() + SESSION_TTL}`, c.env.COOKIE_SECRET, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL,
  })
}

/** The signed-in email, or null. */
export async function getSession(c: C): Promise<string | null> {
  const value = await getSignedCookie(c, c.env.COOKIE_SECRET, COOKIE)
  if (!value) return null
  const [email, exp] = value.split('|')
  return Number(exp) > now() ? email : null
}

export function clearSession(c: C): void {
  deleteCookie(c, COOKIE, { path: '/' })
}
