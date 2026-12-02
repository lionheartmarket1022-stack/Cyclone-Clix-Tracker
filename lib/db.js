import { neon, Pool as NeonPool, neonConfig } from "@neondatabase/serverless";
import pg from "pg";
import ws from "ws";
import { env } from "./env.js";

let pool;
let neonHttp;

function isNeon(url) {
  return /neon\.tech/i.test(url || "");
}

export function getPool() {
  if (pool) return pool;
  const url = env("DATABASE_URL");
  if (!url) throw new Error("DATABASE_URL is not set");
  if (isNeon(url)) {
    neonConfig.webSocketConstructor = ws;
    pool = new NeonPool({ connectionString: url, max: 2 });
    neonHttp = neon(url);
  } else {
    pool = new pg.Pool({ connectionString: url, max: 6 });
  }
  return pool;
}

export async function query(text, params = []) {
  const result = await getPool().query(text, params);
  return result.rows;
}

export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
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

/** Single-statement HTTP query used for Neon health checks. */
export async function neonPing() {
  const url = env("DATABASE_URL");
  if (!isNeon(url)) return null;
  getPool();
  const rows = await neonHttp`select 1 as ok`;
  return rows[0]?.ok ?? null;
}

export async function closePool() {
  if (!pool) return;
  await pool.end();
  pool = undefined;
  neonHttp = undefined;
}
