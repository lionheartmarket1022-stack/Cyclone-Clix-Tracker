import { query } from "./db.js";
import { HttpError, money } from "./http.js";

export function parseFilters(url) {
  const params = url.searchParams;
  const today = new Date();
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 29);
  const from = params.get("from") || start.toISOString().slice(0, 10);
  const to = params.get("to") || today.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw new HttpError(400, "Dates must be YYYY-MM-DD.");
  }
  if (from > to) throw new HttpError(400, "The start date must be on or before the end date.");
  const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;
  if (span > 366) throw new HttpError(400, "Date range cannot exceed 366 days.");
  const linkId = params.get("link_id") || "";
  if (linkId && !/^[0-9a-f-]{36}$/i.test(linkId)) throw new HttpError(400, "Unknown link filter.");
  const country = params.get("country") || "";
  if (country && !/^[A-Za-z]{2}$/.test(country)) throw new HttpError(400, "Country must be a 2-letter code.");
  const device = params.get("device") || "";
  if (device && !["desktop", "mobile", "tablet", "other"].includes(device)) {
    throw new HttpError(400, "Unknown device filter.");
  }
  const source = params.get("source") ? String(params.get("source")).slice(0, 100) : "";
  const bots = params.get("bots") === "1" || params.get("bots") === "true";
  const limit = Math.min(200, Math.max(1, Number(params.get("limit")) || 50));
  const offset = Math.min(100000, Math.max(0, Number(params.get("offset")) || 0));
  return {
    from,
    to,
    linkId: linkId || null,
    country: country ? country.toUpperCase() : null,
    device: device || null,
    source: source || null,
    bots,
    limit,
    offset: Number.isFinite(offset) ? offset : 0,
  };
}

function buildWhere(filters, col = (name) => name) {
  const clauses = [
    `${col("ts")} >= ($1::timestamp AT TIME ZONE 'UTC')`,
    `${col("ts")} < (($2::timestamp + interval '1 day') AT TIME ZONE 'UTC')`,
  ];
  const params = [filters.from, filters.to];
  if (!filters.bots) clauses.push(`${col("is_bot")} = false`);
  if (filters.linkId) {
    params.push(filters.linkId);
    clauses.push(`${col("link_id")} = $${params.length}`);
  }
  if (filters.country) {
    params.push(filters.country);
    clauses.push(`${col("country")} = $${params.length}`);
  }
  if (filters.device) {
    params.push(filters.device);
    clauses.push(`${col("device")} = $${params.length}`);
  }
  if (filters.source) {
    params.push(`%${filters.source.replace(/[\\%_]/g, "\\$&")}%`);
    clauses.push(
      `(coalesce(${col("utm_source")}, '') ILIKE $${params.length} ESCAPE '\\' OR coalesce(${col("referrer_host")}, '') ILIKE $${params.length} ESCAPE '\\')`,
    );
  }
  return { sql: clauses.join(" AND "), params };
}

function presentClick(row) {
  return {
    id: row.id,
    ts: row.ts,
    link_id: row.link_id,
    link_slug: row.link_slug,
    link_name: row.link_name,
    destination_label: row.destination_label,
    destination_url: row.destination_url,
    used_fallback: row.used_fallback,
    country: row.country,
    city: row.city,
    region: row.region,
    referrer: row.referrer,
    referrer_host: row.referrer_host,
    device: row.device,
    browser: row.browser,
    os: row.os,
    user_agent: row.user_agent,
    utm_source: row.utm_source,
    utm_medium: row.utm_medium,
    utm_campaign: row.utm_campaign,
    utm_term: row.utm_term,
    utm_content: row.utm_content,
    subid1: row.subid1,
    subid2: row.subid2,
    subid3: row.subid3,
    subid4: row.subid4,
    subid5: row.subid5,
    is_unique: row.is_unique,
    is_bot: row.is_bot,
    converted: row.converted,
    revenue: money(row.revenue),
  };
}

const CLICK_SELECT = `
  SELECT c.id, c.ts, c.link_id, c.used_fallback, c.country, c.city, c.region, c.referrer, c.referrer_host,
         c.device, c.browser, c.os, c.user_agent,
         c.utm_source, c.utm_medium, c.utm_campaign, c.utm_term, c.utm_content,
         c.subid1, c.subid2, c.subid3, c.subid4, c.subid5,
         c.is_unique, c.is_bot, c.converted, c.revenue,
         l.slug AS link_slug, l.name AS link_name,
         d.label AS destination_label, d.url AS destination_url
  FROM clicks c
  JOIN links l ON l.id = c.link_id
  LEFT JOIN link_destinations d ON d.id = c.destination_id
`;

export async function listClicks(filters) {
  const { sql, params } = buildWhere(filters, (name) => `c.${name}`);
  const total = await query(`SELECT count(*)::int AS n FROM clicks c WHERE ${sql}`, params);
  const rows = await query(
    `${CLICK_SELECT} WHERE ${sql} ORDER BY c.ts DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, filters.limit, filters.offset],
  );
  return { total: total[0].n, clicks: rows.map(presentClick) };
}

export async function clickExportRows(filters) {
  const wide = { ...filters, limit: 5000, offset: 0 };
  const { sql, params } = buildWhere(wide, (name) => `c.${name}`);
  const rows = await query(`${CLICK_SELECT} WHERE ${sql} ORDER BY c.ts DESC LIMIT 5000`, params);
  return rows.map((row) => {
    const presented = presentClick(row);
    return {
      ...presented,
      ts: presented.ts instanceof Date ? presented.ts.toISOString() : presented.ts,
      revenue: money(presented.revenue).toFixed(2),
      used_fallback: presented.used_fallback ? "true" : "false",
      is_unique: presented.is_unique ? "true" : "false",
      is_bot: presented.is_bot ? "true" : "false",
      converted: presented.converted ? "true" : "false",
    };
  });
}

function fillDays(from, to, rows) {
  const map = new Map(rows.map((row) => [row.day, row]));
  const out = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end) {
    const day = cursor.toISOString().slice(0, 10);
    const row = map.get(day);
    out.push(
      row || { day, raw: 0, uniques: 0, conversions: 0, revenue: 0 },
    );
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

async function grouped(filters, expression) {
  const { sql, params } = buildWhere(filters);
  const rows = await query(
    `SELECT ${expression} AS value,
            count(*)::int AS clicks,
            count(*) FILTER (WHERE is_unique)::int AS uniques,
            count(*) FILTER (WHERE converted)::int AS conversions,
            coalesce(sum(revenue), 0) AS revenue
     FROM clicks
     WHERE ${sql}
     GROUP BY 1
     ORDER BY clicks DESC, value ASC
     LIMIT 100`,
    params,
  );
  return rows.map((row) => ({
    value: row.value,
    clicks: row.clicks,
    uniques: row.uniques,
    conversions: row.conversions,
    revenue: money(row.revenue),
  }));
}

export async function sourceReport(filters) {
  const [referrer, utmSource, utmMedium, utmCampaign, subid] = await Promise.all([
    grouped(filters, "coalesce(nullif(referrer_host, ''), '(direct)')"),
    grouped(filters, "coalesce(nullif(utm_source, ''), '(none)')"),
    grouped(filters, "coalesce(nullif(utm_medium, ''), '(none)')"),
    grouped(filters, "coalesce(nullif(utm_campaign, ''), '(none)')"),
    grouped(filters, "coalesce(nullif(subid1, ''), '(none)')"),
  ]);
  return {
    referrer_host: referrer,
    utm_source: utmSource,
    utm_medium: utmMedium,
    utm_campaign: utmCampaign,
    subid1: subid,
  };
}

export function sourceRowsForCsv(report) {
  const rows = [];
  for (const [group, items] of Object.entries(report)) {
    for (const item of items) {
      rows.push({
        group,
        value: item.value,
        clicks: item.clicks,
        uniques: item.uniques,
        conversions: item.conversions,
        revenue: item.revenue.toFixed(2),
      });
    }
  }
  return rows;
}

export async function dashboard(filters) {
  const { sql, params } = buildWhere(filters);
  const totalsRows = await query(
    `SELECT count(*)::int AS raw,
            count(*) FILTER (WHERE is_unique)::int AS uniques,
            count(*) FILTER (WHERE converted)::int AS conversions,
            coalesce(sum(revenue), 0) AS revenue
     FROM clicks
     WHERE ${sql}`,
    params,
  );
  const totals = totalsRows[0];
  const raw = totals.raw;
  const revenue = money(totals.revenue);
  const seriesRows = await query(
    `SELECT to_char((ts AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day,
            count(*)::int AS raw,
            count(*) FILTER (WHERE is_unique)::int AS uniques,
            count(*) FILTER (WHERE converted)::int AS conversions,
            coalesce(sum(revenue), 0) AS revenue
     FROM clicks
     WHERE ${sql}
     GROUP BY 1
     ORDER BY 1`,
    params,
  );
  const series = fillDays(filters.from, filters.to, seriesRows).map((row) => ({
    day: row.day,
    raw: Number(row.raw),
    uniques: Number(row.uniques),
    conversions: Number(row.conversions),
    revenue: money(row.revenue),
  }));
  const linkWhere = buildWhere(filters, (name) => `c.${name}`);
  const topLinks = await query(
    `SELECT l.id, l.name, l.slug,
            count(*)::int AS clicks,
            count(*) FILTER (WHERE c.is_unique)::int AS uniques,
            count(*) FILTER (WHERE c.converted)::int AS conversions,
            coalesce(sum(c.revenue), 0) AS revenue
     FROM clicks c
     JOIN links l ON l.id = c.link_id
     WHERE ${linkWhere.sql}
     GROUP BY l.id
     ORDER BY clicks DESC
     LIMIT 8`,
    linkWhere.params,
  );
  const topCountries = await grouped(filters, "coalesce(nullif(country, ''), '??')");
  const topSources = await grouped(
    filters,
    "coalesce(nullif(utm_source, ''), nullif(referrer_host, ''), '(direct)')",
  );
  return {
    from: filters.from,
    to: filters.to,
    totals: {
      raw,
      unique: totals.uniques,
      conversions: totals.conversions,
      revenue,
      conversion_rate: raw ? totals.conversions / raw : 0,
      epc: raw ? revenue / raw : 0,
    },
    series,
    top_links: topLinks.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      clicks: row.clicks,
      uniques: row.uniques,
      conversions: row.conversions,
      revenue: money(row.revenue),
    })),
    top_countries: topCountries.slice(0, 8),
    top_sources: topSources.slice(0, 8),
  };
}
