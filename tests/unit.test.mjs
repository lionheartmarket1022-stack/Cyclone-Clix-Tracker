import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { detectBot } from "../lib/bot.js";
import { toCsv } from "../lib/csv.js";
import { normalizeLinkInput } from "../lib/links.js";
import { chooseDestination } from "../lib/rotator.js";
import { validateHttpsUrl, validateSlug } from "../lib/slug.js";
import { parseUa } from "../lib/ua.js";
import { applyClickId, maskSecret, postbackUrl } from "../lib/urls.js";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

describe("slug and url rules", () => {
  it("accepts a normal slug and rejects reserved or odd characters", () => {
    assert.equal(validateSlug("Demo-Offer"), "demo-offer");
    assert.throws(() => validateSlug("login"), /reserved/);
    assert.throws(() => validateSlug("a"), /2–48/);
    assert.throws(() => validateSlug("bad_slug"), /2–48/);
    assert.throws(() => validateSlug("-nope"), /2–48/);
  });

  it("allows only https destinations", () => {
    assert.equal(validateHttpsUrl("https://example.com/a"), "https://example.com/a");
    assert.equal(
      validateHttpsUrl("https://example.com/go/{click_id}?ref={click_id}#id={click_id}"),
      "https://example.com/go/{click_id}?ref={click_id}#id={click_id}",
    );
    assert.throws(() => validateHttpsUrl("javascript:alert(1)"), /https/);
    assert.throws(() => validateHttpsUrl("http://example.com"), /https/);
    assert.throws(() => validateHttpsUrl("data:text/html,hi"), /https/);
  });
});

describe("bot and device parsing", () => {
  it("flags crawlers and empty clients, and leaves a normal browser alone", () => {
    assert.equal(detectBot(""), true);
    assert.equal(detectBot("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"), true);
    assert.equal(detectBot("facebookexternalhit/1.1"), true);
    assert.equal(detectBot("curl/8.0"), true);
    assert.equal(detectBot(CHROME), false);
  });

  it("reads a phone browser", () => {
    const parsed = parseUa("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1");
    assert.equal(parsed.device, "mobile");
    assert.equal(parsed.browser, "safari");
    assert.equal(parsed.os, "ios");
  });
});

describe("rotator selection", () => {
  const dests = [
    { id: "a", url: "https://example.com/a", weight: 1, click_cap: null, is_active: true, sort_order: 0 },
    { id: "b", url: "https://example.com/b", weight: 1, click_cap: null, is_active: false, sort_order: 1 },
    { id: "c", url: "https://example.com/c", weight: 1, click_cap: 1, is_active: true, sort_order: 2 },
  ];

  it("skips disabled destinations and capped ones, then uses the fallback", () => {
    const link = { type: "rotator", rotation_mode: "round_robin", rr_cursor: 0, fallback_url: "https://example.com/fallback" };
    const first = chooseDestination({ link, destinations: dests, counts: new Map(), isBot: false, stickyId: null, rng: () => 1 });
    assert.equal(first.destination.id, "a");
    const second = chooseDestination({
      link: { ...link, rr_cursor: first.nextCursor },
      destinations: dests,
      counts: new Map([["a", 0]]),
      isBot: false,
      stickyId: null,
      rng: () => 1,
    });
    assert.equal(second.destination.id, "c");
    const limited = dests.map((dest) => (dest.id === "a" ? { ...dest, click_cap: 1 } : dest));
    const capped = chooseDestination({
      link: { ...link, rr_cursor: 0 },
      destinations: limited,
      counts: new Map([["a", 1], ["c", 1]]),
      isBot: false,
      stickyId: null,
      rng: () => 1,
    });
    assert.equal(capped.usedFallback, true);
    assert.equal(capped.url, "https://example.com/fallback");
  });

  it("keeps a split-test visitor on the sticky destination", () => {
    const link = { type: "rotator", rotation_mode: "split_test", fallback_url: "https://example.com/fallback" };
    const active = dests.filter((dest) => dest.id !== "b").map((dest) => ({ ...dest, click_cap: null }));
    const picked = chooseDestination({ link, destinations: active, counts: new Map(), isBot: false, stickyId: "c", rng: () => 1 });
    assert.equal(picked.destination.id, "c");
    assert.equal(picked.setSticky, false);
  });
});

describe("click id on the destination", () => {
  const clickId = "a1b2c3d4e5f67890";

  it("keeps an existing query and the fragment, and overwrites the same parameter", () => {
    const kept = applyClickId("https://example.com/offer?hop=1&aff=me#buy", {
      clickId,
      passClickId: true,
      param: "tid",
    });
    const keptUrl = new URL(kept);
    assert.equal(keptUrl.searchParams.get("hop"), "1");
    assert.equal(keptUrl.searchParams.get("aff"), "me");
    assert.equal(keptUrl.searchParams.get("tid"), clickId);
    assert.equal(keptUrl.hash, "#buy");

    const replaced = applyClickId("https://example.com/offer?tid=OLD&aff=me#buy", {
      clickId,
      passClickId: true,
      param: "tid",
    });
    const replacedUrl = new URL(replaced);
    assert.equal(replacedUrl.searchParams.get("tid"), clickId);
    assert.equal(replacedUrl.searchParams.getAll("tid").length, 1);
    assert.equal(replacedUrl.searchParams.get("aff"), "me");
    assert.equal(replacedUrl.hash, "#buy");
  });

  it("replaces {click_id} anywhere and does not also append a parameter", () => {
    const out = applyClickId("https://example.com/go/{click_id}?ref={click_id}#id={click_id}", {
      clickId: "a b",
      passClickId: true,
      param: "cid",
    });
    assert.match(out, /\/go\/a%20b/);
    const url = new URL(out);
    assert.equal(url.searchParams.get("ref"), "a b");
    assert.equal(url.searchParams.get("cid"), null);
    assert.equal(url.hash, "#id=a%20b");

    const stored = applyClickId("https://example.com/go/%7Bclick_id%7D?keep=1#done", {
      clickId,
      passClickId: false,
      param: "cid",
    });
    const storedUrl = new URL(stored);
    assert.equal(storedUrl.pathname, `/go/${clickId}`);
    assert.equal(storedUrl.searchParams.get("keep"), "1");
    assert.equal(storedUrl.searchParams.get("cid"), null);
    assert.equal(storedUrl.hash, "#done");
  });

  it("leaves the destination alone when passthrough is off and there is no token", () => {
    const out = applyClickId("https://example.com/offer?x=1#s", {
      clickId,
      passClickId: false,
      param: "cid",
    });
    assert.equal(out, "https://example.com/offer?x=1#s");
  });

  it("applies the same click id to each rotator URL and the fallback", () => {
    const options = { clickId, passClickId: true, param: "cid" };
    const [first, second, fallback] = [
      "https://example.com/a?x=1",
      "https://example.com/b#slot",
      "https://example.com/fallback?cid=old&y=2",
    ].map((dest) => applyClickId(dest, options));
    const firstUrl = new URL(first);
    const secondUrl = new URL(second);
    const fallbackUrl = new URL(fallback);
    assert.equal(firstUrl.searchParams.get("x"), "1");
    assert.equal(firstUrl.searchParams.get("cid"), clickId);
    assert.equal(secondUrl.searchParams.get("cid"), clickId);
    assert.equal(secondUrl.hash, "#slot");
    assert.equal(fallbackUrl.searchParams.get("cid"), clickId);
    assert.equal(fallbackUrl.searchParams.get("y"), "2");
    assert.equal(fallbackUrl.searchParams.getAll("cid").length, 1);
  });

  it("still forwards inbound tracking parameters", () => {
    const out = applyClickId("https://example.com/offer?aff=1#top", {
      clickId,
      passClickId: true,
      param: "cid",
      searchParams: new URLSearchParams("utm_source=news&utm_medium=email"),
    });
    const url = new URL(out);
    assert.equal(url.searchParams.get("aff"), "1");
    assert.equal(url.searchParams.get("utm_source"), "news");
    assert.equal(url.searchParams.get("utm_medium"), "email");
    assert.equal(url.searchParams.get("cid"), clickId);
    assert.equal(url.hash, "#top");
  });
});

describe("click id settings", () => {
  function body(overrides = {}) {
    return {
      name: "Offer",
      slug: "offer",
      type: "redirect",
      network_warning_ack: true,
      destinations: [{ url: "https://example.com/a" }],
      ...overrides,
    };
  }

  it("defaults new links to passthrough on and cid, and rejects a bad parameter", () => {
    const created = normalizeLinkInput(body());
    assert.equal(created.pass_click_id, true);
    assert.equal(created.click_id_param, "cid");
    const off = normalizeLinkInput(body({ pass_click_id: false, click_id_param: "tid" }));
    assert.equal(off.pass_click_id, false);
    assert.equal(off.click_id_param, "tid");
    assert.throws(() => normalizeLinkInput(body({ click_id_param: "tid!" })), /Click id parameter/);
    assert.throws(() => normalizeLinkInput(body({ click_id_param: "" })), /Click id parameter/);
    assert.throws(() => normalizeLinkInput(body({ click_id_param: "x".repeat(33) })), /Click id parameter/);
  });

  it("masks the postback secret in the ClickBank template", () => {
    assert.equal(maskSecret("test-postback-secret").includes("test-postback-secret"), false);
    assert.match(maskSecret("test-postback-secret"), /^te•+$/);
    const url = postbackUrl("https://tracker.example", "tid", "test-postback-secret");
    assert.equal(url, `https://tracker.example/pb?click_id={tid}&amount={amount}&secret=${maskSecret("test-postback-secret")}`);
    assert.equal(url.includes("test-postback-secret"), false);
  });
});

describe("csv", () => {
  it("writes a header and escapes quotes", () => {
    const csv = toCsv(["name", "note"], [{ name: "a,b", note: 'say "hi"' }]);
    assert.equal(csv.split("\r\n")[0], "name,note");
    assert.match(csv, /"a,b"/);
    assert.match(csv, /"say ""hi"""/);
    assert.equal(csv.endsWith("\r\n"), true);
  });
});

describe("shell markup", () => {
  it("names the product and does not embed secrets", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    assert.match(html, /CyClone Clix Tracker/);
    assert.equal(html.includes("DATABASE_URL"), false);
    assert.equal(html.includes("POSTBACK_SECRET"), false);
  });
});
