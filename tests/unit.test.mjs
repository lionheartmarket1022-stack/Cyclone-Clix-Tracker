import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { detectBot } from "../lib/bot.js";
import { toCsv } from "../lib/csv.js";
import { chooseDestination } from "../lib/rotator.js";
import { validateHttpsUrl, validateSlug } from "../lib/slug.js";
import { parseUa } from "../lib/ua.js";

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
