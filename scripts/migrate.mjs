import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnv } from "../lib/env.js";
import { closePool, query } from "../lib/db.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function migrate() {
  loadDotEnv(path.join(root, ".env"));
  await query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const dir = path.join(root, "migrations");
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
  for (const file of files) {
    const seen = await query("SELECT 1 FROM schema_migrations WHERE filename = $1", [file]);
    if (seen.length) {
      console.log(`skip ${file}`);
      continue;
    }
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    const { getPool } = await import("../lib/db.js");
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
      await client.query("COMMIT");
      console.log(`applied ${file}`);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
  await ensureClickIdColumns();
}

// Re-applies migrations/002_click_id.sql on every run. ADD COLUMN IF NOT EXISTS
// keeps this safe after the filename is already recorded in schema_migrations.
async function ensureClickIdColumns() {
  const sql = fs.readFileSync(path.join(root, "migrations", "002_click_id.sql"), "utf8");
  const { getPool } = await import("../lib/db.js");
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(sql);
    await client.query("COMMIT");
    console.log("click id columns ready");
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* connection already closed */
    }
    throw err;
  } finally {
    client.release();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  migrate()
    .then(async () => {
      await closePool();
    })
    .catch(async (err) => {
      console.error(err);
      await closePool();
      process.exit(1);
    });
}
