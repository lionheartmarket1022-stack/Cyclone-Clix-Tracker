import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnv } from "../lib/env.js";
import { closePool, query } from "../lib/db.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Numeric sort keeps 001, 002, 003, 010 in filename order.
export function sortMigrationFiles(names) {
  return names
    .filter((name) => name.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

// Applies every migration in order. A filename already recorded in schema_migrations is skipped,
// so re-running this script is a no-op for migrations that already succeeded.
export async function migrate() {
  loadDotEnv(path.join(root, ".env"));
  await query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const dir = path.join(root, "migrations");
  const files = sortMigrationFiles(fs.readdirSync(dir));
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
