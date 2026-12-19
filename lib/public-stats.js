import { query } from "./db.js";
import { env } from "./env.js";
import { HttpError } from "./http.js";

const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
const RANGE_DAYS = { "7d": 7, "30d": 30, "90d": 90 };

function utcDay(date) {
  return date.toISOString().slice(0, 10);
}

function shiftUtcDay(day, delta) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function assertDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) {
    throw new HttpError(400, "Dates must be YYYY-MM-DD.");
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, "Dates must be YYYY-MM-DD.");
  }
}

// `range` wins when it is present. Otherwise explicit from/to are used.
// With neither, the window is the last 30 UTC days, inclusive.
export function resolvePublicStatsRange(params, { now = new Date(), earliest = null } = {}) {
  const today = utcDay(now);
  const range = params.get("range");
  if (range) {
    if (range === "all") {
      const from = earliest && earliest <= today ? earliest : today;
      return { from, to: today };
    }
    const days = RANGE_DAYS[range];
    if (!days) throw new HttpError(400, "Range must be 7d, 30d, 90d, or all.");
    return { from: shiftUtcDay(today, -(days - 1)), to: today };
  }
  const fromParam = params.get("from");
  const toParam = params.get("to");
  if (!fromParam && !toParam) {
    return { from: shiftUtcDay(today, -29), to: today };
  }
  const to = toParam || today;
  const from = fromParam || shiftUtcDay(to, -29);
  assertDay(from);
  assertDay(to);
  if (from > to) throw new HttpError(400, "The start date must be on or before the end date.");
  const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;
  if (span > 366) throw new HttpError(400, "Date range cannot exceed 366 days.");
  return { from, to };
}

function fillDays(from, to, rows) {
  const map = new Map(rows.map((row) => [row.day, row]));
  const out = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end) {
    const day = cursor.toISOString().slice(0, 10);
    const row = map.get(day);
    out.push(row ? { day, raw: Number(row.raw), uniques: Number(row.uniques) } : { day, raw: 0, uniques: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

function shareOf(clicks, total) {
  if (!total) return 0;
  return Math.round((clicks / total) * 10000) / 10000;
}

function appOrigin(request) {
  const configured = env("APP_URL").replace(/\/$/, "");
  if (configured) return configured;
  return new URL(request.url).origin;
}

const NOT_FOUND = () => new HttpError(404, "Stats link not found.");

export async function publicStats(token, url, request) {
  if (!TOKEN_RE.test(token || "")) throw NOT_FOUND();
  const rows = await query(
    `SELECT id, name, slug, public_stats_enabled
     FROM links
     WHERE public_stats_token = $1`,
    [token],
  );
  const link = rows[0];
  if (!link || link.public_stats_enabled !== true) throw NOT_FOUND();

  let earliest = null;
  if (url.searchParams.get("range") === "all") {
    const minRows = await query(
      `SELECT to_char((min(ts) AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day
       FROM clicks
       WHERE link_id = $1 AND is_bot = false`,
      [link.id],
    );
    earliest = minRows[0]?.day || null;
  }
  const { from, to } = resolvePublicStatsRange(url.searchParams, { earliest });
  // Bot-flagged clicks stay out, matching the dashboard default (bots hidden).
  const where = `link_id = $1
    AND is_bot = false
    AND ts >= ($2::timestamp AT TIME ZONE 'UTC')
    AND ts < (($3::timestamp + interval '1 day') AT TIME ZONE 'UTC')`;
  const params = [link.id, from, to];

  const [totalsRows, seriesRows, countryRows, cityRows, recentRows] = await Promise.all([
    query(
      `SELECT count(*)::int AS raw,
              count(*) FILTER (WHERE is_unique)::int AS uniques
       FROM clicks
       WHERE ${where}`,
      params,
    ),
    query(
      `SELECT to_char((ts AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day,
              count(*)::int AS raw,
              count(*) FILTER (WHERE is_unique)::int AS uniques
       FROM clicks
       WHERE ${where}
       GROUP BY 1
       ORDER BY 1`,
      params,
    ),
    query(
      `SELECT coalesce(nullif(btrim(country), ''), 'Unknown') AS country,
              count(*)::int AS clicks,
              count(*) FILTER (WHERE is_unique)::int AS uniques
       FROM clicks
       WHERE ${where}
       GROUP BY 1
       ORDER BY clicks DESC, country ASC
       LIMIT 12`,
      params,
    ),
    query(
      `SELECT coalesce(nullif(btrim(country), ''), 'Unknown') AS country,
              nullif(btrim(region), '') AS region,
              coalesce(nullif(btrim(city), ''), 'Unknown') AS city,
              count(*)::int AS clicks,
              count(*) FILTER (WHERE is_unique)::int AS uniques
       FROM clicks
       WHERE ${where}
       GROUP BY 1, 2, 3
       ORDER BY clicks DESC, city ASC, country ASC
       LIMIT 12`,
      params,
    ),
    query(
      `SELECT ts,
              coalesce(nullif(btrim(country), ''), 'Unknown') AS country,
              nullif(btrim(region), '') AS region,
              coalesce(nullif(btrim(city), ''), 'Unknown') AS city,
              device,
              browser,
              is_unique
       FROM clicks
       WHERE ${where}
       ORDER BY ts DESC, id DESC
       LIMIT 25`,
      params,
    ),
  ]);

  const raw = Number(totalsRows[0]?.raw || 0);
  const unique = Number(totalsRows[0]?.uniques || 0);
  const origin = appOrigin(request);
  return {
    link: {
      name: link.name,
      slug: link.slug,
      short_url: `${origin}/l/${link.slug}`,
    },
    from,
    to,
    totals: { raw, unique },
    series: fillDays(from, to, seriesRows),
    countries: countryRows.map((row) => ({
      country: row.country,
      clicks: row.clicks,
      uniques: row.uniques,
      share: shareOf(row.clicks, raw),
    })),
    cities: cityRows.map((row) => ({
      country: row.country,
      region: row.region,
      city: row.city,
      clicks: row.clicks,
      uniques: row.uniques,
      share: shareOf(row.clicks, raw),
    })),
    recent_clicks: recentRows.map((row) => ({
      ts: row.ts instanceof Date ? row.ts.toISOString() : new Date(row.ts).toISOString(),
      country: row.country,
      region: row.region,
      city: row.city,
      device: row.device,
      browser: row.browser,
      is_unique: row.is_unique,
    })),
  };
}
