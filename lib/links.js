import { randomBytes } from "node:crypto";
import { query, withTransaction } from "./db.js";
import { HttpError, money } from "./http.js";
import { validateHttpsUrl, validateSlug } from "./slug.js";

export function generatePublicStatsToken() {
  return randomBytes(18).toString("base64url");
}

function isStatsTokenConflict(err) {
  const text = `${err?.constraint || ""} ${err?.detail || ""}`;
  return err?.code === "23505" && text.includes("public_stats_token");
}

function intOrNull(value, label, { min = 1, max = 10000000 } = {}) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `${label} must be a whole number from ${min} to ${max}.`);
  }
  return n;
}

export function normalizeLinkInput(body, { partial = false } = {}) {
  const name = String(body.name || "").trim();
  if (!name || name.length > 120) throw new HttpError(400, "Name must be 1–120 characters.");
  const slug = validateSlug(body.slug);
  const type = body.type === "rotator" ? "rotator" : body.type === "redirect" ? "redirect" : null;
  if (!type) throw new HttpError(400, "Type must be redirect or rotator.");
  let redirectStatus = body.redirect_status == null ? 302 : Number(body.redirect_status);
  if (redirectStatus !== 301 && redirectStatus !== 302) {
    throw new HttpError(400, "Redirect status must be 301 or 302.");
  }
  let rotationMode = null;
  if (type === "rotator") {
    rotationMode = body.rotation_mode || "round_robin";
    if (!["round_robin", "weighted", "split_test"].includes(rotationMode)) {
      throw new HttpError(400, "Rotation mode must be round_robin, weighted, or split_test.");
    }
  }
  const fallbackRaw = body.fallback_url == null ? "" : String(body.fallback_url).trim();
  const fallbackUrl = fallbackRaw ? validateHttpsUrl(fallbackRaw, "Fallback URL") : null;
  if (type === "rotator" && !fallbackUrl) {
    throw new HttpError(400, "A rotator needs an https fallback URL.");
  }
  if (body.network_warning_ack !== true) {
    throw new HttpError(400, "Confirm the network warning before saving a cloaked link.");
  }
  const destinations = Array.isArray(body.destinations) ? body.destinations : null;
  if (!destinations) throw new HttpError(400, "Add at least one destination.");
  const cleanDestinations = destinations.map((dest, index) => {
    const url = validateHttpsUrl(dest?.url, "Destination");
    const weight = intOrNull(dest?.weight == null || dest.weight === "" ? 1 : dest.weight, "Weight", {
      min: 1,
      max: 1000,
    });
    return {
      id: dest?.id || null,
      label: dest?.label ? String(dest.label).trim().slice(0, 80) : null,
      url,
      weight: weight || 1,
      click_cap: intOrNull(dest?.click_cap, "Click cap"),
      is_active: dest?.is_active !== false,
      sort_order: index,
    };
  });
  const activeCount = cleanDestinations.filter((dest) => dest.is_active).length;
  if (type === "redirect" && cleanDestinations.length !== 1) {
    throw new HttpError(400, "A direct link needs exactly one destination.");
  }
  if (type === "redirect" && activeCount !== 1) {
    throw new HttpError(400, "A direct link needs one active destination.");
  }
  if (type === "rotator" && cleanDestinations.length < 2) {
    throw new HttpError(400, "A rotator needs at least two destinations.");
  }
  if (type === "rotator" && activeCount < 2) {
    throw new HttpError(400, "A rotator needs at least two active destinations.");
  }
  const disclosureText = body.disclosure_text == null || String(body.disclosure_text).trim() === ""
    ? null
    : String(body.disclosure_text).trim().slice(0, 2000);
  return {
    name,
    slug,
    type,
    redirect_status: redirectStatus,
    rotation_mode: rotationMode,
    fallback_url: fallbackUrl,
    disclosure_enabled: Boolean(body.disclosure_enabled),
    disclosure_text: disclosureText,
    network_warning_ack: true,
    bot_filter_enabled: body.bot_filter_enabled !== false,
    is_active: body.is_active !== false,
    public_stats_enabled: Boolean(body.public_stats_enabled),
    destinations: cleanDestinations,
    partial,
  };
}

function presentDestination(row) {
  return {
    id: row.id,
    label: row.label,
    url: row.url,
    weight: Number(row.weight),
    click_cap: row.click_cap == null ? null : Number(row.click_cap),
    is_active: row.is_active,
    sort_order: Number(row.sort_order),
    clicks: Number(row.clicks || 0),
    uniques: Number(row.uniques || 0),
    conversions: Number(row.conversions || 0),
    revenue: money(row.revenue),
  };
}

function presentLink(row, destinations) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    type: row.type,
    redirect_status: Number(row.redirect_status),
    rotation_mode: row.rotation_mode,
    fallback_url: row.fallback_url,
    disclosure_enabled: row.disclosure_enabled,
    disclosure_text: row.disclosure_text,
    network_warning_ack: row.network_warning_ack,
    bot_filter_enabled: row.bot_filter_enabled,
    is_active: row.is_active,
    public_stats_enabled: row.public_stats_enabled,
    public_stats_token: row.public_stats_token,
    created_at: row.created_at,
    updated_at: row.updated_at,
    clicks: Number(row.clicks || 0),
    uniques: Number(row.uniques || 0),
    conversions: Number(row.conversions || 0),
    revenue: money(row.revenue),
    destinations: destinations ? destinations.map(presentDestination) : undefined,
  };
}

const LIST_SQL = `
  SELECT l.id, l.slug, l.name, l.type, l.redirect_status, l.rotation_mode, l.fallback_url,
         l.disclosure_enabled, l.disclosure_text, l.network_warning_ack, l.bot_filter_enabled,
         l.is_active, l.public_stats_enabled, l.public_stats_token, l.created_at, l.updated_at,
         count(c.id) FILTER (WHERE c.is_bot = false)::int AS clicks,
         count(c.id) FILTER (WHERE c.is_unique)::int AS uniques,
         count(c.id) FILTER (WHERE c.converted AND c.is_bot = false)::int AS conversions,
         coalesce(sum(c.revenue) FILTER (WHERE c.is_bot = false), 0) AS revenue
  FROM links l
  LEFT JOIN clicks c ON c.link_id = l.id
`;

export async function listLinks() {
  const rows = await query(`${LIST_SQL} GROUP BY l.id ORDER BY l.created_at DESC`);
  return rows.map((row) => presentLink(row));
}

export async function getLink(id) {
  const rows = await query(`${LIST_SQL} WHERE l.id = $1 GROUP BY l.id`, [id]);
  if (!rows[0]) return null;
  const dests = await query(
    `SELECT d.id, d.label, d.url, d.weight, d.click_cap, d.is_active, d.sort_order,
            count(c.id) FILTER (WHERE c.is_bot = false)::int AS clicks,
            count(c.id) FILTER (WHERE c.is_unique)::int AS uniques,
            count(c.id) FILTER (WHERE c.converted AND c.is_bot = false)::int AS conversions,
            coalesce(sum(c.revenue) FILTER (WHERE c.is_bot = false), 0) AS revenue
     FROM link_destinations d
     LEFT JOIN clicks c ON c.destination_id = d.id
     WHERE d.link_id = $1
     GROUP BY d.id
     ORDER BY d.sort_order ASC, d.created_at ASC`,
    [id],
  );
  return presentLink(rows[0], dests);
}

async function insertDestinations(client, linkId, destinations) {
  for (const dest of destinations) {
    await client.query(
      `INSERT INTO link_destinations (link_id, label, url, weight, click_cap, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [linkId, dest.label, dest.url, dest.weight, dest.click_cap, dest.is_active, dest.sort_order],
    );
  }
}

export async function createLink(body) {
  const input = normalizeLinkInput(body);
  const token = input.public_stats_enabled ? generatePublicStatsToken() : null;
  try {
    const id = await withTransaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO links (
           slug, name, type, redirect_status, rotation_mode, fallback_url,
           disclosure_enabled, disclosure_text, network_warning_ack, bot_filter_enabled, is_active,
           public_stats_enabled, public_stats_token
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING id`,
        [
          input.slug,
          input.name,
          input.type,
          input.redirect_status,
          input.rotation_mode,
          input.fallback_url,
          input.disclosure_enabled,
          input.disclosure_text,
          input.network_warning_ack,
          input.bot_filter_enabled,
          input.is_active,
          input.public_stats_enabled,
          token,
        ],
      );
      await insertDestinations(client, inserted.rows[0].id, input.destinations);
      return inserted.rows[0].id;
    });
    return getLink(id);
  } catch (err) {
    if (isStatsTokenConflict(err)) throw new HttpError(409, "Could not save the stats link. Try again.");
    if (err.code === "23505") throw new HttpError(409, "That slug is already in use.");
    throw err;
  }
}

export async function updateLink(id, body) {
  const input = normalizeLinkInput(body);
  const existing = await query("SELECT id, rotation_mode, public_stats_token FROM links WHERE id = $1", [id]);
  if (!existing[0]) throw new HttpError(404, "Link not found.");
  const token = input.public_stats_enabled
    ? existing[0].public_stats_token || generatePublicStatsToken()
    : existing[0].public_stats_token;
  try {
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE links SET
           slug = $2, name = $3, type = $4, redirect_status = $5, rotation_mode = $6,
           fallback_url = $7, disclosure_enabled = $8, disclosure_text = $9,
           network_warning_ack = $10, bot_filter_enabled = $11, is_active = $12,
           rr_cursor = CASE WHEN $13::text IS DISTINCT FROM rotation_mode THEN 0 ELSE rr_cursor END,
           public_stats_enabled = $14, public_stats_token = $15,
           updated_at = now()
         WHERE id = $1`,
        [
          id,
          input.slug,
          input.name,
          input.type,
          input.redirect_status,
          input.rotation_mode,
          input.fallback_url,
          input.disclosure_enabled,
          input.disclosure_text,
          input.network_warning_ack,
          input.bot_filter_enabled,
          input.is_active,
          input.rotation_mode,
          input.public_stats_enabled,
          token,
        ],
      );
      const current = await client.query("SELECT id FROM link_destinations WHERE link_id = $1", [id]);
      const keep = new Set();
      for (const dest of input.destinations) {
        if (dest.id && current.rows.some((row) => row.id === dest.id)) {
          await client.query(
            `UPDATE link_destinations
             SET label = $2, url = $3, weight = $4, click_cap = $5, is_active = $6, sort_order = $7
             WHERE id = $1 AND link_id = $8`,
            [dest.id, dest.label, dest.url, dest.weight, dest.click_cap, dest.is_active, dest.sort_order, id],
          );
          keep.add(dest.id);
        } else if (dest.id) {
          throw new HttpError(400, "A destination id does not belong to this link.");
        } else {
          const inserted = await client.query(
            `INSERT INTO link_destinations (link_id, label, url, weight, click_cap, is_active, sort_order)
             VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
            [id, dest.label, dest.url, dest.weight, dest.click_cap, dest.is_active, dest.sort_order],
          );
          keep.add(inserted.rows[0].id);
        }
      }
      const remove = current.rows.map((row) => row.id).filter((destId) => !keep.has(destId));
      if (remove.length) {
        await client.query("DELETE FROM link_destinations WHERE link_id = $1 AND id = ANY($2::uuid[])", [id, remove]);
      }
    });
  } catch (err) {
    if (isStatsTokenConflict(err)) throw new HttpError(409, "Could not save the stats link. Try again.");
    if (err.code === "23505") throw new HttpError(409, "That slug is already in use.");
    throw err;
  }
  return getLink(id);
}

export async function rotatePublicStatsToken(id) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const token = generatePublicStatsToken();
      const rows = await query(
        `UPDATE links SET public_stats_token = $2, updated_at = now() WHERE id = $1 RETURNING id`,
        [id, token],
      );
      if (!rows[0]) throw new HttpError(404, "Link not found.");
      return getLink(id);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      if (isStatsTokenConflict(err) && attempt === 0) continue;
      throw err;
    }
  }
  throw new HttpError(409, "Could not regenerate the stats link. Try again.");
}

export async function deleteLink(id) {
  const result = await query("DELETE FROM links WHERE id = $1 RETURNING id", [id]);
  if (!result[0]) throw new HttpError(404, "Link not found.");
  return { ok: true };
}
