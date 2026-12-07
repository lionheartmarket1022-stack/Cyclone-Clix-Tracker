# Roadmap

v1 is the tracker itself: auth, branded redirects, rotators, click stats, conversions, and reports. The items below are later work. They are not part of v1 and should not be folded in quietly.

## Shipped after v1

- Click id passthrough. A link can append its short click id (or replace `{click_id}`) so a network postback can attribute the sale. ClickBank uses the parameter `tid`. Postback and pixel accept that id or the click UUID.

## Next, in a sensible order

1. Netlify custom domain, and optional root-level slugs such as `/spring-sale`, after the owner approves the production cutover.
2. Link tags or campaign groups that only roll up links. Not a page-builder campaign.
3. Email password recovery and login alerts.
4. Daily rollup tables if the clicks table outgrows the free database tier.
5. Broader bot and datacenter lists, and an optional webhook when a conversion is recorded.
6. Multi-user accounts only if the owner asks.

## Seen elsewhere, not planned unless requested

These showed up while listing what a tracker product can include. They are separate products, not silent scope for this app.

- Opt-in, bridge, thank-you, and sales page builders, plus a catalog of page templates.
- Autoresponder connections.
- Page-level SEO controls, generated menus, dynamic paid-search headers, search-console submission, and legal-link helpers.
- Member areas: sections, progress, member login, downloads, video, and member stats.
- Expired-domain or “secret traffic” methods, ad walkthroughs, and training content.
- Dynamic image generation or product-graphic tools.
- Vendor-hosted SaaS, agency seats, reseller licenses, or a paid traffic add-on.
- Realtime websocket dashboards. v1 refreshes when the page loads or the filters change.
