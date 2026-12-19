let csrf = "";

export function setCsrf(token) {
  csrf = token || "";
}

export async function api(path, { method = "GET", body } = {}) {
  const headers = new Headers();
  if (body !== undefined) headers.set("content-type", "application/json");
  if (csrf && method !== "GET") headers.set("x-csrf-token", csrf);
  const res = await fetch(path, {
    method,
    headers,
    credentials: "same-origin",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  const data = type.includes("application/json") ? await res.json() : null;
  if (res.status === 401 && path !== "/api/auth/login") {
    window.location.assign("/login");
    throw new Error("Sign in required.");
  }
  if (!res.ok) throw new Error(data?.error || "Request failed.");
  if (data && data.csrf) setCsrf(data.csrf);
  return data;
}

export async function downloadCsv(path, filename) {
  const res = await fetch(path, { credentials: "same-origin" });
  if (res.status === 401) {
    window.location.assign("/login");
    return;
  }
  if (!res.ok) throw new Error("Export failed.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function utcDay(offset = 0) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function money(value) {
  return Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function percent(value) {
  return `${(Number(value || 0) * 100).toFixed(1)}%`;
}

export async function copyText(value) {
  if (!navigator.clipboard?.writeText) throw new Error("Clipboard is not available.");
  await navigator.clipboard.writeText(value);
}

export function stamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.toISOString().replace("T", " ").slice(0, 19)} UTC`;
}
