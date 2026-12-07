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
- Settings for the default disclosure text and a postback URL template. The secret is shown masked. The full value stays in `POSTBACK_SECRET`.

## Click id passthrough

- Each link has `pass_click_id` and `click_id_param`. Links created before this change stay off (`pass_click_id` defaults to false in the database). The new-link form starts with the toggle on and the parameter set to `cid`. The parameter must match `[A-Za-z0-9_-]{1,32}`.
- The click row is inserted before the redirect is returned. The id written on the destination is that row's short public id: 16 letters and digits, at most 24, unique, and indexed. The original click UUID is unchanged.
- If a destination contains `{click_id}` anywhere, that token is replaced with the URL-encoded public id, including when the toggle is off. Rotator destinations and the fallback are handled the same way.
- Otherwise, when the toggle is on, the redirect sets `<click_id_param>=<public id>` on the query string. Other parameters and the fragment stay. An existing value for that parameter is replaced.
- Bot-flagged clicks still receive the id and stay flagged.
- `GET /px/{click_id}` and `GET` or `POST /pb` accept the short public id or the click UUID. `amount`, `rev`, and `payout` all set revenue. A repeated `txid` still does not double-count.
- Settings shows `/pb?click_id={tid}&amount={amount}&secret=` with the secret masked. For ClickBank, set the link parameter to `tid`.

## Explicitly not in v1

See `ROADMAP.md`. Page builders, member areas, autoresponders, multi-user seats, and realtime dashboards are out of scope.
