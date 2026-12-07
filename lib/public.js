import { query } from "./db.js";
import { env } from "./env.js";
import { recordConversion, parseRevenue } from "./conversions.js";
import { applyClickId } from "./urls.js";
import { HttpError, errorResponse, json, text } from "./http.js";
import { safeEqual } from "./sign.js";

export const PIXEL_GIF = Uint8Array.from([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff,
  0xff, 0xff, 0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00,
  0x01, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b,
]);

function gif(status = 200) {
  return new Response(PIXEL_GIF, {
    status,
    headers: {
      "content-type": "image/gif",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
    },
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function clickIdFrom(request, context, pattern) {
  if (context.params?.click_id) return context.params.click_id;
  const match = new URL(request.url).pathname.match(pattern);
  return match ? match[1] : "";
}

async function loadClick(id) {
  const rows = await query(
    `SELECT c.id, c.public_id, c.used_fallback, c.utm_source, c.utm_medium, c.utm_campaign, c.utm_term, c.utm_content,
            c.subid1, c.subid2, c.subid3, c.subid4, c.subid5,
            l.fallback_url, l.redirect_status, l.disclosure_text, l.pass_click_id, l.click_id_param,
            s.disclosure_default_text,
            d.url AS destination_url
     FROM clicks c
     JOIN links l ON l.id = c.link_id
     JOIN settings s ON s.id = 1
     LEFT JOIN link_destinations d ON d.id = c.destination_id
     WHERE c.id = $1`,
    [id],
  );
  return rows[0] || null;
}

export async function handleDisclosure(request, context = {}) {
  if (request.method !== "GET" && request.method !== "HEAD") return text("Method not allowed", { status: 405 });
  const clickId = clickIdFrom(request, context, /^\/d\/([^/]+)\/?$/);
  if (!/^[0-9a-f-]{36}$/i.test(clickId)) return text("This page was not found.", { status: 404 });
  const click = await loadClick(clickId);
  if (!click) return text("This page was not found.", { status: 404 });
  const targetBase = click.destination_url || click.fallback_url;
  if (!targetBase) return text("This page was not found.", { status: 404 });
  const target = applyClickId(targetBase, {
    clickId: click.public_id,
    passClickId: Boolean(click.pass_click_id),
    param: click.click_id_param || "cid",
    stored: click,
  });
  const url = new URL(request.url);
  if (url.searchParams.get("continue") === "1") {
    return new Response(null, {
      status: 302,
      headers: {
        location: target,
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
      },
    });
  }
  const message = click.disclosure_text || click.disclosure_default_text;
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Before you continue</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #000; color: #fff;
      font-family: "Segoe UI", sans-serif; }
    main { width: min(560px, calc(100% - 32px)); background: #0A0F0A; border: 1px solid #004E0D; border-radius: 18px;
      padding: 28px 22px; box-shadow: 0 0 28px rgba(0,78,13,.35); }
    img { width: min(280px, 100%); height: auto; display: block; margin: 0 auto 12px; }
    h1 { font-size: 1.35rem; color: #F9E535; text-align: center; margin: 0 0 12px; }
    p { line-height: 1.5; color: #fff; }
    a { display: inline-block; margin-top: 8px; background: linear-gradient(#FFF238, #F9E535 40%, #AEA025);
      color: #1a1600; text-decoration: none; font-weight: 700; padding: 12px 18px; border-radius: 999px; }
  </style>
</head>
<body>
  <main>
    <img src="/brand/logo.png" alt="CyClone Clix Tracker" />
    <h1>Before you continue</h1>
    <p>${escapeHtml(message)}</p>
    <a href="?continue=1">Continue</a>
  </main>
</body>
</html>`;
  return new Response(request.method === "HEAD" ? null : html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function handlePixel(request, context = {}) {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, OPTIONS",
      },
    });
  }
  if (request.method !== "GET" && request.method !== "HEAD") return gif(405);
  const clickId = clickIdFrom(request, context, /^\/px\/([^/]+)\/?$/);
  const url = new URL(request.url);
  try {
    const revenue = url.searchParams.get("amount") ?? url.searchParams.get("rev") ?? url.searchParams.get("payout");
    parseRevenue(revenue);
    const result = await recordConversion({
      clickId,
      source: "pixel",
      revenue,
    });
    if (!result) return gif(404);
    return gif(200);
  } catch (err) {
    if (err instanceof HttpError && err.status === 400) return gif(400);
    console.error(err);
    return gif(500);
  }
}

function providedSecret(request, body) {
  const url = new URL(request.url);
  const header = request.headers.get("x-postback-secret") || "";
  const authorization = request.headers.get("authorization") || "";
  const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7).trim() : "";
  return String(body.secret || url.searchParams.get("secret") || header || bearer || "");
}

export async function handlePostback(request) {
  if (request.method !== "GET" && request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }
  let body = {};
  if (request.method === "POST") {
    const type = request.headers.get("content-type") || "";
    if (type.includes("application/json")) {
      try {
        body = await request.json();
      } catch {
        return json({ error: "Request body must be JSON." }, { status: 400 });
      }
      if (!body || typeof body !== "object") body = {};
    } else if (type.includes("application/x-www-form-urlencoded")) {
      body = Object.fromEntries(new URLSearchParams(await request.text()));
    }
  }
  const expected = env("POSTBACK_SECRET");
  const given = providedSecret(request, body);
  if (!expected || !given || !safeEqual(given, expected)) {
    return json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(request.url);
  const clickId = body.click_id || url.searchParams.get("click_id") || "";
  const revenue = body.amount ?? body.rev ?? body.payout
    ?? url.searchParams.get("amount") ?? url.searchParams.get("rev") ?? url.searchParams.get("payout");
  const txid = body.txid || url.searchParams.get("txid") || null;
  try {
    const result = await recordConversion({ clickId, source: "postback", revenue, txid });
    if (!result) return json({ error: "Unknown click" }, { status: 404 });
    const rows = await query("SELECT revenue, converted FROM clicks WHERE id = $1", [result.clickId]);
    return json({
      ok: true,
      duplicate: Boolean(result.duplicate),
      converted: rows[0]?.converted ?? false,
      revenue: rows[0] ? Number(rows[0].revenue) : 0,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
