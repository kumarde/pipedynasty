import { Hono, type Context } from 'hono'
import { csrf } from 'hono/csrf'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import type { Child } from 'hono/jsx'
import type { AppEnv, Env } from './env'
import { clearSession, getSession, normalizeEmail, randomToken, sendCode, setSession, verifyCode } from './auth'
import { draw, DrawError } from './draw'
import { sendEmail } from './email'

type C = Context<AppEnv>

const app = new Hono<AppEnv>()

// Fail loudly (in the logs) if a binding or secret is missing, instead of crashing somewhere deeper.
app.use(async (c, next) => {
  const missing = [
    !c.env.DB && 'D1 binding "DB" (check d1_databases in wrangler.jsonc)',
    !c.env.COOKIE_SECRET && 'secret COOKIE_SECRET',
    c.env.EMAIL_PROVIDER === 'resend' && !c.env.RESEND_API_KEY && 'secret RESEND_API_KEY',
    !c.env.EMAIL_FROM && 'var EMAIL_FROM',
  ].filter(Boolean)
  if (missing.length) {
    console.error(`Misconfigured: missing ${missing.join(', ')}`)
    return c.text('This site is misconfigured. The admin can find details in the Worker logs.', 500)
  }
  await next()
})
app.use(csrf())

// ---------- helpers ----------

const now = () => Math.floor(Date.now() / 1000)
const origin = (c: C) => new URL(c.req.url).origin
const WISHLIST_NOTIFY_GAP = 60 * 60

/** One-shot message shown on the next page render. */
function flash(c: C, msg: string) {
  setCookie(c, 'flash', msg, { path: '/', maxAge: 60, httpOnly: true, sameSite: 'Lax' })
}

/** Only allow same-site relative redirects. */
const safeNext = (next?: string) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/')

async function form(c: C): Promise<Record<string, string>> {
  const body = await c.req.parseBody()
  return Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === 'string' ? v : '']))
}

async function isDrawn(env: Env, eventId: number): Promise<boolean> {
  return !!(await env.DB.prepare('SELECT 1 FROM matches WHERE event_id = ? LIMIT 1').bind(eventId).first())
}

async function isAdmin(env: Env, email: string): Promise<boolean> {
  return !!(await env.DB.prepare('SELECT 1 FROM admins WHERE email = ?').bind(email).first())
}

type Event = { id: number; name: string; join_code: string }
type Participant = { id: number; name: string; email: string; wishlist: string }

const getEvent = (env: Env, id: number) =>
  env.DB.prepare('SELECT id, name, join_code FROM events WHERE id = ?').bind(id).first<Event>()

function Page(c: C, title: string, body: Child) {
  const msg = getCookie(c, 'flash')
  if (msg) deleteCookie(c, 'flash', { path: '/' })
  return c.html(
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title} · Secret Santa</title>
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@picocss/pico@2/css/pico.min.css" />
        <style>{`form.inline{display:inline;margin:0} form.inline button{padding:.2rem .6rem;margin:0;width:auto}`}</style>
      </head>
      <body>
        <main class="container">
          <nav>
            <ul><li><a href="/"><strong>🎁 Secret Santa</strong></a></li></ul>
          </nav>
          {msg && <article>{msg}</article>}
          <h2>{title}</h2>
          {body}
        </main>
      </body>
    </html>,
  )
}

const EmailForm = ({ next }: { next: string }) => (
  <form method="post" action="/login">
    <input type="hidden" name="next" value={next} />
    <label>
      Your email
      <input name="email" type="email" placeholder="you@example.com" required autocomplete="email" />
    </label>
    <button type="submit">Email me a code</button>
  </form>
)

const Wishlist = ({ text }: { text: string }) => {
  const items = text.split('\n').map((s) => s.trim()).filter(Boolean)
  return items.length ? <ul>{items.map((i) => <li>{i}</li>)}</ul> : <p><em>No wishlist yet.</em></p>
}

// ---------- sign-in (one flow for everyone; admins are just emails in the admins table) ----------

app.get('/', async (c) => {
  const email = await getSession(c)
  if (!email) {
    return Page(c, 'Sign in', <>
      <p>Enter your email and we'll send you a one-time code.</p>
      <EmailForm next={safeNext(c.req.query('next'))} />
    </>)
  }
  const { results } = await c.env.DB.prepare(
    `SELECT e.id, e.name FROM participants p JOIN events e ON e.id = p.event_id
     WHERE p.email = ? ORDER BY e.created_at DESC`,
  ).bind(email).all<{ id: number; name: string }>()
  return Page(c, 'Your events', <>
    {results.length
      ? <ul>{results.map((e) => <li><a href={`/e/${e.id}`}>{e.name}</a></li>)}</ul>
      : <p>You're not in any events yet. Ask the organizer for a join link.</p>}
    {(await isAdmin(c.env, email)) && <p><a href="/admin/">Admin dashboard →</a></p>}
    <form method="post" action="/logout"><button class="secondary outline">Sign out ({email})</button></form>
  </>)
})

app.post('/login', async (c) => {
  const f = await form(c)
  const email = normalizeEmail(f.email ?? '')
  const next = safeNext(f.next)
  if (!email) {
    flash(c, "That doesn't look like an email address.")
    return c.redirect(next === '/' ? '/' : `/?next=${encodeURIComponent(next)}`)
  }
  try {
    if ((await sendCode(c.env, email)) === 'wait') flash(c, 'A code was just sent. Wait a minute before asking for another.')
  } catch (e) {
    console.error(e)
    flash(c, "Sorry, we couldn't send the email. Try again in a minute.")
    return c.redirect(next === '/' ? '/' : `/?next=${encodeURIComponent(next)}`)
  }
  return c.redirect(`/login/verify?${new URLSearchParams({ email, next })}`)
})

app.get('/login/verify', (c) => {
  const email = c.req.query('email') ?? ''
  const next = safeNext(c.req.query('next'))
  return Page(c, 'Check your email', <>
    <p>We sent a 6-digit code to {email}. It may take a minute, and it might land in spam.</p>
    <form method="post" action="/login/verify">
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="next" value={next} />
      <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required autofocus />
      <button type="submit">Sign in</button>
    </form>
  </>)
})

app.post('/login/verify', async (c) => {
  const f = await form(c)
  const email = normalizeEmail(f.email ?? '')
  const next = safeNext(f.next)
  if (!email || !(await verifyCode(c.env, email, f.code ?? ''))) {
    flash(c, 'That code is wrong or expired. Try again, or request a new one.')
    return c.redirect(`/login/verify?${new URLSearchParams({ email: email ?? '', next })}`)
  }
  await setSession(c, email)
  return c.redirect(next)
})

app.post('/logout', (c) => {
  clearSession(c)
  return c.redirect('/')
})

// ---------- participant pages ----------

// Join link: sign in first, then pick a display name.
app.get('/j/:code', async (c) => {
  const event = await c.env.DB.prepare('SELECT id, name, join_code FROM events WHERE join_code = ?')
    .bind(c.req.param('code')).first<Event>()
  if (!event) return Page(c, 'Link not found', <p>This join link isn't valid. Ask the organizer for a new one.</p>)

  const email = await getSession(c)
  if (email) {
    const member = await c.env.DB.prepare('SELECT 1 FROM participants WHERE event_id = ? AND email = ?')
      .bind(event.id, email).first()
    if (member) return c.redirect(`/e/${event.id}`)
  }
  if (await isDrawn(c.env, event.id)) {
    return Page(c, event.name, <p>Matches have already been drawn, so joining is closed. Ask the organizer to add you.</p>)
  }
  if (!email) {
    return Page(c, `Join ${event.name}`, <>
      <p>First, verify your email.</p>
      <EmailForm next={`/j/${event.join_code}`} />
    </>)
  }
  return Page(c, `Join ${event.name}`, (
    <form method="post">
      <label>Your name (as your Santa will see it)<input name="name" required maxlength={60} autofocus /></label>
      <button type="submit">Join</button>
    </form>
  ))
})

app.post('/j/:code', async (c) => {
  const email = await getSession(c)
  if (!email) return c.redirect(`/j/${c.req.param('code')}`)
  const event = await c.env.DB.prepare('SELECT id FROM events WHERE join_code = ?')
    .bind(c.req.param('code')).first<{ id: number }>()
  if (!event || (await isDrawn(c.env, event.id))) return c.redirect(`/j/${c.req.param('code')}`)
  const name = ((await form(c)).name ?? '').trim().slice(0, 60)
  if (!name) return c.redirect(`/j/${c.req.param('code')}`)
  await c.env.DB.prepare('INSERT OR IGNORE INTO participants (event_id, name, email) VALUES (?, ?, ?)')
    .bind(event.id, name, email).run()
  flash(c, "You're in! Add a wishlist so your Santa knows what to get you.")
  return c.redirect(`/e/${event.id}`)
})

/** Loads the event and the signed-in user's participant row, or null if not a member. */
async function membership(c: C) {
  const email = await getSession(c)
  const eventId = Number(c.req.param('id'))
  if (!email) return { redirect: c.redirect(`/?next=/e/${eventId}`) }
  const event = await getEvent(c.env, eventId)
  const me = event && (await c.env.DB.prepare(
    'SELECT id, name, email, wishlist FROM participants WHERE event_id = ? AND email = ?',
  ).bind(eventId, email).first<Participant>())
  if (!event || !me) return { notFound: Page(c, 'Not found', <p>You're not part of this event.</p>) }
  return { event, me }
}

app.get('/e/:id', async (c) => {
  const m = await membership(c)
  if (m.redirect) return m.redirect
  if (m.notFound) return m.notFound
  const { event, me } = m as { event: Event; me: Participant }

  const match = await c.env.DB.prepare(
    `SELECT p.name, p.wishlist FROM matches m JOIN participants p ON p.id = m.receiver_id
     WHERE m.event_id = ? AND m.giver_id = ?`,
  ).bind(event.id, me.id).first<{ name: string; wishlist: string }>()

  return Page(c, event.name, <>
    <article>
      <header><strong>Your match</strong></header>
      {match
        ? <><p>You're buying for: <strong>{match.name}</strong></p><Wishlist text={match.wishlist} /></>
        : <p>Matches haven't been drawn yet. We'll email you when they are.</p>}
    </article>
    <article>
      <header><strong>Your wishlist</strong> ({me.name})</header>
      <form method="post" action={`/e/${event.id}/wishlist`}>
        <textarea name="wishlist" rows={6} placeholder="One item per line">{me.wishlist}</textarea>
        <button type="submit">Save wishlist</button>
      </form>
    </article>
  </>)
})

app.post('/e/:id/wishlist', async (c) => {
  const m = await membership(c)
  if (m.redirect) return m.redirect
  if (m.notFound) return m.notFound
  const { event, me } = m as { event: Event; me: Participant }
  const wishlist = ((await form(c)).wishlist ?? '').slice(0, 4000)
  await c.env.DB.prepare('UPDATE participants SET wishlist = ? WHERE id = ?').bind(wishlist, me.id).run()

  // Email my Santa, at most once an hour so a burst of edits doesn't spam them.
  const santa = await c.env.DB.prepare(
    `SELECT g.email FROM matches m JOIN participants g ON g.id = m.giver_id
     JOIN participants r ON r.id = m.receiver_id
     WHERE m.event_id = ? AND m.receiver_id = ?
       AND (r.wishlist_notified_at IS NULL OR r.wishlist_notified_at < ?)`,
  ).bind(event.id, me.id, now() - WISHLIST_NOTIFY_GAP).first<{ email: string }>()
  if (santa) {
    await c.env.DB.prepare('UPDATE participants SET wishlist_notified_at = ? WHERE id = ?').bind(now(), me.id).run()
    try {
      await sendEmail(c.env, santa.email, `🎁 Your match updated their wishlist (${event.name})`,
        `Your Secret Santa match just updated their wishlist. Take a look:\n${origin(c)}/e/${event.id}`)
    } catch (e) {
      console.error(e) // the save itself succeeded; don't fail the request over the notification
    }
  }
  flash(c, 'Wishlist saved.')
  return c.redirect(`/e/${event.id}`)
})

// ---------- admin ----------

// Everything under /admin needs a signed-in email that's on the admin list (checked every request).
app.use('/admin/*', async (c, next) => {
  const email = await getSession(c)
  if (!email) return c.redirect('/?next=/admin/')
  if (!(await isAdmin(c.env, email))) return Page(c, 'Not allowed', <p>{email} isn't an admin.</p>)
  c.set('email', email)
  await next()
})
app.get('/admin', (c) => c.redirect('/admin/'))

app.get('/admin/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT e.id, e.name, COUNT(p.id) AS n,
       EXISTS (SELECT 1 FROM matches m WHERE m.event_id = e.id) AS drawn
     FROM events e LEFT JOIN participants p ON p.event_id = e.id
     GROUP BY e.id ORDER BY e.created_at DESC`,
  ).all<{ id: number; name: string; n: number; drawn: number }>()
  return Page(c, 'Admin', <>
    <table>
      <thead><tr><th>Event</th><th>People</th><th>Drawn</th></tr></thead>
      <tbody>
        {results.map((e) => (
          <tr><td><a href={`/admin/e/${e.id}`}>{e.name}</a></td><td>{e.n}</td><td>{e.drawn ? '✓' : ''}</td></tr>
        ))}
      </tbody>
    </table>
    <form method="post" action="/admin/events" role="group">
      <input name="name" placeholder="New event name, e.g. Friends 2026" required />
      <button type="submit">Create</button>
    </form>
    <p><a href="/admin/admins">Manage admins</a></p>
  </>)
})

app.post('/admin/events', async (c) => {
  const name = ((await form(c)).name ?? '').trim()
  if (!name) return c.redirect('/admin/')
  const row = await c.env.DB.prepare('INSERT INTO events (name, join_code) VALUES (?, ?) RETURNING id')
    .bind(name, randomToken(6)).first<{ id: number }>()
  return c.redirect(`/admin/e/${row!.id}`)
})

app.get('/admin/e/:id', async (c) => {
  const event = await getEvent(c.env, Number(c.req.param('id')))
  if (!event) return c.notFound()
  const [{ results: people }, { results: excl }, drawn] = await Promise.all([
    c.env.DB.prepare('SELECT id, name, email, wishlist FROM participants WHERE event_id = ? ORDER BY name')
      .bind(event.id).all<Participant>(),
    c.env.DB.prepare(
      `SELECT x.a_id, x.b_id, a.name AS a_name, b.name AS b_name FROM exclusions x
       JOIN participants a ON a.id = x.a_id JOIN participants b ON b.id = x.b_id WHERE x.event_id = ?`,
    ).bind(event.id).all<{ a_id: number; b_id: number; a_name: string; b_name: string }>(),
    isDrawn(c.env, event.id),
  ])
  const base = `/admin/e/${event.id}`
  const joinLink = `${origin(c)}/j/${event.join_code}`
  const options = people.map((p) => <option value={p.id}>{p.name}</option>)
  const rosterWarning = drawn ? "return confirm('Changing the roster clears the current draw. Continue?')" : undefined

  return Page(c, event.name, <>
    <p>Join link: <code>{joinLink}</code></p>
    <p>Status: {drawn ? <strong>Matches drawn ✓</strong> : 'Not drawn yet'} · {people.length} people</p>

    <h4>Participants</h4>
    <table>
      <tbody>
        {people.map((p) => (
          <tr>
            <td>{p.name}</td><td>{p.email}</td><td>{p.wishlist.trim() ? '📝 wishlist' : ''}</td>
            <td>
              <form class="inline" method="post" action={`${base}/participants/${p.id}/delete`} onsubmit={rosterWarning}>
                <button class="secondary outline">Remove</button>
              </form>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    <form method="post" action={`${base}/participants`} role="group" onsubmit={rosterWarning}>
      <input name="name" placeholder="Name" required />
      <input name="email" type="email" placeholder="Email" required />
      <button type="submit">Add</button>
    </form>

    <h4>Exclusions (these pairs never draw each other)</h4>
    <ul>
      {excl.map((x) => (
        <li>
          {x.a_name} ↔ {x.b_name}{' '}
          <form class="inline" method="post" action={`${base}/exclusions/delete`}>
            <input type="hidden" name="a" value={x.a_id} /><input type="hidden" name="b" value={x.b_id} />
            <button class="secondary outline">Remove</button>
          </form>
        </li>
      ))}
    </ul>
    <form method="post" action={`${base}/exclusions`} role="group">
      <select name="a" required>{options}</select>
      <select name="b" required>{options}</select>
      <button type="submit">Add exclusion</button>
    </form>

    <h4>Actions</h4>
    <div role="group">
      <form method="post" action={`${base}/draw`}
        onsubmit={drawn ? "return confirm('Redraw? Everyone gets a new match.')" : undefined}>
        <button type="submit">{drawn ? 'Redraw matches' : 'Draw matches'}</button>
      </form>
      <form method="post" action={`${base}/notify`}
        onsubmit={`return confirm('Email all ${people.length} participants?')`}>
        <button type="submit" class="secondary">
          {drawn ? 'Email everyone: matches are drawn' : "Email everyone: you're in"}
        </button>
      </form>
    </div>
    <form method="post" action={`${base}/delete`} onsubmit="return confirm('Delete this event and everything in it?')">
      <button class="contrast outline">Delete event</button>
    </form>
    <p><a href="/admin/">← All events</a></p>
  </>)
})

/** Any roster change invalidates an existing draw. */
const clearMatches = (env: Env, eventId: number) => env.DB.prepare('DELETE FROM matches WHERE event_id = ?').bind(eventId)

app.post('/admin/e/:id/participants', async (c) => {
  const eventId = Number(c.req.param('id'))
  const f = await form(c)
  const email = normalizeEmail(f.email ?? '')
  const name = (f.name ?? '').trim()
  if (!email || !name) {
    flash(c, 'Need a name and a valid email.')
  } else {
    const [ins] = await c.env.DB.batch([
      c.env.DB.prepare('INSERT OR IGNORE INTO participants (event_id, name, email) VALUES (?, ?, ?)').bind(eventId, name, email),
      clearMatches(c.env, eventId),
    ])
    if (!ins.meta.changes) flash(c, 'Someone with that email is already in this event.')
  }
  return c.redirect(`/admin/e/${eventId}`)
})

app.post('/admin/e/:id/participants/:pid/delete', async (c) => {
  const eventId = Number(c.req.param('id'))
  await c.env.DB.batch([
    clearMatches(c.env, eventId),
    c.env.DB.prepare('DELETE FROM participants WHERE id = ? AND event_id = ?').bind(Number(c.req.param('pid')), eventId),
  ])
  return c.redirect(`/admin/e/${eventId}`)
})

app.post('/admin/e/:id/exclusions', async (c) => {
  const eventId = Number(c.req.param('id'))
  const f = await form(c)
  const [a, b] = [Number(f.a), Number(f.b)].sort((x, y) => x - y)
  if (a === b) flash(c, 'Pick two different people.')
  else {
    await c.env.DB.prepare(
      `INSERT OR IGNORE INTO exclusions (event_id, a_id, b_id)
       SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM participants WHERE event_id = ? AND id IN (?, ?)) = 2`,
    ).bind(eventId, a, b, eventId, a, b).run()
  }
  return c.redirect(`/admin/e/${eventId}`)
})

app.post('/admin/e/:id/exclusions/delete', async (c) => {
  const eventId = Number(c.req.param('id'))
  const f = await form(c)
  await c.env.DB.prepare('DELETE FROM exclusions WHERE event_id = ? AND a_id = ? AND b_id = ?')
    .bind(eventId, Number(f.a), Number(f.b)).run()
  return c.redirect(`/admin/e/${eventId}`)
})

app.post('/admin/e/:id/draw', async (c) => {
  const eventId = Number(c.req.param('id'))
  const [{ results: people }, { results: excl }] = await Promise.all([
    c.env.DB.prepare('SELECT id FROM participants WHERE event_id = ?').bind(eventId).all<{ id: number }>(),
    c.env.DB.prepare('SELECT a_id, b_id FROM exclusions WHERE event_id = ?').bind(eventId).all<{ a_id: number; b_id: number }>(),
  ])
  try {
    const pairs = draw(people.map((p) => p.id), excl.map((x) => [x.a_id, x.b_id]))
    const insert = c.env.DB.prepare('INSERT INTO matches (event_id, giver_id, receiver_id) VALUES (?, ?, ?)')
    await c.env.DB.batch([clearMatches(c.env, eventId), ...[...pairs].map(([g, r]) => insert.bind(eventId, g, r))])
    flash(c, 'Matches drawn! Use "Email everyone" to let people know.')
  } catch (e) {
    if (!(e instanceof DrawError)) throw e
    flash(c, e.message)
  }
  return c.redirect(`/admin/e/${eventId}`)
})

app.post('/admin/e/:id/notify', async (c) => {
  const event = await getEvent(c.env, Number(c.req.param('id')))
  if (!event) return c.notFound()
  const { results: people } = await c.env.DB.prepare('SELECT name, email FROM participants WHERE event_id = ?')
    .bind(event.id).all<{ name: string; email: string }>()
  const link = `${origin(c)}/e/${event.id}`
  const drawn = await isDrawn(c.env, event.id)
  const results = await Promise.allSettled(people.map((p) => drawn
    ? sendEmail(c.env, p.email, `🎁 Secret Santa matches are drawn (${event.name})`,
        `Hi ${p.name}!\n\nMatches for ${event.name} are drawn. See who you're buying for:\n${link}`)
    : sendEmail(c.env, p.email, `🎁 You're in the ${event.name} Secret Santa`,
        `Hi ${p.name}!\n\nYou're in the ${event.name} Secret Santa. Add your wishlist here:\n${link}\n\nWe'll email you again when matches are drawn.`)))
  const failed = results.filter((r) => r.status === 'rejected')
  failed.forEach((r) => console.error((r as PromiseRejectedResult).reason))
  flash(c, `Sent ${results.length - failed.length} emails${failed.length ? `, ${failed.length} failed (see logs)` : ''}.`)
  return c.redirect(`/admin/e/${event.id}`)
})

app.post('/admin/e/:id/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM events WHERE id = ?').bind(Number(c.req.param('id'))).run()
  flash(c, 'Event deleted.')
  return c.redirect('/admin/')
})

app.get('/admin/admins', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT email FROM admins ORDER BY email').all<{ email: string }>()
  return Page(c, 'Admins', <>
    <ul>
      {results.map((a) => (
        <li>
          {a.email}{' '}
          {a.email !== c.get('email') && (
            <form class="inline" method="post" action="/admin/admins/delete">
              <input type="hidden" name="email" value={a.email} />
              <button class="secondary outline">Remove</button>
            </form>
          )}
        </li>
      ))}
    </ul>
    <form method="post" action="/admin/admins" role="group">
      <input name="email" type="email" placeholder="Their email" required />
      <button type="submit">Add admin</button>
    </form>
    <p><a href="/admin/">← All events</a></p>
  </>)
})

app.post('/admin/admins', async (c) => {
  const email = normalizeEmail((await form(c)).email ?? '')
  if (email) await c.env.DB.prepare('INSERT OR IGNORE INTO admins (email) VALUES (?)').bind(email).run()
  return c.redirect('/admin/admins')
})

app.post('/admin/admins/delete', async (c) => {
  const email = (await form(c)).email ?? ''
  if (email !== c.get('email')) await c.env.DB.prepare('DELETE FROM admins WHERE email = ?').bind(email).run()
  return c.redirect('/admin/admins')
})

export default app
