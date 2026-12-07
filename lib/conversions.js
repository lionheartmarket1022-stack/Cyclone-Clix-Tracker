import { withTransaction, query } from "./db.js";
import { HttpError, money } from "./http.js";

export function parseRevenue(value) {
  if (value == null || value === "") return "0.00";
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 99999999.99) {
    throw new HttpError(400, "Revenue must be a number from 0 to 99999999.99.");
  }
  return n.toFixed(2);
}

async function refreshClick(client, clickId) {
  await client.query(
    `UPDATE clicks SET
       revenue = COALESCE((SELECT sum(revenue) FROM conversions WHERE click_id = $1), 0),
       converted = EXISTS (SELECT 1 FROM conversions WHERE click_id = $1)
     WHERE id = $1`,
    [clickId],
  );
}

const CLICK_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_CLICK_ID = /^[A-Za-z0-9]{1,24}$/;

export function clickRefKind(value) {
  const ref = String(value || "").trim();
  if (CLICK_UUID.test(ref)) return "uuid";
  if (PUBLIC_CLICK_ID.test(ref)) return "public";
  return "";
}

export async function recordConversion({ clickId, source, revenue, txid }) {
  const ref = String(clickId || "").trim();
  const kind = clickRefKind(ref);
  if (!kind) throw new HttpError(400, "click_id must be a click id.");
  const amount = parseRevenue(revenue);
  const externalId = txid ? String(txid).trim().slice(0, 120) : null;
  return withTransaction(async (client) => {
    const click = await client.query(
      kind === "uuid"
        ? "SELECT id, link_id FROM clicks WHERE id = $1 FOR UPDATE"
        : "SELECT id, link_id FROM clicks WHERE public_id = $1 FOR UPDATE",
      [ref],
    );
    if (!click.rows[0]) return null;
    const internalId = click.rows[0].id;
    const linkId = click.rows[0].link_id;

    if (source === "pixel") {
      const inserted = await client.query(
        `INSERT INTO conversions (click_id, link_id, revenue, source)
         VALUES ($1, $2, $3, 'pixel')
         ON CONFLICT (click_id) WHERE source = 'pixel' DO NOTHING
         RETURNING id`,
        [internalId, linkId, amount],
      );
      if (inserted.rowCount === 0) return { duplicate: true, clickId: internalId };
      await refreshClick(client, internalId);
      return { duplicate: false, id: inserted.rows[0].id, clickId: internalId };
    }

    if (externalId) {
      const existing = await client.query("SELECT id FROM conversions WHERE txid = $1", [externalId]);
      if (existing.rows[0]) return { duplicate: true, id: existing.rows[0].id, clickId: internalId };
      try {
        const inserted = await client.query(
          `INSERT INTO conversions (click_id, link_id, revenue, source, txid)
           VALUES ($1, $2, $3, 'postback', $4)
           RETURNING id`,
          [internalId, linkId, amount, externalId],
        );
        await refreshClick(client, internalId);
        return { duplicate: false, id: inserted.rows[0].id, clickId: internalId };
      } catch (err) {
        if (err.code === "23505") return { duplicate: true, clickId: internalId };
        throw err;
      }
    }

    const sameAmount = await client.query(
      `SELECT id FROM conversions
       WHERE click_id = $1 AND source = 'postback' AND txid IS NULL AND revenue = $2
       LIMIT 1`,
      [internalId, amount],
    );
    if (sameAmount.rows[0]) return { duplicate: true, id: sameAmount.rows[0].id, clickId: internalId };
    const inserted = await client.query(
      `INSERT INTO conversions (click_id, link_id, revenue, source)
       VALUES ($1, $2, $3, 'postback')
       RETURNING id`,
      [internalId, linkId, amount],
    );
    await refreshClick(client, internalId);
    const updated = await client.query("SELECT revenue, converted FROM clicks WHERE id = $1", [internalId]);
    return {
      duplicate: false,
      id: inserted.rows[0].id,
      clickId: internalId,
      revenue: money(updated.rows[0].revenue),
    };
  });
}

export async function conversionCount() {
  const rows = await query("SELECT count(*)::int AS n FROM conversions");
  return rows[0].n;
}
