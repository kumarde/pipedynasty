import { Hono, type Context } from 'hono'
import { csrf } from 'hono/csrf'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import type { Child } from 'hono/jsx'
import type { AppEnv, Env } from './env'
import { clearSession, getSession, normalizeEmail, randomToken, sendCode, setSession, verifyCode } from './auth'
import { draw, DrawError } from './draw'
import { copy } from './copy'
import { sendEmail } from './email'
import { ADDRESS_MAX, EMPTY_ADDRESS, addressLines, loadAddress, parseAddress, type Address } from './address'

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
    return c.text(copy.site.misconfigured, 500)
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

/** Inline onsubmit handler that asks for confirmation (JSON-quoted so any text is safe). */
const confirmJs = (msg: string) => `return confirm(${JSON.stringify(msg)})`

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
type Participant = { id: number; name: string; email: string; wishlist: string; address: string | null }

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
        <title>{copy.site.pageTitle(title)}</title>
        <link rel="icon" type="image/jpeg" href="/pipe.jpeg" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@picocss/pico@2/css/pico.min.css" />
        <style>{`form.inline{display:inline;margin:0} form.inline button{padding:.2rem .6rem;margin:0;width:auto} address{font-style:normal;margin:0} td.small{font-size:.85em} .errors{color:var(--pico-del-color)} img.logo{height:1.4em;width:auto;vertical-align:middle}`}</style>
      </head>
      <body>
        <main class="container">
          <nav>
            <ul><li><a href="/"><strong>{copy.site.nav}</strong> <img src="/pipe.jpeg" alt="" class="logo" /></a></li></ul>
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
      {copy.signIn.emailLabel}
      <input name="email" type="email" placeholder={copy.signIn.emailPlaceholder} required autocomplete="email" />
    </label>
    <button type="submit">{copy.signIn.sendCodeButton}</button>
  </form>
)

const Wishlist = ({ text }: { text: string }) => {
  const items = text.split('\n').map((s) => s.trim()).filter(Boolean)
  return items.length ? <ul>{items.map((i) => <li>{i}</li>)}</ul> : <p><em>{copy.event.emptyWishlist}</em></p>
}

const AddressBlock = ({ address }: { address: Address }) => (
  <address>{addressLines(address).map((line, i) => <>{i > 0 && <br />}{line}</>)}</address>
)

const AddressOrNote = ({ json, note }: { json: string | null; note: string }) => {
  const a = loadAddress(json)
  return a ? <AddressBlock address={a} /> : <em>{note}</em>
}

/** `autofill` is off when an admin edits someone else's address, so the browser doesn't offer the admin's own. */
const AddressForm = ({ action, value, errors, autofill = true }: {
  action: string; value: Address; errors: string[]; autofill?: boolean
}) => {
  const t = copy.address
  // No `required` attributes: submitting every field blank is how you remove your address.
  const field = (k: keyof Address, autocomplete: string) => (
    <label>
      {t.labels[k]}
      <input name={k} value={value[k]} maxlength={ADDRESS_MAX[k]} autocomplete={autofill ? autocomplete : 'off'} />
    </label>
  )
  return (
    <form method="post" action={action}>
      {errors.length > 0 && <ul class="errors" role="alert">{errors.map((e) => <li>{e}</li>)}</ul>}
      {field('line1', 'address-line1')}
      {field('line2', 'address-line2')}
      <div class="grid">
        {field('city', 'address-level2')}
        {field('region', 'address-level1')}
        {field('postal', 'postal-code')}
      </div>
      {field('country', 'country-name')}
      <button type="submit">{t.saveButton}</button>
    </form>
  )
}

// ---------- sign-in (one flow for everyone; admins are just emails in the admins table) ----------

app.get('/', async (c) => {
  const email = await getSession(c)
  if (!email) {
    return Page(c, copy.signIn.title, <>
      <p>{copy.signIn.intro}</p>
      <EmailForm next={safeNext(c.req.query('next'))} />
    </>)
  }
  const { results } = await c.env.DB.prepare(
    `SELECT e.id, e.name FROM participants p JOIN events e ON e.id = p.event_id
     WHERE p.email = ? ORDER BY e.created_at DESC`,
  ).bind(email).all<{ id: number; name: string }>()
  return Page(c, copy.home.title, <>
    {results.length
      ? <ul>{results.map((e) => <li><a href={`/e/${e.id}`}>{e.name}</a></li>)}</ul>
      : <p>{copy.home.noEvents}</p>}
    {(await isAdmin(c.env, email)) && <p><a href="/admin/">{copy.home.adminLink}</a></p>}
    <form method="post" action="/logout"><button class="secondary outline">{copy.home.signOut(email)}</button></form>
  </>)
})

app.post('/login', async (c) => {
  const f = await form(c)
  const email = normalizeEmail(f.email ?? '')
  const next = safeNext(f.next)
  if (!email) {
    flash(c, copy.signIn.invalidEmail)
    return c.redirect(next === '/' ? '/' : `/?next=${encodeURIComponent(next)}`)
  }
  try {
    if ((await sendCode(c.env, email)) === 'wait') flash(c, copy.signIn.codeAlreadySent)
  } catch (e) {
    console.error(e)
    flash(c, copy.signIn.emailFailed)
    return c.redirect(next === '/' ? '/' : `/?next=${encodeURIComponent(next)}`)
  }
  return c.redirect(`/login/verify?${new URLSearchParams({ email, next })}`)
})

app.get('/login/verify', (c) => {
  const email = c.req.query('email') ?? ''
  const next = safeNext(c.req.query('next'))
  return Page(c, copy.signIn.verifyTitle, <>
    <p>{copy.signIn.verifyIntro(email)}</p>
    <form method="post" action="/login/verify">
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="next" value={next} />
      <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required autofocus />
      <button type="submit">{copy.signIn.verifyButton}</button>
    </form>
  </>)
})

app.post('/login/verify', async (c) => {
  const f = await form(c)
  const email = normalizeEmail(f.email ?? '')
  const next = safeNext(f.next)
  if (!email || !(await verifyCode(c.env, email, f.code ?? ''))) {
    flash(c, copy.signIn.wrongCode)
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
  if (!event) return Page(c, copy.join.badLinkTitle, <p>{copy.join.badLink}</p>)

  const email = await getSession(c)
  if (email) {
    const member = await c.env.DB.prepare('SELECT 1 FROM participants WHERE event_id = ? AND email = ?')
      .bind(event.id, email).first()
    if (member) return c.redirect(`/e/${event.id}`)
  }
  if (await isDrawn(c.env, event.id)) {
    return Page(c, event.name, <p>{copy.join.closed}</p>)
  }
  if (!email) {
    return Page(c, copy.join.title(event.name), <>
      <p>{copy.join.verifyFirst}</p>
      <EmailForm next={`/j/${event.join_code}`} />
    </>)
  }
  return Page(c, copy.join.title(event.name), (
    <form method="post">
      <label>{copy.join.nameLabel}<input name="name" required maxlength={60} autofocus /></label>
      <button type="submit">{copy.join.button}</button>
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
  flash(c, copy.join.joined)
  return c.redirect(`/e/${event.id}`)
})

/** Loads the event and the signed-in user's participant row, or null if not a member. */
async function membership(c: C) {
  const email = await getSession(c)
  const eventId = Number(c.req.param('id'))
  if (!email) return { redirect: c.redirect(`/?next=/e/${eventId}`) }
  const event = await getEvent(c.env, eventId)
  const me = event && (await c.env.DB.prepare(
    'SELECT id, name, email, wishlist, address FROM participants WHERE event_id = ? AND email = ?',
  ).bind(eventId, email).first<Participant>())
  if (!event || !me) return { notFound: Page(c, copy.event.notMemberTitle, <p>{copy.event.notMember}</p>) }
  return { event, me }
}

/** A participant's event page. `addressForm` re-shows a rejected address submission with its errors. */
async function eventPage(c: C, event: Event, me: Participant, addressForm?: { value: Address; errors: string[] }) {
  const match = await c.env.DB.prepare(
    `SELECT p.name, p.wishlist, p.address FROM matches m JOIN participants p ON p.id = m.receiver_id
     WHERE m.event_id = ? AND m.giver_id = ?`,
  ).bind(event.id, me.id).first<{ name: string; wishlist: string; address: string | null }>()
  const myAddress = addressForm?.value ?? loadAddress(me.address) ?? { ...EMPTY_ADDRESS, country: copy.address.defaultCountry }

  return Page(c, event.name, <>
    <article>
      <header><strong>{copy.event.matchHeading}</strong></header>
      {match
        ? <>
            <p>{copy.event.buyingFor} <strong>{match.name}</strong></p>
            <Wishlist text={match.wishlist} />
            <p><strong>{copy.event.shipTo}</strong></p>
            <div><AddressOrNote json={match.address} note={copy.event.matchNoAddress} /></div>
          </>
        : <p>{copy.event.notDrawnYet}</p>}
    </article>
    <article>
      <header><strong>{copy.event.wishlistHeading}</strong> ({me.name})</header>
      <form method="post" action={`/e/${event.id}/wishlist`}>
        <textarea name="wishlist" rows={6} placeholder={copy.event.wishlistPlaceholder}>{me.wishlist}</textarea>
        <button type="submit">{copy.event.saveWishlistButton}</button>
      </form>
    </article>
    <article id="address">
      <header><strong>{copy.address.heading}</strong></header>
      <p><small>{copy.address.privacyNote}</small></p>
      <AddressForm action={`/e/${event.id}/address`} value={myAddress} errors={addressForm?.errors ?? []} />
    </article>
  </>)
}

app.get('/e/:id', async (c) => {
  const m = await membership(c)
  if (m.redirect) return m.redirect
  if (m.notFound) return m.notFound
  const { event, me } = m as { event: Event; me: Participant }
  return eventPage(c, event, me)
})

app.post('/e/:id/address', async (c) => {
  const m = await membership(c)
  if (m.redirect) return m.redirect
  if (m.notFound) return m.notFound
  const { event, me } = m as { event: Event; me: Participant }
  const result = parseAddress(await form(c))
  if (!result.ok) {
    c.status(422)
    return eventPage(c, event, me, { value: result.address, errors: result.errors })
  }
  await c.env.DB.prepare('UPDATE participants SET address = ? WHERE id = ?')
    .bind(result.address && JSON.stringify(result.address), me.id).run()
  flash(c, result.address ? copy.address.saved : copy.address.removed)
  return c.redirect(`/e/${event.id}#address`)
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
      await sendEmail(c.env, santa.email,
        copy.emails.wishlistUpdated({ event: event.name, link: `${origin(c)}/e/${event.id}` }))
    } catch (e) {
      console.error(e) // the save itself succeeded; don't fail the request over the notification
    }
  }
  flash(c, copy.event.wishlistSaved)
  return c.redirect(`/e/${event.id}`)
})

// ---------- admin ----------

// Everything under /admin needs a signed-in email that's on the admin list (checked every request).
app.use('/admin/*', async (c, next) => {
  const email = await getSession(c)
  if (!email) return c.redirect('/?next=/admin/')
  if (!(await isAdmin(c.env, email))) return Page(c, copy.admin.notAllowedTitle, <p>{copy.admin.notAllowed(email)}</p>)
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
  const t = copy.admin.dashboard
  return Page(c, t.title, <>
    <table>
      <thead><tr><th>{t.eventColumn}</th><th>{t.peopleColumn}</th><th>{t.drawnColumn}</th></tr></thead>
      <tbody>
        {results.map((e) => (
          <tr><td><a href={`/admin/e/${e.id}`}>{e.name}</a></td><td>{e.n}</td><td>{e.drawn ? t.drawnMark : ''}</td></tr>
        ))}
      </tbody>
    </table>
    <form method="post" action="/admin/events" role="group">
      <input name="name" placeholder={t.newEventPlaceholder} required />
      <button type="submit">{t.createButton}</button>
    </form>
    <p><a href="/admin/admins">{t.manageAdmins}</a></p>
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
    c.env.DB.prepare('SELECT id, name, email, wishlist, address FROM participants WHERE event_id = ? ORDER BY name')
      .bind(event.id).all<Participant>(),
    c.env.DB.prepare(
      `SELECT x.a_id, x.b_id, x.mutual, a.name AS a_name, b.name AS b_name FROM exclusions x
       JOIN participants a ON a.id = x.a_id JOIN participants b ON b.id = x.b_id WHERE x.event_id = ?
       ORDER BY a.name, b.name`,
    ).bind(event.id).all<{ a_id: number; b_id: number; mutual: number; a_name: string; b_name: string }>(),
    isDrawn(c.env, event.id),
  ])
  const base = `/admin/e/${event.id}`
  const joinLink = `${origin(c)}/j/${event.join_code}`
  const options = people.map((p) => <option value={p.id}>{p.name}</option>)
  const t = copy.admin.event
  const rosterWarning = drawn ? confirmJs(t.confirmRosterChange) : undefined

  return Page(c, event.name, <>
    <p>{t.joinLink} <code>{joinLink}</code></p>
    <p>{t.status} {drawn ? <strong>{t.drawn}</strong> : t.notDrawn} · {t.peopleCount(people.length)}</p>

    <h4>{t.participantsHeading}</h4>
    <table>
      <tbody>
        {people.map((p) => (
          <tr>
            <td>{p.name}</td><td>{p.email}</td><td>{p.wishlist.trim() ? t.hasWishlist : ''}</td>
            <td class="small">
              <AddressOrNote json={p.address} note={t.noAddress} />
              <br /><a href={`${base}/participants/${p.id}/address`}>{p.address ? t.editAddress : t.addAddress}</a>
            </td>
            <td>
              <form class="inline" method="post" action={`${base}/participants/${p.id}/delete`} onsubmit={rosterWarning}>
                <button class="secondary outline">{copy.admin.removeButton}</button>
              </form>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    <form method="post" action={`${base}/participants`} role="group" onsubmit={rosterWarning}>
      <input name="name" placeholder={t.namePlaceholder} required />
      <input name="email" type="email" placeholder={t.emailPlaceholder} required />
      <button type="submit">{t.addButton}</button>
    </form>

    <h4>{t.exclusionsHeading}</h4>
    <ul>
      {excl.map((x) => (
        <li>
          {x.a_name} {x.mutual ? '↔' : '→'} {x.b_name}{' '}
          <form class="inline" method="post" action={`${base}/exclusions/delete`}>
            <input type="hidden" name="a" value={x.a_id} /><input type="hidden" name="b" value={x.b_id} />
            <button class="secondary outline">{copy.admin.removeButton}</button>
          </form>
        </li>
      ))}
    </ul>
    <form method="post" action={`${base}/exclusions`} role="group">
      <select name="a" required>{options}</select>
      <select name="kind" aria-label={t.exclusionKindLabel}>
        <option value="one-way" selected>{t.exclusionOneWay}</option>
        <option value="two-way">{t.exclusionTwoWay}</option>
      </select>
      <select name="b" required>{options}</select>
      <button type="submit">{t.addExclusionButton}</button>
    </form>

    <h4>{t.actionsHeading}</h4>
    <div role="group">
      <form method="post" action={`${base}/draw`}
        onsubmit={drawn ? confirmJs(t.confirmRedraw) : undefined}>
        <button type="submit">{drawn ? t.redrawButton : t.drawButton}</button>
      </form>
      <form method="post" action={`${base}/notify`}
        onsubmit={confirmJs(t.confirmNotify(people.length))}>
        <button type="submit" class="secondary">{drawn ? t.notifyDrawnButton : t.notifyJoinedButton}</button>
      </form>
    </div>
    <form method="post" action={`${base}/delete`} onsubmit={confirmJs(t.confirmDelete)}>
      <button class="contrast outline">{t.deleteButton}</button>
    </form>
    <p><a href="/admin/">{copy.admin.backToEvents}</a></p>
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
    flash(c, copy.admin.event.needNameAndEmail)
  } else {
    const [ins] = await c.env.DB.batch([
      c.env.DB.prepare('INSERT OR IGNORE INTO participants (event_id, name, email) VALUES (?, ?, ?)').bind(eventId, name, email),
      clearMatches(c.env, eventId),
    ])
    if (!ins.meta.changes) flash(c, copy.admin.event.alreadyInEvent)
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

/** Loads the event and one of its participants from the URL, or null if either is missing. */
async function adminParticipant(c: C) {
  const event = await getEvent(c.env, Number(c.req.param('id')))
  const p = event && (await c.env.DB.prepare(
    'SELECT id, name, email, wishlist, address FROM participants WHERE id = ? AND event_id = ?',
  ).bind(Number(c.req.param('pid')), event.id).first<Participant>())
  return event && p ? { event, p } : null
}

function adminAddressPage(c: C, event: Event, p: Participant, value: Address, errors: string[] = []) {
  const t = copy.admin.address
  return Page(c, t.title(p.name), <>
    <p>{event.name} · {p.email}</p>
    <p><small>{t.note}</small></p>
    <AddressForm action={`/admin/e/${event.id}/participants/${p.id}/address`} value={value} errors={errors} autofill={false} />
    <p><a href={`/admin/e/${event.id}`}>{t.back}</a></p>
  </>)
}

app.get('/admin/e/:id/participants/:pid/address', async (c) => {
  const found = await adminParticipant(c)
  if (!found) return c.notFound()
  const { event, p } = found
  return adminAddressPage(c, event, p, loadAddress(p.address) ?? { ...EMPTY_ADDRESS, country: copy.address.defaultCountry })
})

app.post('/admin/e/:id/participants/:pid/address', async (c) => {
  const found = await adminParticipant(c)
  if (!found) return c.notFound()
  const { event, p } = found
  const result = parseAddress(await form(c))
  if (!result.ok) {
    c.status(422)
    return adminAddressPage(c, event, p, result.address, result.errors)
  }
  await c.env.DB.prepare('UPDATE participants SET address = ? WHERE id = ?')
    .bind(result.address && JSON.stringify(result.address), p.id).run()
  flash(c, result.address ? copy.admin.address.saved(p.name) : copy.admin.address.removed(p.name))
  return c.redirect(`/admin/e/${event.id}`)
})

app.post('/admin/e/:id/exclusions', async (c) => {
  const eventId = Number(c.req.param('id'))
  const back = () => c.redirect(`/admin/e/${eventId}`)
  const f = await form(c)
  const [a, b] = [Number(f.a), Number(f.b)] // a can't give to b (and, if two-way, b can't give to a)
  if (a === b) {
    flash(c, copy.admin.event.pickTwoDifferent)
    return back()
  }
  const db = c.env.DB
  const { results: found } = await db.prepare('SELECT id FROM participants WHERE event_id = ? AND id IN (?, ?)')
    .bind(eventId, a, b).all()
  if (found.length !== 2) return back()

  // Rows already linking these two people, in either direction.
  const { results: existing } = await db.prepare(
    'SELECT a_id, b_id, mutual FROM exclusions WHERE event_id = ? AND a_id IN (?, ?) AND b_id IN (?, ?)',
  ).bind(eventId, a, b, a, b).all<{ a_id: number; b_id: number; mutual: number }>()
  const hasTwoWay = existing.some((x) => x.mutual)
  const hasSame = existing.some((x) => !x.mutual && x.a_id === a && x.b_id === b)
  const hasReverse = existing.some((x) => !x.mutual && x.a_id === b && x.b_id === a)

  // Asking for both directions, or one-way when the other way is already set, gives one two-way row.
  const twoWay = f.kind === 'two-way' || hasReverse
  if (hasTwoWay || (!twoWay && hasSame)) {
    flash(c, copy.admin.event.exclusionAlreadySet)
  } else if (twoWay) {
    const [lo, hi] = a < b ? [a, b] : [b, a]
    await db.batch([
      db.prepare('DELETE FROM exclusions WHERE event_id = ? AND a_id IN (?, ?) AND b_id IN (?, ?)').bind(eventId, a, b, a, b),
      db.prepare('INSERT INTO exclusions (event_id, a_id, b_id, mutual) VALUES (?, ?, ?, 1)').bind(eventId, lo, hi),
    ])
  } else {
    await db.prepare('INSERT INTO exclusions (event_id, a_id, b_id, mutual) VALUES (?, ?, ?, 0)').bind(eventId, a, b).run()
  }
  return back()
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
    c.env.DB.prepare('SELECT a_id, b_id, mutual FROM exclusions WHERE event_id = ?').bind(eventId)
      .all<{ a_id: number; b_id: number; mutual: number }>(),
  ])
  const blocked = excl.flatMap((x): [number, number][] =>
    x.mutual ? [[x.a_id, x.b_id], [x.b_id, x.a_id]] : [[x.a_id, x.b_id]])
  try {
    const pairs = draw(people.map((p) => p.id), blocked)
    const insert = c.env.DB.prepare('INSERT INTO matches (event_id, giver_id, receiver_id) VALUES (?, ?, ?)')
    await c.env.DB.batch([clearMatches(c.env, eventId), ...[...pairs].map(([g, r]) => insert.bind(eventId, g, r))])
    flash(c, copy.admin.event.drawSucceeded)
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
  const message = drawn ? copy.emails.matchesDrawn : copy.emails.youreIn
  const results = await Promise.allSettled(people.map((p) =>
    sendEmail(c.env, p.email, message({ name: p.name, event: event.name, link }))))
  const failed = results.filter((r) => r.status === 'rejected')
  failed.forEach((r) => console.error((r as PromiseRejectedResult).reason))
  flash(c, copy.admin.event.emailsSent(results.length - failed.length, failed.length))
  return c.redirect(`/admin/e/${event.id}`)
})

app.post('/admin/e/:id/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM events WHERE id = ?').bind(Number(c.req.param('id'))).run()
  flash(c, copy.admin.dashboard.eventDeleted)
  return c.redirect('/admin/')
})

app.get('/admin/admins', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT email FROM admins ORDER BY email').all<{ email: string }>()
  const t = copy.admin.admins
  return Page(c, t.title, <>
    <ul>
      {results.map((a) => (
        <li>
          {a.email}{' '}
          {a.email !== c.get('email') && (
            <form class="inline" method="post" action="/admin/admins/delete">
              <input type="hidden" name="email" value={a.email} />
              <button class="secondary outline">{copy.admin.removeButton}</button>
            </form>
          )}
        </li>
      ))}
    </ul>
    <form method="post" action="/admin/admins" role="group">
      <input name="email" type="email" placeholder={t.emailPlaceholder} required />
      <button type="submit">{t.addButton}</button>
    </form>
    <p><a href="/admin/">{copy.admin.backToEvents}</a></p>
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
