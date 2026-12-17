# pipedynasty
Apps for friends.

## Secret Santa

A small Secret Santa site that runs on Cloudflare Workers with D1.
- Everyone signs in with a one-time code sent to their email. There are no passwords.
- Emails go out through [Resend](https://resend.com).
- Admins are simply emails on the admin list.

**What participants can do**
- Join through a link.
- Keep a wishlist.
- Add a mailing address. Only their Santa and admins can see it.
- See who they're buying for after the draw.
- Get an email when their match updates their wishlist (at most once an hour).

**What admins can do**
- Create events and add or remove people.
- Set exclusions. A one-way exclusion means A can't give to B, but B can still draw A. A two-way exclusion means neither can draw the other.
- Draw or redraw matches.
- Email everyone.
- Manage other admins.

Admins never see who drew whom. Changing the roster after a draw clears the draw.

```
src/index.tsx   pages + routes
src/copy.ts     all user-facing text: pages, buttons, flash messages, emails
src/auth.ts     email one-time codes + signed-cookie session
src/email.ts    Resend (or console logging in dev)
src/draw.ts     matching (no self-matches, respects exclusions)
src/address.ts  mailing address validation + formatting
migrations/     D1 schema
```

### Local development

```sh
npm install
cp .dev.vars.example .dev.vars        # EMAIL_PROVIDER=console prints emails (and codes) to the terminal
npm run db:migrate:local
npx wrangler d1 execute secret-santa --local --command "INSERT INTO admins VALUES ('you@gmail.com')"
npm run dev                           # http://localhost:8787
npm test
```

### Deploying

You need a domain to send email from, about $10 a year through Cloudflare Registrar. It can also be the site's address.

1. **Resend** (free for up to 100 emails a day)
   1. Create an account.
   2. Add your domain and create the DNS records Resend shows you. If the domain is on Cloudflare, Resend can add them for you.
   3. Create an API key.
   4. In `wrangler.jsonc`, set `EMAIL_FROM` to an address on that domain, for example `Secret Santa <santa@yourdomain.com>`.

2. **Cloudflare** (free plan)
   ```sh
   npx wrangler login
   npx wrangler d1 create secret-santa      # paste the printed database_id into wrangler.jsonc
   npm run db:migrate:remote
   npx wrangler d1 execute secret-santa --remote --command "INSERT INTO admins VALUES ('you@gmail.com')"
   npx wrangler secret put COOKIE_SECRET    # any long random string, e.g. `openssl rand -hex 32`
   npx wrangler secret put RESEND_API_KEY
   npm run deploy                           # https://secret-santa.<your-subdomain>.workers.dev
   ```
   - Optional: attach your domain to the Worker in Cloudflare (Workers → your worker → Settings → Domains & Routes).
   - Optional: connect this repo under Settings → Builds so it deploys on every push.

**Cost:** the domain, about $10 a year. Everything else stays free at this scale.
