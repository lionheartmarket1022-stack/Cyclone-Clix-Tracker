# Features

CyClone Clix Tracker v1. Cloaking means a branded short URL. Every visitor of a link, including reviewers and crawlers, reaches the same destination.

## Shipped in v1

- Email and password login for one operator. Passwords are stored as bcrypt hashes. The session is an httpOnly cookie signed with `SESSION_SECRET`, with a 14-day sliding expiry. Login is rate-limited. State-changing API calls require a CSRF token. The operator can change the password in Settings. There is no email reset in v1.
- Short links at `/l/{slug}` with a display name. Slugs are 2–48 characters (`a-z`, `0-9`, hyphen) and reserved words are rejected.
- Per-link 301 or 302. The default is 302 so caches do not pin a rotator slot.
- Rotators with round-robin, weighted random, and sticky split tests. Split tests pin a visitor with `cct_st_{slug}`.
- Optional raw non-bot click caps per destination, then the required rotator fallback URL.
- Optional commission disclosure. When it is on, every visitor sees the same page and then continues to the destination already chosen. One click row is stored.
- A required acknowledgement that some affiliate networks prohibit cloaked or masked links. The dashboard badge shows when it was accepted.
- Click log: time (UTC), country and city from Netlify Edge `context.geo`, region, referrer, device, browser, OS, user agent, UTM fields, sub IDs (`s1`–`s5`, `sid`, `subid`), unique vs raw, bot flag, destination, and a one-way IP hash. The raw IP is discarded.
- Unique means the first non-bot hit for that link and visitor key on a UTC day. The visitor key is the `cct_vid` cookie, or an IP-hash plus user-agent fallback.
- Known crawler and empty user agents are stored as bots. They are left out of uniques, caps, split-test assignment, and default totals. An “include bots” filter shows them. They still follow the same redirect.
- Conversion pixel `GET /px/{click_id}?rev=` returns a 1×1 gif and is idempotent per click.
- Server postback `GET` or `POST /pb` with `POSTBACK_SECRET`, `click_id`, `rev` or `payout`, and an optional `txid`. A repeated `txid` does not double-count. Without a `txid`, the same click and amount is idempotent.
- Dashboard totals (raw, unique, conversions, revenue, conversion rate, EPC), a daily chart, and top links, countries, and sources.
- Filters for date range, link, country, source, device, and bots.
- Source report grouped by referrer host, UTM source, medium, campaign, and sub ID 1.
- CSV export of the filtered click log and the source report.
- Settings for the default disclosure text and a postback URL template. The secret value is not shown in the UI.

## Client stats links

An operator can turn on a read-only stats link for one short link. The URL is `/s/{token}`. The token is 24 URL-safe characters from `crypto.randomBytes(18)`. Anyone with the URL sees that link's name, click and unique totals, a daily chart, top countries, top cities, and the latest 25 visits (time, location, device). They do not see destinations, rotator targets, revenue, conversions, other links, IP hashes, referrers, or UTM values.

Bot-flagged clicks are left out, matching the dashboard default. The page needs no login. A missing or disabled token returns 404 and does not send the visitor to the login screen. Regenerating the token invalidates the old URL immediately. Turning the share off keeps the token stored, but the public page and `GET /api/public/stats/:token` answer 404 until it is turned on again.

Apply `migrations/003_public_stats.sql` with `npm run migrate` before using this feature. The migration is safe to re-run.

## Explicitly not in v1

See `ROADMAP.md`. Page builders, member areas, autoresponders, multi-user seats, and realtime dashboards are out of scope.
