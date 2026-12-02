# CyClone Clix Tracker

Single-operator traffic rotator, click tracker, and branded link shortener. A short link such as `/l/spring-sale` is the public URL. Every visitor, including crawlers, is sent to the same destination. The app does not swap pages by visitor type.

## Stack

- Vite + React static UI
- Netlify Functions for the JSON API, disclosure hop, pixel, and postback
- Netlify Edge Function on `/l/:slug` to read `context.geo` (country, city, region) and pass it into the redirect
- Postgres via `DATABASE_URL`. Neon hosts (hostname contains `neon.tech`) use `@neondatabase/serverless`. Any other URL uses `pg`.

## Environment

Copy `.env.example` to `.env` for local development. In Netlify, set the same keys in the site UI. Do not commit real values.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `SESSION_SECRET` | HMAC key for the session cookie and the edge geo signature |
| `IP_HASH_SECRET` | HMAC key for the one-way client IP hash. Raw IPs are not stored. |
| `POSTBACK_SECRET` | Shared secret for `/pb` (`secret` query, `X-Postback-Secret`, or `Authorization: Bearer`) |
| `ADMIN_EMAIL` | Operator email, used only when the users table is empty |
| `ADMIN_PASSWORD` | Operator password, hashed with bcrypt before it is stored |
| `ADMIN_PASSWORD_HASH` | Optional bcrypt hash instead of `ADMIN_PASSWORD` |
| `APP_URL` | Public origin used in pixel and postback snippets |
| `BCRYPT_ROUNDS` | bcrypt cost, default 10 |

On the first login or `npm run seed`, if `users` is empty and the admin env vars are set, one operator row is created.

## Local setup

Requires Node 20+ and Postgres.

```bash
npm install
cp .env.example .env
# edit .env, then:
npm run migrate
npm run seed
npm run dev
```

`npm run dev` runs `netlify dev` on port 8888, with the Vite app and Functions/Edge Functions. Open `http://localhost:8888` and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

Migrations live in `migrations/` and are applied by `scripts/migrate.mjs`, which records filenames in `schema_migrations`. The command is safe to re-run.

## Tests

Acceptance tests use a separate database so they do not wipe the app database. The default URL is `postgres://ubuntu:cct@127.0.0.1:5432/cct_test`. Override it with `TEST_DATABASE_URL`.

```bash
npm test
```

The suite covers redirect selection (round-robin, weighted, sticky split test, caps, fallback), click logging, unique detection, bot flagging, pixel and postback attribution, auth (including rate limiting and password change), and CSV export.

## Deploy

1. Create a Neon project and copy its pooled connection string into the Netlify `DATABASE_URL` env var.
2. Set the rest of the variables from `.env.example` in the Netlify UI. Use long random values for the three secrets.
3. Connect this repo. The build command is `npm run build` and the publish directory is `dist` (`netlify.toml`).
4. Apply the schema against that database before the first login:

```bash
DATABASE_URL="postgres://…" npm run migrate
DATABASE_URL="postgres://…" npm run seed
```

Preview deploys use the same functions. Point `DATABASE_URL` at a separate Neon branch if you do not want preview traffic in the production database.

The logo used in the header, login screen, and favicon is `public/brand/logo.png`.

## Cloaking

A cloaked link is only a clean branded URL in front of an https destination. Rotators pick among that link's own destinations (or the fallback when every destination is capped or off). Bots are flagged for reporting and do not consume caps, but they are not sent to a different page.
