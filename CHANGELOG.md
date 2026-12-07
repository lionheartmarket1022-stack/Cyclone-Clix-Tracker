# Changelog

## 1.1.0

- Links can pass a short click id to the destination. Existing links stay off. New links start with the toggle on and the parameter `cid`. Set the parameter to `tid` for ClickBank. A `{click_id}` token in the destination is replaced even when the toggle is off, including rotator URLs.
- The id on the URL is the public id stored on the click row. Postback and pixel accept that id or the click UUID. Repeated `txid` values still do not double-count. Bot clicks stay flagged and still carry an id.
- Settings shows the postback URL with `{tid}` and `{amount}`, and the secret masked.

## 1.0.0

- First release of CyClone Clix Tracker.
- Single-operator login, short links, 301/302 redirects, and rotators (round-robin, weighted, sticky split test) with caps and a fallback URL.
- Edge geo on the redirect path, click logging, unique detection, and bot flagging without a separate destination for crawlers.
- Disclosure hop, network-warning acknowledgement, conversion pixel, and secret-keyed postback.
- Dashboard, source report, click log, and CSV export.
- Dark metallic gold and green UI using the product palette, with the logo on the login screen and in the shell.
