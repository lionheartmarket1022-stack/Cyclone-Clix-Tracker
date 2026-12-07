import { truncate } from "./http.js";

const FORWARD_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "sid",
  "s1",
  "s2",
  "s3",
  "s4",
  "s5",
  "subid",
  "subid1",
  "subid2",
  "subid3",
  "subid4",
  "subid5",
];

export function readTrackingParams(searchParams) {
  const get = (key) => truncate(searchParams.get(key), 200);
  return {
    utm_source: get("utm_source"),
    utm_medium: get("utm_medium"),
    utm_campaign: get("utm_campaign"),
    utm_term: get("utm_term"),
    utm_content: get("utm_content"),
    subid1: get("subid1") || get("subid") || get("sid") || get("s1"),
    subid2: get("subid2") || get("s2"),
    subid3: get("subid3") || get("s3"),
    subid4: get("subid4") || get("s4"),
    subid5: get("subid5") || get("s5"),
  };
}

export function referrerHost(referrer) {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, "");
    return host || null;
  } catch {
    return null;
  }
}

export function forwardTracking(destination, searchParams) {
  const url = new URL(destination);
  for (const key of FORWARD_KEYS) {
    const value = searchParams.get(key);
    if (value && !url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  return url.toString();
}

// Path tokens are percent-encoded when a destination is saved (`new URL().toString()`).
function clickIdToken() {
  return /\{click_id\}|%7Bclick_id%7D/gi;
}

/**
 * Place a click id on a destination.
 * A `{click_id}` token is replaced (URL-encoded) wherever it appears, even when
 * passthrough is off. Otherwise, when passthrough is on, `<param>=<clickId>` is
 * set on the query string. Existing parameters and the fragment stay.
 */
export function applyClickId(destination, { clickId, passClickId = false, param = "cid", searchParams = null, stored = null } = {}) {
  const raw = String(destination);
  const hasToken = clickIdToken().test(raw);
  let next = hasToken ? raw.replace(clickIdToken(), encodeURIComponent(String(clickId))) : raw;
  if (searchParams) next = forwardTracking(next, searchParams);
  if (stored) next = applyStoredTracking(next, stored);
  if (!hasToken && passClickId) {
    const url = new URL(next);
    url.searchParams.set(param, String(clickId));
    next = url.toString();
  }
  return next;
}

export function maskSecret(secret) {
  const value = String(secret || "");
  if (!value) return "";
  if (value.length <= 4) return "•".repeat(value.length);
  return `${value.slice(0, 2)}${"•".repeat(Math.min(12, value.length - 2))}`;
}

export function postbackUrl(origin, param = "tid", secret = "") {
  const name = param || "tid";
  const shown = secret ? maskSecret(secret) : "{POSTBACK_SECRET}";
  return `${origin}/pb?click_id={${name}}&amount={amount}&secret=${shown}`;
}

export function applyStoredTracking(destination, click) {
  const url = new URL(destination);
  const pairs = [
    ["utm_source", click.utm_source],
    ["utm_medium", click.utm_medium],
    ["utm_campaign", click.utm_campaign],
    ["utm_term", click.utm_term],
    ["utm_content", click.utm_content],
    ["subid1", click.subid1],
    ["subid2", click.subid2],
    ["subid3", click.subid3],
    ["subid4", click.subid4],
    ["subid5", click.subid5],
  ];
  for (const [key, value] of pairs) {
    if (value && !url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  return url.toString();
}
