function cell(value) {
  if (value == null) return "";
  const text = value instanceof Date ? value.toISOString() : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(headers, rows) {
  const lines = [headers.map(cell).join(",")];
  for (const row of rows) {
    lines.push(headers.map((header) => cell(row[header])).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}

export const CLICK_CSV_HEADERS = [
  "id",
  "ts",
  "link_slug",
  "link_name",
  "destination_label",
  "destination_url",
  "used_fallback",
  "country",
  "city",
  "region",
  "referrer",
  "referrer_host",
  "device",
  "browser",
  "os",
  "user_agent",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "subid1",
  "subid2",
  "subid3",
  "subid4",
  "subid5",
  "is_unique",
  "is_bot",
  "converted",
  "revenue",
];

export const SOURCE_CSV_HEADERS = ["group", "value", "clicks", "uniques", "conversions", "revenue"];
