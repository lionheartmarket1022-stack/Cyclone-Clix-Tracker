import { env } from "./env.js";
import {
  changePassword,
  clearSessionCookie,
  login,
  logout,
  requireCsrf,
  requireSession,
  seedAdmin,
  sessionCookie,
} from "./auth.js";
import { createLink, deleteLink, getLink, listLinks, rotatePublicStatsToken, updateLink } from "./links.js";
import { publicStats } from "./public-stats.js";
import { query } from "./db.js";
import { dashboard, listClicks, clickExportRows, parseFilters, sourceReport, sourceRowsForCsv } from "./reports.js";
import { CLICK_CSV_HEADERS, SOURCE_CSV_HEADERS, toCsv } from "./csv.js";
import { HttpError, clientIp, errorResponse, json, readJson } from "./http.js";

const PUBLIC_STATS_HEADERS = { "cache-control": "private, no-store" };

function originFor(request) {
  const configured = env("APP_URL").replace(/\/$/, "");
  return configured || new URL(request.url).origin;
}

function snippets(request, link) {
  const origin = originFor(request);
  return {
    public_url: `${origin}/l/${link.slug}`,
    pixel: `${origin}/px/{click_id}?rev={amount}`,
    postback: `${origin}/pb?click_id={click_id}&payout={amount}&txid={txid}&secret={POSTBACK_SECRET}`,
    postback_configured: Boolean(env("POSTBACK_SECRET")),
  };
}

async function settingsPayload(request) {
  const rows = await query("SELECT disclosure_default_text, updated_at FROM settings WHERE id = 1");
  const origin = originFor(request);
  return {
    disclosure_default_text: rows[0]?.disclosure_default_text || "",
    updated_at: rows[0]?.updated_at || null,
    postback_configured: Boolean(env("POSTBACK_SECRET")),
    app_url: origin,
    pixel_template: `${origin}/px/{click_id}?rev={amount}`,
    postback_template: `${origin}/pb?click_id={click_id}&payout={amount}&txid={txid}&secret={POSTBACK_SECRET}`,
  };
}

function csvResponse(filename, body) {
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handleApi(request, context = {}) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;
  try {
    // Netlify retries a function 404 as .html and /index.html. Those follow-up
    // paths must return the same client-facing 404, or the original body is lost.
    if (path === "/api/public/stats" || path.startsWith("/api/public/stats/")) {
      if (method !== "GET") {
        return json({ error: "Method not allowed." }, { status: 405, headers: PUBLIC_STATS_HEADERS });
      }
      const publicStatsMatch = path.match(/^\/api\/public\/stats\/([^/]+)$/);
      if (!publicStatsMatch) {
        return json({ error: "Stats link not found." }, { status: 404, headers: PUBLIC_STATS_HEADERS });
      }
      try {
        return json(await publicStats(publicStatsMatch[1], url, request), { headers: PUBLIC_STATS_HEADERS });
      } catch (err) {
        if (err instanceof HttpError) {
          return json({ error: err.message }, { status: err.status, headers: PUBLIC_STATS_HEADERS });
        }
        throw err;
      }
    }

    if (method === "POST" && path === "/api/auth/login") {
      const body = await readJson(request);
      const result = await login({
        email: body.email,
        password: body.password,
        ip: clientIp(request, context),
      });
      return json(
        { email: result.email, csrf: result.csrf },
        { cookies: [sessionCookie(result.cookieValue, request)] },
      );
    }

    if (method === "POST" && path === "/api/auth/logout") {
      const session = await requireSession(request);
      requireCsrf(request, session);
      await logout(request);
      return json({ ok: true }, { cookies: [clearSessionCookie(request)] });
    }

    if (method === "GET" && path === "/api/me") {
      const session = await requireSession(request);
      return json({ email: session.email, csrf: session.csrf_token });
    }

    if (method === "POST" && path === "/api/auth/password") {
      const session = await requireSession(request);
      requireCsrf(request, session);
      const body = await readJson(request);
      await changePassword({
        userId: session.user_id,
        currentPassword: body.current_password,
        newPassword: body.new_password,
      });
      return json({ ok: true });
    }

    if (path === "/api/settings" && method === "GET") {
      await requireSession(request);
      return json(await settingsPayload(request));
    }
    if (path === "/api/settings" && method === "PUT") {
      const session = await requireSession(request);
      requireCsrf(request, session);
      const body = await readJson(request);
      const textValue = String(body.disclosure_default_text || "").trim();
      if (!textValue || textValue.length > 2000) {
        return json({ error: "Disclosure text must be 1–2000 characters." }, { status: 400 });
      }
      await query("UPDATE settings SET disclosure_default_text = $1, updated_at = now() WHERE id = 1", [textValue]);
      return json(await settingsPayload(request));
    }

    if (path === "/api/links" && method === "GET") {
      await requireSession(request);
      return json({ links: await listLinks() });
    }
    if (path === "/api/links" && method === "POST") {
      const session = await requireSession(request);
      requireCsrf(request, session);
      const link = await createLink(await readJson(request));
      return json({ link: { ...link, snippets: snippets(request, link) } }, { status: 201 });
    }

    const rotateMatch = path.match(/^\/api\/links\/([^/]+)\/public-stats\/rotate$/);
    if (rotateMatch) {
      const id = rotateMatch[1];
      if (!UUID.test(id)) return json({ error: "Link not found." }, { status: 404 });
      if (method !== "POST") return json({ error: "Method not allowed." }, { status: 405 });
      const session = await requireSession(request);
      requireCsrf(request, session);
      const link = await rotatePublicStatsToken(id);
      return json({ link: { ...link, snippets: snippets(request, link) } });
    }

    const linkMatch = path.match(/^\/api\/links\/([^/]+)$/);
    if (linkMatch) {
      const id = linkMatch[1];
      if (!UUID.test(id)) return json({ error: "Link not found." }, { status: 404 });
      if (method === "GET") {
        await requireSession(request);
        const link = await getLink(id);
        if (!link) return json({ error: "Link not found." }, { status: 404 });
        return json({ link: { ...link, snippets: snippets(request, link) } });
      }
      if (method === "PUT" || method === "PATCH") {
        const session = await requireSession(request);
        requireCsrf(request, session);
        const link = await updateLink(id, await readJson(request));
        return json({ link: { ...link, snippets: snippets(request, link) } });
      }
      if (method === "DELETE") {
        const session = await requireSession(request);
        requireCsrf(request, session);
        await deleteLink(id);
        return json({ ok: true });
      }
    }

    if (method === "GET" && path === "/api/dashboard") {
      await requireSession(request);
      return json(await dashboard(parseFilters(url)));
    }
    if (method === "GET" && path === "/api/reports/sources") {
      await requireSession(request);
      return json(await sourceReport(parseFilters(url)));
    }
    if (method === "GET" && path === "/api/clicks") {
      await requireSession(request);
      return json(await listClicks(parseFilters(url)));
    }
    if (method === "GET" && path === "/api/export/clicks.csv") {
      await requireSession(request);
      const rows = await clickExportRows(parseFilters(url));
      return csvResponse("clicks.csv", toCsv(CLICK_CSV_HEADERS, rows));
    }
    if (method === "GET" && path === "/api/export/sources.csv") {
      await requireSession(request);
      const rows = sourceRowsForCsv(await sourceReport(parseFilters(url)));
      return csvResponse("sources.csv", toCsv(SOURCE_CSV_HEADERS, rows));
    }

    await seedAdmin();
    return json({ error: "Not found." }, { status: 404 });
  } catch (err) {
    return errorResponse(err);
  }
}
