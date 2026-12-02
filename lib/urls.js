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
