import { signGeo } from "../../lib/sign.js";

// Reads Netlify edge geo and forwards a signed copy to the redirect function.
// Every visitor, including crawlers, continues through the same selector.
export default async (request, context) => {
  if (request.method !== "GET" && request.method !== "HEAD") return;
  const secret = typeof Netlify !== "undefined" && Netlify.env ? Netlify.env.get("SESSION_SECRET") || "" : "";
  const geo = context.geo || {};
  const country = geo.country?.code || (typeof geo.country === "string" ? geo.country : "");
  const city = geo.city || "";
  const region = geo.subdivision?.code || "";
  const ip = context.ip || "";
  const headers = new Headers(request.headers);
  headers.set("x-cct-country", country);
  headers.set("x-cct-city", city);
  headers.set("x-cct-region", region);
  headers.set("x-cct-client-ip", ip);
  if (secret) {
    headers.set("x-cct-sig", await signGeo(secret, { ip, country, city, region }));
  }
  const nextRequest = new Request(request.url, {
    method: request.method,
    headers,
    redirect: "manual",
  });
  return context.next(nextRequest);
};

export const config = {
  path: "/l/*",
  onError: "bypass",
};
