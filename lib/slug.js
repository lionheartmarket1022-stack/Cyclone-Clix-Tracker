import { HttpError } from "./http.js";

export const RESERVED_SLUGS = new Set([
  "login",
  "logout",
  "api",
  "l",
  "px",
  "pb",
  "d",
  "assets",
  "asset",
  "brand",
  "favicon",
  "robots",
  "static",
  "netlify",
  "admin",
  "auth",
  "export",
  "me",
  "dashboard",
  "links",
  "reports",
  "clicks",
  "settings",
  "health",
  "public",
  "index",
  "app",
  "cdn",
  "images",
  "fonts",
]);

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])$/;

export function validateSlug(input) {
  const slug = String(input || "").trim().toLowerCase();
  if (!SLUG_RE.test(slug)) {
    throw new HttpError(
      400,
      "Slug must be 2–48 characters: lowercase letters, digits, and hyphens, and must start and end with a letter or digit.",
    );
  }
  if (RESERVED_SLUGS.has(slug)) {
    throw new HttpError(400, `Slug "${slug}" is reserved.`);
  }
  return slug;
}

const CLICK_ID_PLACEHOLDER = "cctclickidtoken9f3a";

export function validateHttpsUrl(value, label = "Destination") {
  const marked = String(value || "").trim().replaceAll("{click_id}", CLICK_ID_PLACEHOLDER);
  let url;
  try {
    url = new URL(marked);
  } catch {
    throw new HttpError(400, `${label} must be an https URL.`);
  }
  if (url.protocol !== "https:") {
    throw new HttpError(400, `${label} must be an https URL.`);
  }
  if (url.username || url.password) {
    throw new HttpError(400, `${label} must not include credentials.`);
  }
  if (/[\u0000-\u001f]/.test(url.toString())) {
    throw new HttpError(400, `${label} must be an https URL.`);
  }
  return url.toString().replaceAll(CLICK_ID_PLACEHOLDER, "{click_id}");
}
