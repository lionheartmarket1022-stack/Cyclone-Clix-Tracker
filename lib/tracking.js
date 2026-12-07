import { withTransaction } from "./db.js";
import { env } from "./env.js";
import { detectBot } from "./bot.js";
import { parseUa } from "./ua.js";
import { chooseDestination } from "./rotator.js";
import { applyClickId, readTrackingParams, referrerHost } from "./urls.js";
import { parseCookies, serializeCookie, isSecureRequest, truncate, text } from "./http.js";
import { hmacHex, safeEqual, signGeo, geoPayload } from "./sign.js";
import crypto from "node:crypto";

function blank(value, max) {
  const clean = truncate(value, max);
  return clean;
}

function geoFromContext(context) {
  const geo = context?.geo || {};
  const country = typeof geo.country === "string" ? geo.country : geo.country?.code;
  return {
    country: blank(country, 8),
    city: blank(geo.city, 80),
    region: blank(geo.subdivision?.code || geo.region, 40),
  };
}

async function resolveVisitor(req, context) {
  const headerCountry = req.headers.get("x-cct-country") || "";
  const headerCity = req.headers.get("x-cct-city") || "";
  const headerRegion = req.headers.get("x-cct-region") || "";
  const headerIp = req.headers.get("x-cct-client-ip") || "";
  const signature = req.headers.get("x-cct-sig") || "";
  const secret = env("SESSION_SECRET");
  if (signature && secret && headerIp) {
    const expected = await signGeo(secret, {
      ip: headerIp,
      country: headerCountry,
      city: headerCity,
      region: headerRegion,
    });
    if (safeEqual(signature, expected)) {
      return {
        ip: headerIp,
        geo: {
          country: blank(headerCountry, 8),
          city: blank(headerCity, 80),
          region: blank(headerRegion, 40),
        },
      };
    }
  }
  return {
    ip: context?.ip || "unknown",
    geo: geoFromContext(context),
  };
}

function cookie(name, value, req, maxAge) {
  return serializeCookie(name, value, {
    maxAge,
    secure: isSecureRequest(req),
    httpOnly: true,
  });
}

export async function handleRedirect(request, context = {}) {
  if (request.method !== "GET") {
    return text("Method not allowed", { status: 405 });
  }
  const url = new URL(request.url);
  let slug = context.params?.slug;
  if (!slug) {
    const match = url.pathname.match(/^\/l\/([^/]+)\/?$/);
    slug = match ? decodeURIComponent(match[1]) : "";
  }
  slug = String(slug || "").trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])$/.test(slug)) {
    return text("This short link was not found.", { status: 404 });
  }

  const { ip, geo } = await resolveVisitor(request, context);
  const ipSecret = env("IP_HASH_SECRET");
  if (!ipSecret) throw new Error("IP_HASH_SECRET is not set");
  const userAgent = truncate(request.headers.get("user-agent"), 400) || "";
  const ipHash = await hmacHex(ipSecret, ip || "unknown");
  const cookies = parseCookies(request);
  const fallbackVisitor = (await hmacHex(ipSecret, `${ipHash}\n${userAgent}`)).slice(0, 32);
  const cookieVisitor = cookies.cct_vid && /^[a-z0-9_-]{16,64}$/i.test(cookies.cct_vid) ? cookies.cct_vid : "";
  const visitorKey = cookieVisitor || fallbackVisitor;
  const stickyRaw = cookies[`cct_st_${slug}`] || "";
  const stickyId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(stickyRaw) ? stickyRaw : null;
  const tracking = readTrackingParams(url.searchParams);
  const referrer = truncate(request.headers.get("referer") || request.headers.get("referrer"), 500);
  const parsed = parseUa(userAgent);

  const recorded = await withTransaction(async (client) => {
    const linkResult = await client.query("SELECT * FROM links WHERE slug = $1 FOR UPDATE", [slug]);
    const link = linkResult.rows[0];
    if (!link || !link.is_active) return { missing: true };
    const destResult = await client.query(
      `SELECT id, label, url, weight, click_cap, is_active, sort_order
       FROM link_destinations
       WHERE link_id = $1
       ORDER BY sort_order ASC, created_at ASC`,
      [link.id],
    );
    const countResult = await client.query(
      `SELECT destination_id, count(*)::int AS n
       FROM clicks
       WHERE link_id = $1 AND is_bot = false AND used_fallback = false AND destination_id IS NOT NULL
       GROUP BY destination_id`,
      [link.id],
    );
    const counts = new Map(countResult.rows.map((row) => [String(row.destination_id), row.n]));
    const isBot = Boolean(link.bot_filter_enabled) && detectBot(userAgent);
    const choice = chooseDestination({
      link,
      destinations: destResult.rows,
      counts,
      isBot,
      stickyId,
      rng: (total) => crypto.randomInt(1, total + 1),
    });
    if (!choice) return { missing: true };

    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${link.id}:${visitorKey}`]);
    let isUnique = false;
    if (!isBot) {
      const prior = await client.query(
        `SELECT 1
         FROM clicks
         WHERE link_id = $1
           AND visitor_key = $2
           AND is_bot = false
           AND (ts AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date
         LIMIT 1`,
        [link.id, visitorKey],
      );
      isUnique = prior.rowCount === 0;
    }

    const inserted = await insertClick(client, [
      link.id,
      choice.destination ? choice.destination.id : null,
      choice.usedFallback,
      geo.country ? geo.country.toUpperCase() : null,
      geo.city,
      geo.region,
      referrer,
      referrerHost(referrer),
      parsed.device,
      parsed.browser,
      parsed.os,
      userAgent || null,
      ipHash,
      visitorKey,
      tracking.utm_source,
      tracking.utm_medium,
      tracking.utm_campaign,
      tracking.utm_term,
      tracking.utm_content,
      tracking.subid1,
      tracking.subid2,
      tracking.subid3,
      tracking.subid4,
      tracking.subid5,
      isUnique,
      isBot,
    ]);

    if (choice.advance) {
      await client.query("UPDATE links SET rr_cursor = $2, updated_at = now() WHERE id = $1", [
        link.id,
        choice.nextCursor,
      ]);
    }

    const base = choice.usedFallback ? choice.url : choice.destination.url;
    const clickRow = inserted;
    return {
      clickId: clickRow.id,
      publicId: clickRow.public_id,
      status: Number(link.redirect_status) || 302,
      disclosure: Boolean(link.disclosure_enabled),
      location: applyClickId(base, {
        clickId: clickRow.public_id,
        passClickId: Boolean(link.pass_click_id),
        param: link.click_id_param || "cid",
        searchParams: url.searchParams,
      }),
      setVisitor: visitorKey !== cookieVisitor,
      visitorKey,
      setSticky: Boolean(choice.setSticky),
      stickyDestination: choice.destination ? choice.destination.id : null,
    };
  });

  if (recorded.missing) return text("This short link was not found.", { status: 404 });

  const origin = new URL(request.url).origin;
  const disclosureHop = recorded.disclosure;
  const location = disclosureHop ? `${origin}/d/${recorded.clickId}` : recorded.location;
  const status = disclosureHop ? 302 : recorded.status;
  const headers = new Headers({
    location,
    "cache-control": status === 302 ? "no-store" : "public, max-age=3600",
    "referrer-policy": "no-referrer",
  });
  if (recorded.setVisitor) headers.append("set-cookie", cookie("cct_vid", recorded.visitorKey, request, 60 * 60 * 24 * 365));
  if (recorded.setSticky && recorded.stickyDestination) {
    headers.append("set-cookie", cookie(`cct_st_${slug}`, recorded.stickyDestination, request, 60 * 60 * 24 * 30));
  }
  return new Response("Redirecting.", { status, headers });
}

const INSERT_CLICK = `INSERT INTO clicks (
  link_id, destination_id, used_fallback, country, city, region, referrer, referrer_host,
  device, browser, os, user_agent, ip_hash, visitor_key,
  utm_source, utm_medium, utm_campaign, utm_term, utm_content,
  subid1, subid2, subid3, subid4, subid5, is_unique, is_bot, public_id
) VALUES (
  $1,$2,$3,$4,$5,$6,$7,$8,
  $9,$10,$11,$12,$13,$14,
  $15,$16,$17,$18,$19,
  $20,$21,$22,$23,$24,$25,$26,$27
) RETURNING id, public_id`;

async function insertClick(client, values) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const publicId = crypto.randomBytes(8).toString("hex");
    await client.query("SAVEPOINT cct_click");
    try {
      const inserted = await client.query(INSERT_CLICK, [...values, publicId]);
      await client.query("RELEASE SAVEPOINT cct_click");
      return inserted.rows[0];
    } catch (err) {
      await client.query("ROLLBACK TO SAVEPOINT cct_click");
      if (err.code !== "23505") throw err;
    }
  }
  throw new Error("Could not allocate a click id");
}

export { geoPayload };
