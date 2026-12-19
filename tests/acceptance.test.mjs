import "./env.mjs";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { seedAdmin } from "../lib/auth.js";
import { handleApi } from "../lib/api.js";
import { closePool, query } from "../lib/db.js";
import { createLink, updateLink } from "../lib/links.js";
import { handleDisclosure, handlePixel, handlePostback } from "../lib/public.js";
import { handleRedirect } from "../lib/tracking.js";
import { migrate } from "../scripts/migrate.mjs";

const PASSWORD = process.env.ADMIN_PASSWORD;
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";
const GOOGLEBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const FACEBOOK = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";

function redirectBody(overrides = {}) {
  return {
    name: "Demo offer",
    slug: "demo-offer",
    type: "redirect",
    redirect_status: 302,
    network_warning_ack: true,
    destinations: [{ url: "https://example.com/offer", label: "Offer" }],
    ...overrides,
  };
}

async function hit(slug, { ua = CHROME, ip = "203.0.113.10", cookie = {}, query = "", geo, referrer } = {}) {
  const headers = { "user-agent": ua };
  if (referrer) headers.referer = referrer;
  const cookieHeader = Object.entries(cookie).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("; ");
  if (cookieHeader) headers.cookie = cookieHeader;
  const res = await handleRedirect(new Request(`https://tracker.example/l/${slug}${query}`, { headers }), {
    ip,
    params: { slug },
    geo: geo === null ? {} : geo || { city: "Austin", country: { code: "US" }, subdivision: { code: "TX" } },
  });
  const lines = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  const jar = {};
  for (const line of lines) {
    const pair = line.split(";")[0];
    const eq = pair.indexOf("=");
    jar[pair.slice(0, eq)] = decodeURIComponent(pair.slice(eq + 1));
  }
  return { status: res.status, location: res.headers.get("location"), jar, lines, body: await res.text() };
}

async function clicksFor(slug) {
  return query(
    `SELECT c.* FROM clicks c JOIN links l ON l.id = c.link_id WHERE l.slug = $1 ORDER BY c.ts ASC, c.id ASC`,
    [slug],
  );
}

async function signIn(ip = "203.0.113.8") {
  const res = await handleApi(
    new Request("https://tracker.example/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: PASSWORD }),
    }),
    { ip },
  );
  const data = await res.json();
  const lines = res.headers.getSetCookie();
  const sessionLine = lines.find((line) => line.startsWith("cct_session="));
  const pair = sessionLine.split(";")[0];
  const cookie = decodeURIComponent(pair.slice(pair.indexOf("=") + 1));
  return { status: res.status, data, cookie, lines };
}

function authed(path, { method = "GET", body, cookie, csrf, ip = "203.0.113.8" } = {}) {
  const headers = {};
  if (cookie) headers.cookie = `cct_session=${encodeURIComponent(cookie)}`;
  if (csrf) headers["x-csrf-token"] = csrf;
  if (body !== undefined) headers["content-type"] = "application/json";
  return handleApi(
    new Request(`https://tracker.example${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    { ip },
  );
}

describe("v1 acceptance", { concurrency: 1 }, () => {
  before(async () => {
    await migrate();
  });

  beforeEach(async () => {
    await query("TRUNCATE conversions, clicks, link_destinations, links, sessions, login_attempts, users RESTART IDENTITY CASCADE");
    await seedAdmin();
  });

  after(async () => {
    await closePool();
  });

  it("serves a slug only at its short link and rejects duplicates, reserved names, and bad characters", async () => {
    const link = await createLink(redirectBody());
    assert.equal(link.slug, "demo-offer");
    const ok = await hit("demo-offer");
    assert.equal(ok.status, 302);
    assert.equal(ok.location, "https://example.com/offer");
    const missing = await hit("other-offer");
    assert.equal(missing.status, 404);
    await assert.rejects(createLink(redirectBody()), /already in use/);
    await assert.rejects(createLink(redirectBody({ slug: "login" })), /reserved/);
    await assert.rejects(createLink(redirectBody({ slug: "Bad_Slug" })), /2–48/);
    await assert.rejects(createLink(redirectBody({ destinations: [{ url: "javascript:alert(1)" }] })), /https/);
  });

  it("honors 301 and 302, including a rotator explicitly set to 301", async () => {
    await createLink(redirectBody());
    assert.equal((await hit("demo-offer")).status, 302);
    const created = await createLink(redirectBody({ slug: "permanent", redirect_status: 301 }));
    assert.equal((await hit("permanent")).status, 301);
    await updateLink(created.id, redirectBody({ slug: "permanent", redirect_status: 302 }));
    assert.equal((await hit("permanent")).status, 302);
    await createLink(redirectBody({
      slug: "spin",
      type: "rotator",
      redirect_status: 301,
      rotation_mode: "round_robin",
      fallback_url: "https://example.com/fallback",
      destinations: [
        { url: "https://example.com/a", label: "A" },
        { url: "https://example.com/b", label: "B" },
      ],
    }));
    const spun = await hit("spin");
    assert.equal(spun.status, 301);
    assert.match(spun.location, /^https:\/\/example\.com\/(a|b)$/);
  });

  it("sends bots and browsers to the same destination and requires the network warning", async () => {
    await assert.rejects(createLink(redirectBody({ network_warning_ack: false })), /network warning/);
    await createLink(redirectBody());
    const bot = await hit("demo-offer", { ua: GOOGLEBOT, ip: "203.0.113.21" });
    const facebook = await hit("demo-offer", { ua: FACEBOOK, ip: "203.0.113.22" });
    const human = await hit("demo-offer", { ua: CHROME, ip: "203.0.113.23" });
    assert.equal(bot.location, "https://example.com/offer");
    assert.equal(facebook.location, bot.location);
    assert.equal(human.location, bot.location);
    assert.equal(bot.body.includes("safe page"), false);
  });

  it("shows one shared disclosure and logs a single click", async () => {
    await createLink(redirectBody({
      slug: "disclosed",
      disclosure_enabled: true,
      disclosure_text: "Commission notice for testers.",
    }));
    const first = await hit("disclosed", { ua: CHROME, ip: "203.0.113.30" });
    const second = await hit("disclosed", { ua: GOOGLEBOT, ip: "203.0.113.31" });
    assert.equal(first.status, 302);
    assert.match(first.location, /\/d\/[0-9a-f-]{36}$/i);
    assert.match(second.location, /\/d\/[0-9a-f-]{36}$/i);
    const pageA = await handleDisclosure(new Request(first.location));
    const pageB = await handleDisclosure(new Request(second.location));
    const htmlA = await pageA.text();
    const htmlB = await pageB.text();
    assert.match(htmlA, /Commission notice for testers\./);
    assert.match(htmlB, /Commission notice for testers\./);
    const cont = await handleDisclosure(new Request(`${first.location}?continue=1`));
    assert.equal(cont.status, 302);
    assert.equal(cont.headers.get("location"), "https://example.com/offer");
    const rows = await clicksFor("disclosed");
    assert.equal(rows.length, 2);
    const again = await clicksFor("disclosed");
    assert.equal(again.length, 2);
  });

  it("returns 404 for inactive and unknown slugs", async () => {
    const link = await createLink(redirectBody({ slug: "paused" }));
    await updateLink(link.id, redirectBody({ slug: "paused", is_active: false }));
    const paused = await hit("paused");
    assert.equal(paused.status, 404);
    assert.equal((await clicksFor("paused")).length, 0);
    assert.equal((await hit("missing-slug")).status, 404);
  });

  it("round-robins evenly, weights within tolerance, sticks split tests, and falls back after caps", async () => {
    await createLink(redirectBody({
      slug: "robin",
      type: "rotator",
      rotation_mode: "round_robin",
      fallback_url: "https://example.com/fallback",
      destinations: [
        { url: "https://example.com/a", label: "A" },
        { url: "https://example.com/b", label: "B" },
        { url: "https://example.com/c", label: "C" },
      ],
    }));
    for (let i = 0; i < 30; i += 1) {
      const res = await hit("robin", { ip: `203.0.113.${i + 1}`, ua: `${CHROME} ${i}` });
      assert.equal(res.status, 302);
    }
    const robin = await query(
      `SELECT d.label, count(*)::int AS n
       FROM clicks c JOIN link_destinations d ON d.id = c.destination_id
       JOIN links l ON l.id = c.link_id
       WHERE l.slug = 'robin' GROUP BY d.label ORDER BY d.label`,
    );
    assert.deepEqual(robin.map((row) => row.n), [10, 10, 10]);

    await createLink(redirectBody({
      slug: "weights",
      type: "rotator",
      rotation_mode: "weighted",
      fallback_url: "https://example.com/fallback",
      destinations: [
        { url: "https://example.com/heavy", label: "Heavy", weight: 3 },
        { url: "https://example.com/light", label: "Light", weight: 1 },
      ],
    }));
    for (let i = 0; i < 200; i += 1) await hit("weights", { ip: `198.51.100.${(i % 200) + 1}`, ua: `${CHROME} w${i}` });
    const weighted = await query(
      `SELECT d.label, count(*)::int AS n
       FROM clicks c JOIN link_destinations d ON d.id = c.destination_id
       JOIN links l ON l.id = c.link_id WHERE l.slug = 'weights' GROUP BY d.label`,
    );
    const heavy = weighted.find((row) => row.label === "Heavy").n / 200;
    const light = weighted.find((row) => row.label === "Light").n / 200;
    assert.ok(Math.abs(heavy - 0.75) <= 0.15, `heavy share ${heavy}`);
    assert.ok(Math.abs(light - 0.25) <= 0.15, `light share ${light}`);

    await createLink(redirectBody({
      slug: "sticky",
      type: "rotator",
      rotation_mode: "split_test",
      fallback_url: "https://example.com/fallback",
      destinations: [
        { url: "https://example.com/left", label: "Left" },
        { url: "https://example.com/right", label: "Right" },
      ],
    }));
    const first = await hit("sticky", { ip: "203.0.113.40", ua: CHROME });
    const stickyCookie = first.jar.cct_st_sticky;
    assert.ok(stickyCookie);
    for (let i = 0; i < 4; i += 1) await hit("sticky", { ip: "203.0.113.40", ua: CHROME, cookie: first.jar });
    const mine = await clicksFor("sticky");
    assert.ok(mine.every((row) => row.destination_id === mine[0].destination_id));
    const seen = new Set(mine.map((row) => row.destination_id));
    for (let i = 0; i < 24 && seen.size < 2; i += 1) {
      await hit("sticky", { ip: `203.0.113.${60 + i}`, ua: `${CHROME} split${i}` });
      const rows = await clicksFor("sticky");
      seen.add(rows.at(-1).destination_id);
    }
    assert.equal(seen.size, 2);
    await hit("sticky", { ip: "203.0.113.40", ua: CHROME, cookie: { cct_st_sticky: stickyCookie, cct_vid: first.jar.cct_vid } });
    const after = await clicksFor("sticky");
    assert.equal(after.at(-1).destination_id, mine[0].destination_id);

    await createLink(redirectBody({
      slug: "capped",
      type: "rotator",
      rotation_mode: "round_robin",
      fallback_url: "https://example.com/fallback",
      destinations: [
        { url: "https://example.com/a", label: "A", click_cap: 5 },
        { url: "https://example.com/b", label: "B", click_cap: 5 },
      ],
    }));
    for (let i = 0; i < 10; i += 1) await hit("capped", { ip: `203.0.114.${i + 1}` });
    const eleventh = await hit("capped", { ip: "203.0.114.40" });
    assert.equal(eleventh.location, "https://example.com/fallback");
    const cappedRows = await clicksFor("capped");
    assert.equal(cappedRows.at(-1).used_fallback, true);
    assert.equal(cappedRows.at(-1).destination_id, null);
    const perDest = await query(
      `SELECT d.label, count(*)::int AS n
       FROM clicks c JOIN link_destinations d ON d.id = c.destination_id
       JOIN links l ON l.id = c.link_id WHERE l.slug = 'capped' AND c.is_bot = false
       GROUP BY d.label ORDER BY d.label`,
    );
    assert.deepEqual(perDest.map((row) => row.n), [5, 5]);

    const gated = await createLink(redirectBody({
      slug: "gated",
      type: "rotator",
      rotation_mode: "round_robin",
      fallback_url: "https://example.com/fallback",
      destinations: [
        { url: "https://example.com/a", label: "A", click_cap: 1 },
        { url: "https://example.com/b", label: "B", click_cap: 1 },
      ],
    }));
    for (let i = 0; i < 4; i += 1) {
      const botHit = await hit("gated", { ua: GOOGLEBOT, ip: `203.0.115.${i + 1}` });
      assert.match(botHit.location, /^https:\/\/example\.com\/(a|b)$/);
    }
    const botRows = await clicksFor("gated");
    assert.ok(botRows.every((row) => row.is_bot && row.is_unique === false));
    const humanA = await hit("gated", { ip: "203.0.115.20" });
    const humanB = await hit("gated", { ip: "203.0.115.21" });
    const humanC = await hit("gated", { ip: "203.0.115.22" });
    assert.notEqual(humanA.location, "https://example.com/fallback");
    assert.notEqual(humanB.location, "https://example.com/fallback");
    assert.equal(humanC.location, "https://example.com/fallback");

    await query("UPDATE link_destinations SET is_active = false WHERE link_id = $1 AND label = 'B'", [gated.id]);
    await createLink(redirectBody({
      slug: "skip-off",
      type: "rotator",
      rotation_mode: "round_robin",
      fallback_url: "https://example.com/fallback",
      destinations: [
        { url: "https://example.com/a", label: "A" },
        { url: "https://example.com/b", label: "B" },
      ],
    }));
    const off = await query(
      `SELECT d.id FROM link_destinations d JOIN links l ON l.id = d.link_id WHERE l.slug = 'skip-off' AND d.label = 'B'`,
    );
    await query("UPDATE link_destinations SET is_active = false WHERE id = $1", [off[0].id]);
    for (let i = 0; i < 6; i += 1) await hit("skip-off", { ip: `203.0.116.${i + 1}` });
    const chosen = await query(
      `SELECT d.label FROM clicks c JOIN link_destinations d ON d.id = c.destination_id
       JOIN links l ON l.id = c.link_id WHERE l.slug = 'skip-off'`,
    );
    assert.ok(chosen.every((row) => row.label === "A"));
  });

  it("logs geo, referrer, device, and campaign fields, and separates unique from raw", async () => {
    await createLink(redirectBody({ slug: "stats" }));
    await hit("stats", {
      ip: "203.0.113.77",
      ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
      referrer: "https://www.news.example/story",
      query: "?utm_source=newsletter&utm_medium=email&utm_campaign=spring&utm_term=shoes&utm_content=hero&s1=alpha&s2=beta&s3=cee&s4=dee&s5=eee",
    });
    await hit("stats", {
      ip: "203.0.113.77",
      ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
    });
    const rows = await clicksFor("stats");
    assert.equal(rows.length, 2);
    assert.equal(rows[0].is_unique, true);
    assert.equal(rows[1].is_unique, false);
    assert.equal(rows[0].country, "US");
    assert.equal(rows[0].city, "Austin");
    assert.equal(rows[0].region, "TX");
    assert.equal(rows[0].referrer_host, "news.example");
    assert.equal(rows[0].device, "mobile");
    assert.equal(rows[0].browser, "safari");
    assert.equal(rows[0].utm_source, "newsletter");
    assert.equal(rows[0].utm_medium, "email");
    assert.equal(rows[0].utm_campaign, "spring");
    assert.equal(rows[0].utm_term, "shoes");
    assert.equal(rows[0].utm_content, "hero");
    assert.equal(rows[0].subid1, "alpha");
    assert.equal(rows[0].subid5, "eee");
    assert.ok(rows[0].ts instanceof Date);
    const columns = await query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'clicks' AND column_name = 'ip'`,
    );
    assert.equal(columns.length, 0);
    const dumped = JSON.stringify(rows);
    assert.equal(dumped.includes("203.0.113.77"), false);
    assert.match(rows[0].ip_hash, /^[0-9a-f]{64}$/);
    assert.notEqual(rows[0].ip_hash, "203.0.113.77");

    await query("UPDATE clicks SET ts = now() - interval '1 day' WHERE link_id = $1", [rows[0].link_id]);
    await hit("stats", {
      ip: "203.0.113.77",
      ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
    });
    const later = await clicksFor("stats");
    assert.equal(later.at(-1).is_unique, true);
  });

  it("flags bots, keeps them out of caps and default totals, and shows them when requested", async () => {
    await createLink(redirectBody({ slug: "bots" }));
    await hit("bots", { ua: GOOGLEBOT, ip: "203.0.113.90" });
    await hit("bots", { ua: CHROME, ip: "203.0.113.91" });
    const rows = await clicksFor("bots");
    assert.equal(rows[0].is_bot, true);
    assert.equal(rows[0].is_unique, false);
    const session = await signIn();
    const from = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    const to = new Date().toISOString().slice(0, 10);
    const hidden = await authed(`/api/dashboard?from=${from}&to=${to}`, session);
    const hiddenBody = await hidden.json();
    assert.equal(hiddenBody.totals.raw, 1);
    const shown = await authed(`/api/dashboard?from=${from}&to=${to}&bots=1`, session);
    const shownBody = await shown.json();
    assert.equal(shownBody.totals.raw, 2);
  });

  it("attributes pixel and postback revenue once", async () => {
    await createLink(redirectBody({ slug: "sale" }));
    await hit("sale", { ip: "203.0.113.70" });
    const click = (await clicksFor("sale"))[0];
    const before = await query("SELECT count(*)::int AS n FROM conversions");
    const denied = await handlePostback(new Request(`https://tracker.example/pb?click_id=${click.id}&payout=7&secret=wrong`));
    assert.equal(denied.status, 401);
    const afterDeny = await query("SELECT count(*)::int AS n FROM conversions");
    assert.equal(afterDeny[0].n, before[0].n);

    const pixel = await handlePixel(new Request(`https://tracker.example/px/${click.id}?rev=10.50`), { params: { click_id: click.id } });
    assert.equal(pixel.status, 200);
    assert.equal(pixel.headers.get("content-type"), "image/gif");
    assert.ok((await pixel.arrayBuffer()).byteLength > 20);
    let stored = await query("SELECT revenue, converted FROM clicks WHERE id = $1", [click.id]);
    assert.equal(Number(stored[0].revenue), 10.5);
    assert.equal(stored[0].converted, true);
    await handlePixel(new Request(`https://tracker.example/px/${click.id}?rev=99`), { params: { click_id: click.id } });
    stored = await query("SELECT revenue FROM clicks WHERE id = $1", [click.id]);
    assert.equal(Number(stored[0].revenue), 10.5);
    const pixelRows = await query("SELECT count(*)::int AS n FROM conversions WHERE click_id = $1 AND source = 'pixel'", [click.id]);
    assert.equal(pixelRows[0].n, 1);

    await hit("sale", { ip: "203.0.113.71", ua: `${CHROME} other` });
    const second = (await clicksFor("sale")).at(-1);
    const secret = process.env.POSTBACK_SECRET;
    const post = await handlePostback(new Request(`https://tracker.example/pb?click_id=${second.id}&payout=7&secret=${secret}`));
    assert.equal(post.status, 200);
    const postBody = await post.json();
    assert.equal(postBody.duplicate, false);
    assert.equal(postBody.revenue, 7);
    const repeat = await handlePostback(new Request(`https://tracker.example/pb?click_id=${second.id}&payout=7&secret=${secret}`));
    assert.equal((await repeat.json()).duplicate, true);
    const tx = await handlePostback(new Request(`https://tracker.example/pb?click_id=${second.id}&payout=3&txid=order-9&secret=${secret}`));
    assert.equal((await tx.json()).duplicate, false);
    const txAgain = await handlePostback(new Request(`https://tracker.example/pb?click_id=${second.id}&payout=8&txid=order-9&secret=${secret}`));
    assert.equal((await txAgain.json()).duplicate, true);
    const txCount = await query("SELECT count(*)::int AS n FROM conversions WHERE txid = 'order-9'");
    assert.equal(txCount[0].n, 1);
    const revenue = await query("SELECT revenue FROM clicks WHERE id = $1", [second.id]);
    assert.equal(Number(revenue[0].revenue), 10);

    const session = await signIn();
    const from = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    const to = new Date().toISOString().slice(0, 10);
    const board = await authed(`/api/dashboard?from=${from}&to=${to}&link_id=${click.link_id}`, session);
    const totals = (await board.json()).totals;
    assert.equal(totals.raw, 2);
    assert.equal(totals.conversions, 2);
    assert.equal(totals.revenue, 20.5);
    assert.equal(Number(totals.conversion_rate.toFixed(2)), 1);
    assert.equal(Number(totals.epc.toFixed(2)), 10.25);
  });

  it("filters the dashboard and matches the source report to the click log", async () => {
    const link = await createLink(redirectBody({ slug: "filtered" }));
    await hit("filtered", { ip: "203.0.113.50", geo: { city: "Austin", country: { code: "US" } }, query: "?utm_source=newsletter", referrer: "https://news.example/a" });
    await hit("filtered", { ip: "203.0.113.51", ua: `${CHROME} de`, geo: { city: "Berlin", country: { code: "DE" } }, query: "?utm_source=newsletter" });
    const old = (await clicksFor("filtered"))[0];
    await query("UPDATE clicks SET ts = now() - interval '40 days' WHERE id = $1", [old.id]);
    const session = await signIn();
    const today = new Date().toISOString().slice(0, 10);
    const narrow = await authed(`/api/dashboard?from=${today}&to=${today}`, session);
    const narrowBody = await narrow.json();
    assert.equal(narrowBody.totals.raw, 1);
    assert.equal(narrowBody.series.every((row) => row.day >= today && row.day <= today), true);
    const wideFrom = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);
    const wide = await authed(`/api/dashboard?from=${wideFrom}&to=${today}&country=US`, session);
    const wideBody = await wide.json();
    assert.equal(wideBody.totals.raw, 1);
    assert.equal(wideBody.top_countries[0].value, "US");
    const sources = await authed(`/api/reports/sources?from=${wideFrom}&to=${today}`, session);
    const report = await sources.json();
    const manual = await query(
      `SELECT count(*)::int AS clicks, count(*) FILTER (WHERE is_unique)::int AS uniques
       FROM clicks WHERE utm_source = 'newsletter' AND is_bot = false AND ts >= ($1::timestamp AT TIME ZONE 'UTC')`,
      [wideFrom],
    );
    const utm = report.utm_source.find((row) => row.value === "newsletter");
    assert.equal(utm.clicks, manual[0].clicks);
    assert.equal(utm.uniques, manual[0].uniques);
    const host = report.referrer_host.find((row) => row.value === "news.example");
    assert.equal(host.clicks, 1);

    const csvRes = await authed(`/api/export/clicks.csv?from=${wideFrom}&to=${today}`, session);
    const csv = await csvRes.text();
    const header = csv.split("\r\n")[0];
    assert.match(header, /^id,ts,link_slug,/);
    assert.match(csv, /filtered/);
    assert.match(csv, /newsletter/);
    assert.equal(csv.includes("203.0.113.50"), false);
    const sourceCsv = await authed(`/api/export/sources.csv?from=${wideFrom}&to=${today}`, session);
    const sourceText = await sourceCsv.text();
    assert.equal(sourceText.split("\r\n")[0], "group,value,clicks,uniques,conversions,revenue");
    assert.match(sourceText, /utm_source,newsletter/);
  });

  it("signs in with an httpOnly cookie, rate limits failures, logs out, and changes the password", async () => {
    const anon = await handleApi(new Request("https://tracker.example/api/links"));
    assert.equal(anon.status, 401);
    const dash = await handleApi(new Request("https://tracker.example/api/dashboard"));
    assert.equal(dash.status, 401);
    assert.equal(JSON.stringify(await dash.json()).includes("password"), false);

    const badKnown = await handleApi(new Request("https://tracker.example/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: "nope" }),
    }), { ip: "198.51.100.9" });
    const badUnknown = await handleApi(new Request("https://tracker.example/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "nobody@example.com", password: "nope" }),
    }), { ip: "198.51.100.10" });
    const badKnownBody = await badKnown.json();
    const badUnknownBody = await badUnknown.json();
    assert.equal(badKnown.status, 401);
    assert.equal(badKnownBody.error, "Invalid email or password.");
    assert.equal(badUnknownBody.error, badKnownBody.error);

    for (let i = 0; i < 8; i += 1) {
      await handleApi(new Request("https://tracker.example/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: "nope" }),
      }), { ip: "198.51.100.40" });
    }
    const limited = await handleApi(new Request("https://tracker.example/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: PASSWORD }),
    }), { ip: "198.51.100.40" });
    assert.equal(limited.status, 429);

    const session = await signIn("198.51.100.41");
    assert.equal(session.status, 200);
    assert.equal(session.data.email, "owner@example.com");
    const cookieLine = session.lines.find((line) => line.startsWith("cct_session="));
    assert.match(cookieLine, /HttpOnly/i);
    assert.match(cookieLine, /Secure/i);
    const me = await authed("/api/me", session);
    assert.equal((await me.json()).email, "owner@example.com");

    const noCsrf = await authed("/api/links", { method: "POST", body: redirectBody({ slug: "from-api" }), cookie: session.cookie });
    assert.equal(noCsrf.status, 403);
    const created = await authed("/api/links", {
      method: "POST",
      body: redirectBody({ slug: "from-api" }),
      cookie: session.cookie,
      csrf: session.data.csrf,
    });
    assert.equal(created.status, 201);

    const bye = await authed("/api/auth/logout", { method: "POST", body: {}, cookie: session.cookie, csrf: session.data.csrf });
    assert.equal(bye.status, 200);
    const afterOut = await authed("/api/me", { cookie: session.cookie });
    assert.equal(afterOut.status, 401);

    const nextSession = await signIn("198.51.100.42");
    const changed = await authed("/api/auth/password", {
      method: "POST",
      body: { current_password: PASSWORD, new_password: "brand-new-pass" },
      cookie: nextSession.cookie,
      csrf: nextSession.data.csrf,
    });
    assert.equal(changed.status, 200);
    const oldPassword = await handleApi(new Request("https://tracker.example/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: PASSWORD }),
    }), { ip: "198.51.100.70" });
    assert.equal(oldPassword.status, 401);
    const newPassword = await handleApi(new Request("https://tracker.example/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: "brand-new-pass" }),
    }), { ip: "198.51.100.71" });
    assert.equal(newPassword.status, 200);
  });

  it("returns accurate read-only client stats and hides private fields", async () => {
    await migrate();
    await query("DELETE FROM schema_migrations WHERE filename = $1", ["003_public_stats.sql"]);
    await migrate();
    const columns = await query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'links' AND column_name IN ('public_stats_enabled', 'public_stats_token')
       ORDER BY column_name`,
    );
    assert.deepEqual(columns.map((row) => row.column_name), ["public_stats_enabled", "public_stats_token"]);
    const index = await query("SELECT indexdef FROM pg_indexes WHERE indexname = 'links_public_stats_token_uq'");
    assert.match(index[0].indexdef, /UNIQUE/i);

    const link = await createLink(redirectBody({
      slug: "client-view",
      name: "Client Offer",
      public_stats_enabled: true,
    }));
    assert.equal(link.public_stats_enabled, true);
    assert.match(link.public_stats_token, /^[A-Za-z0-9_-]{24,}$/);

    await createLink(redirectBody({
      slug: "other-secret",
      name: "Other Secret Link",
      destinations: [{ url: "https://secret.example/offer", label: "Hidden" }],
      public_stats_enabled: true,
    }));
    await hit("other-secret", {
      ip: "203.0.113.99",
      geo: { city: "Oslo", country: { code: "NO" }, subdivision: { code: "03" } },
    });

    await hit("client-view", {
      ip: "203.0.113.10",
      geo: { city: "Austin", country: { code: "US" }, subdivision: { code: "TX" } },
      referrer: "https://secret-ref.example/a",
      query: "?utm_source=hidden-source",
    });
    await hit("client-view", {
      ip: "203.0.113.10",
      geo: { city: "Austin", country: { code: "US" }, subdivision: { code: "TX" } },
    });
    await hit("client-view", {
      ip: "203.0.113.11",
      ua: `${CHROME} de`,
      geo: { city: "Berlin", country: { code: "DE" }, subdivision: { code: "BE" } },
    });
    await hit("client-view", {
      ip: "203.0.113.12",
      geo: { city: "Dallas", country: { code: "US" }, subdivision: { code: "TX" } },
    });
    await hit("client-view", {
      ip: "203.0.113.13",
      geo: { city: "Nowhere", country: { code: "ZZ" }, subdivision: { code: "NA" } },
    });
    await hit("client-view", {
      ip: "203.0.113.14",
      ua: GOOGLEBOT,
      geo: { city: "Botville", country: { code: "US" }, subdivision: { code: "TX" } },
    });

    const rows = await clicksFor("client-view");
    const austinUnique = rows.find((row) => row.city === "Austin" && row.is_unique);
    const austinRepeat = rows.find((row) => row.city === "Austin" && !row.is_unique && !row.is_bot);
    const berlin = rows.find((row) => row.city === "Berlin");
    const dallas = rows.find((row) => row.city === "Dallas");
    const nowhere = rows.find((row) => row.city === "Nowhere");
    assert.ok(austinUnique && austinRepeat && berlin && dallas && nowhere);
    const today = new Date().toISOString().slice(0, 10);
    const yesterdayDate = new Date();
    yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
    const yesterday = yesterdayDate.toISOString().slice(0, 10);
    await query("UPDATE clicks SET ts = $2 WHERE id = $1", [austinUnique.id, `${today}T12:00:00.000Z`]);
    await query("UPDATE clicks SET ts = $2 WHERE id = $1", [austinRepeat.id, `${today}T12:05:00.000Z`]);
    await query("UPDATE clicks SET ts = $2 WHERE id = $1", [berlin.id, `${today}T12:10:00.000Z`]);
    await query("UPDATE clicks SET ts = $2 WHERE id = $1", [dallas.id, `${yesterday}T12:00:00.000Z`]);
    await query("UPDATE clicks SET ts = $2 WHERE id = $1", [nowhere.id, `${today}T12:15:00.000Z`]);
    await query("UPDATE clicks SET country = NULL, city = NULL, region = NULL WHERE id = $1", [nowhere.id]);
    await query("UPDATE clicks SET revenue = 88.88, converted = true WHERE id = $1", [berlin.id]);

    const res = await handleApi(new Request(`https://tracker.example/api/public/stats/${link.public_stats_token}`));
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control") || "", /private/);
    assert.match(res.headers.get("cache-control") || "", /no-store/);
    const body = await res.json();
    assert.deepEqual(Object.keys(body).sort(), ["cities", "countries", "from", "link", "recent_clicks", "series", "to", "totals"]);
    assert.deepEqual(Object.keys(body.link).sort(), ["name", "short_url", "slug"]);
    assert.equal(body.link.name, "Client Offer");
    assert.equal(body.link.slug, "client-view");
    assert.equal(body.link.short_url, "https://tracker.example/l/client-view");
    assert.deepEqual(Object.keys(body.totals).sort(), ["raw", "unique"]);
    assert.equal(body.totals.raw, 5);
    assert.equal(body.totals.unique, 4);
    assert.equal(body.series.length, 30);
    assert.equal(body.series.at(-1).day, today);
    assert.equal(body.series.at(-1).raw, 4);
    assert.equal(body.series.at(-1).uniques, 3);
    assert.equal(body.series.at(-2).day, yesterday);
    assert.equal(body.series.at(-2).raw, 1);
    assert.equal(body.series.at(-2).uniques, 1);
    assert.deepEqual(Object.keys(body.series[0]).sort(), ["day", "raw", "uniques"]);
    assert.deepEqual(body.countries.map((row) => [row.country, row.clicks, row.uniques, row.share]), [
      ["US", 3, 2, 0.6],
      ["DE", 1, 1, 0.2],
      ["Unknown", 1, 1, 0.2],
    ]);
    assert.deepEqual(body.cities.map((row) => [row.city, row.country, row.region, row.clicks, row.uniques, row.share]), [
      ["Austin", "US", "TX", 2, 1, 0.4],
      ["Berlin", "DE", "BE", 1, 1, 0.2],
      ["Dallas", "US", "TX", 1, 1, 0.2],
      ["Unknown", "Unknown", null, 1, 1, 0.2],
    ]);
    assert.equal(body.recent_clicks.length, 5);
    assert.deepEqual(Object.keys(body.recent_clicks[0]).sort(), ["browser", "city", "country", "device", "is_unique", "region", "ts"]);
    assert.equal(body.recent_clicks[0].city, "Unknown");
    assert.equal(body.recent_clicks[0].country, "Unknown");
    assert.equal(body.recent_clicks[0].region, null);
    assert.equal(body.recent_clicks[0].is_unique, true);
    assert.equal(body.recent_clicks[1].city, "Berlin");
    assert.equal(body.recent_clicks[1].device, "desktop");
    assert.equal(body.recent_clicks[1].browser, "chrome");
    assert.equal(body.recent_clicks[2].city, "Austin");
    assert.equal(body.recent_clicks[2].is_unique, false);
    assert.equal(body.recent_clicks.at(-1).city, "Dallas");

    const dumped = JSON.stringify(body);
    for (const secret of [
      "https://example.com/offer",
      "https://secret.example/offer",
      "Other Secret Link",
      "other-secret",
      "secret-ref.example",
      "hidden-source",
      "owner@example.com",
      "88.88",
      "Oslo",
      "Botville",
      CHROME,
      austinUnique.ip_hash,
      berlin.ip_hash,
      austinUnique.id,
      berlin.id,
      link.id,
    ]) {
      assert.equal(dumped.includes(secret), false, `leaked ${secret}`);
    }
    const keys = new Set();
    const walk = (value) => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) {
          keys.add(key);
          walk(child);
        }
      }
    };
    walk(body);
    for (const key of ["ip_hash", "revenue", "conversions", "epc", "destination_url", "fallback_url", "user_agent", "referrer", "utm_source", "email", "id", "is_bot"]) {
      assert.equal(keys.has(key), false, `key ${key}`);
    }

    const onlyYesterday = await handleApi(new Request(
      `https://tracker.example/api/public/stats/${link.public_stats_token}?from=${yesterday}&to=${yesterday}`,
    ));
    const yesterdayBody = await onlyYesterday.json();
    assert.equal(yesterdayBody.totals.raw, 1);
    assert.equal(yesterdayBody.totals.unique, 1);
    assert.equal(yesterdayBody.series.length, 1);
    assert.equal(yesterdayBody.cities[0].city, "Dallas");

    await query("UPDATE clicks SET ts = $2 WHERE id = $1", [dallas.id, `${utcDayOffset(-40)}T12:00:00.000Z`]);
    const recentWindow = await handleApi(new Request(`https://tracker.example/api/public/stats/${link.public_stats_token}?range=30d`));
    assert.equal((await recentWindow.json()).totals.raw, 4);
    const allTime = await handleApi(new Request(`https://tracker.example/api/public/stats/${link.public_stats_token}?range=all`));
    const allBody = await allTime.json();
    assert.equal(allBody.totals.raw, 5);
    assert.equal(allBody.from, utcDayOffset(-40));
    const week = await handleApi(new Request(`https://tracker.example/api/public/stats/${link.public_stats_token}?range=7d`));
    assert.equal((await week.json()).totals.raw, 4);

    const unknown = await handleApi(new Request("https://tracker.example/api/public/stats/not-a-real-token-value"));
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), { error: "Stats link not found." });
    const shortToken = await handleApi(new Request("https://tracker.example/api/public/stats/abc"));
    assert.equal(shortToken.status, 404);
    assert.deepEqual(await shortToken.json(), { error: "Stats link not found." });
    const fallback = await handleApi(new Request("https://tracker.example/api/public/stats/not-a-real-token-value/index.html"));
    assert.equal(fallback.status, 404);
    assert.deepEqual(await fallback.json(), { error: "Stats link not found." });
    assert.match(fallback.headers.get("cache-control") || "", /private, no-store/);
  });

  it("disables and rotates a client stats link without exposing it to anonymous mutations", async () => {
    const session = await signIn("203.0.113.80");
    const created = await authed("/api/links", {
      method: "POST",
      body: redirectBody({ slug: "share-me", name: "Share Me", public_stats_enabled: true }),
      cookie: session.cookie,
      csrf: session.data.csrf,
    });
    assert.equal(created.status, 201);
    const link = (await created.json()).link;
    assert.equal(link.public_stats_enabled, true);
    assert.match(link.public_stats_token, /^[A-Za-z0-9_-]{24}$/);
    const token = link.public_stats_token;

    const open = await handleApi(new Request(`https://tracker.example/api/public/stats/${token}`));
    assert.equal(open.status, 200);

    const noCsrf = await authed(`/api/links/${link.id}/public-stats/rotate`, {
      method: "POST",
      body: {},
      cookie: session.cookie,
    });
    assert.equal(noCsrf.status, 403);
    const anonRotate = await handleApi(new Request(`https://tracker.example/api/links/${link.id}/public-stats/rotate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }));
    assert.equal(anonRotate.status, 401);

    const disabled = await authed(`/api/links/${link.id}`, {
      method: "PATCH",
      body: redirectBody({ slug: "share-me", name: "Share Me", public_stats_enabled: false }),
      cookie: session.cookie,
      csrf: session.data.csrf,
    });
    assert.equal(disabled.status, 200);
    const disabledLink = (await disabled.json()).link;
    assert.equal(disabledLink.public_stats_enabled, false);
    assert.equal(disabledLink.public_stats_token, token);
    const hidden = await handleApi(new Request(`https://tracker.example/api/public/stats/${token}`));
    assert.equal(hidden.status, 404);
    assert.deepEqual(await hidden.json(), { error: "Stats link not found." });

    const reenabled = await authed(`/api/links/${link.id}`, {
      method: "PUT",
      body: redirectBody({ slug: "share-me", name: "Share Me", public_stats_enabled: true }),
      cookie: session.cookie,
      csrf: session.data.csrf,
    });
    assert.equal((await reenabled.json()).link.public_stats_token, token);
    const restored = await handleApi(new Request(`https://tracker.example/api/public/stats/${token}`));
    assert.equal(restored.status, 200);

    const rotated = await authed(`/api/links/${link.id}/public-stats/rotate`, {
      method: "POST",
      body: {},
      cookie: session.cookie,
      csrf: session.data.csrf,
    });
    assert.equal(rotated.status, 200);
    const nextToken = (await rotated.json()).link.public_stats_token;
    assert.match(nextToken, /^[A-Za-z0-9_-]{24}$/);
    assert.notEqual(nextToken, token);
    const oldGone = await handleApi(new Request(`https://tracker.example/api/public/stats/${token}`));
    assert.equal(oldGone.status, 404);
    assert.deepEqual(await oldGone.json(), { error: "Stats link not found." });
    const fresh = await handleApi(new Request(`https://tracker.example/api/public/stats/${nextToken}`));
    assert.equal(fresh.status, 200);
    assert.equal((await fresh.json()).link.slug, "share-me");
  });
});

function utcDayOffset(offset) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
