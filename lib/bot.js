const BOT_SNIPPETS = [
  "googlebot",
  "bingbot",
  "slurp",
  "duckduckbot",
  "baiduspider",
  "yandexbot",
  "facebookexternalhit",
  "facebot",
  "twitterbot",
  "linkedinbot",
  "whatsapp",
  "telegrambot",
  "discordbot",
  "slackbot",
  "applebot",
  "semrushbot",
  "ahrefsbot",
  "mj12bot",
  "dotbot",
  "petalbot",
  "bytespider",
  "gptbot",
  "claudebot",
  "amazonbot",
  "headlesschrome",
  "phantomjs",
  "selenium",
  "puppeteer",
  "playwright",
  "wget/",
  "curl/",
  "python-requests",
  "go-http-client",
  "libwww-perl",
  "scrapy",
  "spider",
  "crawler",
];

export function detectBot(userAgent) {
  const ua = String(userAgent || "").trim().toLowerCase();
  if (!ua) return true;
  if (BOT_SNIPPETS.some((snippet) => ua.includes(snippet))) return true;
  if (/\bbot\b/.test(ua) || /(?:^|[^a-z])bot[\/;]/.test(ua)) return true;
  return false;
}
