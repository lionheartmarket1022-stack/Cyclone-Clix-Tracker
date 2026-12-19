# Changelog

## 1.1.0

- Shareable read-only client stats. Each link can publish `/s/{token}` with clicks, unique visitors, a daily chart, top countries, top cities, and recent locations.
- The public page and `GET /api/public/stats/:token` need no login. A missing or disabled token returns 404 and does not redirect to login. Revenue, destinations, referrers, IP hashes, and other links are omitted.
- Turning the share off hides the page. Regenerating the token invalidates the previous URL immediately.
- Schema: `migrations/003_public_stats.sql` adds `links.public_stats_enabled` and `links.public_stats_token`. `npm run migrate` applies every migration in order and is safe to re-run.

## 1.0.0

- First release of CyClone Clix Tracker.
- Single-operator login, short links, 301/302 redirects, and rotators (round-robin, weighted, sticky split test) with caps and a fallback URL.
- Edge geo on the redirect path, click logging, unique detection, and bot flagging without a separate destination for crawlers.
- Disclosure hop, network-warning acknowledgement, conversion pixel, and secret-keyed postback.
- Dashboard, source report, click log, and CSV export.
- Dark metallic gold and green UI using the product palette, with the logo on the login screen and in the shell.
