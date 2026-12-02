export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.name = "HttpError";
  }
}

export function json(data, { status = 200, cookies = [], headers = {} } = {}) {
  const h = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...headers,
  });
  for (const cookie of cookies) h.append("set-cookie", cookie);
  return new Response(JSON.stringify(data), { status, headers: h });
}

export function text(body, { status = 200, headers = {}, cookies = [] } = {}) {
  const h = new Headers({
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
    ...headers,
  });
  for (const cookie of cookies) h.append("set-cookie", cookie);
  return new Response(body, { status, headers: h });
}

export function parseCookies(req) {
  const header = req.headers.get("cookie") || "";
  const out = {};
  for (const part of header.split(";")) {
    const piece = part.trim();
    if (!piece) continue;
    const eq = piece.indexOf("=");
    if (eq < 1) continue;
    const key = piece.slice(0, eq).trim();
    const value = piece.slice(eq + 1);
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export function serializeCookie(name, value, { maxAge, secure, httpOnly = true } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "SameSite=Lax"];
  if (httpOnly) parts.push("HttpOnly");
  if (secure) parts.push("Secure");
  if (maxAge != null) parts.push(`Max-Age=${maxAge}`);
  return parts.join("; ");
}

export function isSecureRequest(req) {
  const forwarded = (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim();
  if (forwarded) return forwarded === "https";
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function clientIp(req, context) {
  if (context && context.ip) return String(context.ip);
  const nf = req.headers.get("x-nf-client-connection-ip");
  if (nf) return nf.trim();
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "unknown";
}

export async function readJson(req) {
  const raw = await req.text();
  if (!raw) return {};
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new HttpError(400, "Request body must be a JSON object.");
    }
    return data;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, "Request body must be JSON.");
  }
}

export function errorResponse(err) {
  if (err instanceof HttpError) {
    return json({ error: err.message }, { status: err.status });
  }
  console.error(err);
  return json({ error: "Something went wrong." }, { status: 500 });
}

export function truncate(value, max) {
  if (value == null) return null;
  const textValue = String(value).replace(/\u0000/g, "").trim();
  if (!textValue) return null;
  return textValue.length > max ? textValue.slice(0, max) : textValue;
}

export function money(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}
