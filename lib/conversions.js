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

export async function recordConversion({ clickId, source, revenue, txid }) {
  if (!/^[0-9a-f-]{36}$/i.test(clickId || "")) throw new HttpError(400, "click_id must be a UUID.");
  const amount = parseRevenue(revenue);
  const externalId = txid ? String(txid).trim().slice(0, 120) : null;
  return withTransaction(async (client) => {
    const click = await client.query("SELECT id, link_id FROM clicks WHERE id = $1 FOR UPDATE", [clickId]);
    if (!click.rows[0]) return null;
    const linkId = click.rows[0].link_id;

    if (source === "pixel") {
      const inserted = await client.query(
        `INSERT INTO conversions (click_id, link_id, revenue, source)
         VALUES ($1, $2, $3, 'pixel')
         ON CONFLICT (click_id) WHERE source = 'pixel' DO NOTHING
         RETURNING id`,
        [clickId, linkId, amount],
      );
      if (inserted.rowCount === 0) return { duplicate: true };
      await refreshClick(client, clickId);
      return { duplicate: false, id: inserted.rows[0].id };
    }

    if (externalId) {
      const existing = await client.query("SELECT id FROM conversions WHERE txid = $1", [externalId]);
      if (existing.rows[0]) return { duplicate: true, id: existing.rows[0].id };
      try {
        const inserted = await client.query(
          `INSERT INTO conversions (click_id, link_id, revenue, source, txid)
           VALUES ($1, $2, $3, 'postback', $4)
           RETURNING id`,
          [clickId, linkId, amount, externalId],
        );
        await refreshClick(client, clickId);
        return { duplicate: false, id: inserted.rows[0].id };
      } catch (err) {
        if (err.code === "23505") return { duplicate: true };
        throw err;
      }
    }

    const sameAmount = await client.query(
      `SELECT id FROM conversions
       WHERE click_id = $1 AND source = 'postback' AND txid IS NULL AND revenue = $2
       LIMIT 1`,
      [clickId, amount],
    );
    if (sameAmount.rows[0]) return { duplicate: true, id: sameAmount.rows[0].id };
    const inserted = await client.query(
      `INSERT INTO conversions (click_id, link_id, revenue, source)
       VALUES ($1, $2, $3, 'postback')
       RETURNING id`,
      [clickId, linkId, amount],
    );
    await refreshClick(client, clickId);
    const updated = await client.query("SELECT revenue, converted FROM clicks WHERE id = $1", [clickId]);
    return {
      duplicate: false,
      id: inserted.rows[0].id,
      revenue: money(updated.rows[0].revenue),
    };
  });
}

export async function conversionCount() {
  const rows = await query("SELECT count(*)::int AS n FROM conversions");
  return rows[0].n;
}
