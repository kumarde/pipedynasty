export type Env = {
  DB: D1Database
  EMAIL_PROVIDER: 'resend' | 'console'
  EMAIL_FROM: string // e.g. "Secret Santa <santa@yourdomain.com>"
  RESEND_API_KEY: string
  COOKIE_SECRET: string
}

/** Hono generics shared by the app and the auth helpers. */
export type AppEnv = { Bindings: Env; Variables: { email: string } }
