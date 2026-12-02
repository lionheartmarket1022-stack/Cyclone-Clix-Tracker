export function parseUa(userAgent) {
  const s = String(userAgent || "").toLowerCase();
  let device = "desktop";
  if (!s.trim()) device = "other";
  else if (/ipad|tablet|playbook|silk/.test(s) || (/android/.test(s) && !/mobile/.test(s))) device = "tablet";
  else if (/mobi|iphone|ipod|android|phone/.test(s)) device = "mobile";

  let browser = "other";
  if (/edg\//.test(s)) browser = "edge";
  else if (/opr\/|opera/.test(s)) browser = "opera";
  else if (/firefox|fxios/.test(s)) browser = "firefox";
  else if (/chrome|crios/.test(s)) browser = "chrome";
  else if (/safari/.test(s)) browser = "safari";

  let os = "other";
  if (/windows/.test(s)) os = "windows";
  else if (/android/.test(s)) os = "android";
  else if (/iphone|ipad|ipod/.test(s)) os = "ios";
  else if (/mac os|macintosh/.test(s)) os = "macos";
  else if (/linux/.test(s)) os = "linux";

  return { device, browser, os };
}
