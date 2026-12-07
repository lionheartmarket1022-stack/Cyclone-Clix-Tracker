import fs from "node:fs";
import path from "node:path";

let loaded = false;

export function loadDotEnv(file = ".env") {
  if (loaded) return;
  loaded = true;
  const full = path.resolve(file);
  if (!fs.existsSync(full)) return;
  const text = fs.readFileSync(full, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] == null || process.env[key] === "") {
      process.env[key] = value;
    }
  }
}

export function env(name) {
  let fromPlatform = "";
  try {
    if (typeof Netlify !== "undefined" && Netlify.env && typeof Netlify.env.get === "function") {
      fromPlatform = Netlify.env.get(name) || "";
    }
  } catch {
    fromPlatform = "";
  }
  return fromPlatform || process.env[name] || "";
}

export function requireEnv(name) {
  const value = env(name);
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}
