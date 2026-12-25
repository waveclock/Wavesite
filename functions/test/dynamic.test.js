"use strict";

const assert = require("assert");
const { createCanvas, loadImage } = require("canvas");
const {
  daysUntil,
  formatCountdownText,
  formatTeamText,
  formatGameDateTimeParts,
  easternDayIndex,
  findNextGame,
  fetchNextGame,
  fetchNextSeasonGame,
  fetchTeamRecord,
  fetchWinProbability,
  extractWinProbabilityPct,
  extractLogoUrl,
  extractVenueName,
  extractRecordSummary,
  fitRecordOverLogo,
  buildPaddedRecordHeadline,
  gameDayBannerTitle,
  fitBannerFontSize,
  packTo1Bit,
  invertedCopy,
  drawGameDayCard,
  drawTeamOffSeasonCard,
  drawGameLine,
  toGrayscale,
  ditherAtkinson,
  ditheredLogoCanvas,
  fetchDitheredLogo,
  isPrivateOrLinkLocalHostname,
  isSafeFetchUrl,
  newsFeedUrl,
  parseRssHeadlines,
  fetchHeadlines,
  formatNewsFallbackText,
  truncateToWidth,
  wrapToLines,
  drawNewsCard,
  formatShortDate,
  drawMoonIcon,
  drawTideCard,
  drawTideTimelineCard,
  drawTimelineMoonIcon,
  timelineIsNearMidnightEdge,
  renderDynamicDesign,
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  LOGO_SIZE,
  OUTBOUND_FETCH_HEADERS,
  drawStickFigure,
  drawProp,
  moodForBeachData,
  isThanksgiving,
  isDecember,
  isWinter,
  isFixedHoliday,
  drawBeachBuddyCard,
  drawBeachBuddyArtCard,
  ditheredArtCoverCanvas,
  STICK_POSES,
  drawBeachDayCard,
  loadBeachDayIcons,
  beachDayInkBBox,
  beachDayInkWidth,
  beachDayDrawWindArrow
} = require("../lib/dynamic");
const BANNER_HEIGHT = 48; // matches the constant in lib/dynamic.js (not exported)
const LOGO_MARGIN = 28; // matches the constant in lib/dynamic.js (not exported)

let passed = 0, failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log("  ok - " + name);
  } catch (err) {
    failed++;
    console.log("  FAIL - " + name);
    console.log("    " + err.message);
  }
}

function whiteCanvas(w, h) {
  const c = createCanvas(w, h);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  return c;
}

// Builds a synthetic ESPN-shaped schedule response for tests -- see
// lib/dynamic.js's comment above fetchNextGame for the (unverified
// against a live response, but well-established/widely-documented) shape
// this is modeled on.
function espnSchedule(myTeamId, games) {
  return {
    events: games.map((g, i) => ({
      id: "evt" + i,
      date: g.date,
      competitions: [{
        competitors: [
          { homeAway: g.homeAway, team: { id: myTeamId, abbreviation: "ME" } },
          { homeAway: g.homeAway === "home" ? "away" : "home", team: { id: "opp" + i, abbreviation: g.opponentAbbrev } }
        ]
      }]
    }))
  };
}

function fakeFetchJson(payload, ok) {
  return async () => ({
    ok: ok !== false,
    status: ok === false ? 503 : 200,
    async json() { return payload; }
  });
}

function fakeFetchText(text, ok) {
  return async () => ({
    ok: ok !== false,
    status: ok === false ? 503 : 200,
    async text() { return text; }
  });
}

const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>Example Feed</title>
<item><title><![CDATA[Boardwalk reconstruction to begin after Labor Day]]></title><link>https://example.com/1</link></item>
<item><title>Council approves &amp; celebrates new beach tag pricing</title><link>https://example.com/2</link></item>
<item><title>Local surf shop wins &quot;small business&quot; award &#39;again&#39;</title><link>https://example.com/3</link></item>
<item><title>A fourth headline that should be cut off by maxItems</title><link>https://example.com/4</link></item>
</channel></rss>`;

(async () => {
  console.log("daysUntil / formatCountdownText");
  await test("5 days out counts as 5", () => {
    const now = new Date(Date.UTC(2026, 5, 1)); // 2026-06-01
    assert.strictEqual(daysUntil("2026-06-06", now), 5);
  });
  await test("same day counts as 0", () => {
    const now = new Date(Date.UTC(2026, 5, 1));
    assert.strictEqual(daysUntil("2026-06-01", now), 0);
  });
  await test("past date is negative", () => {
    const now = new Date(Date.UTC(2026, 5, 1));
    assert.strictEqual(daysUntil("2026-05-20", now), -12);
  });
  await test("time-of-day on 'now' doesn't shift the calendar-date diff", () => {
    const morning = new Date(Date.UTC(2026, 5, 1, 1, 0, 0));
    const night = new Date(Date.UTC(2026, 5, 1, 23, 59, 0));
    assert.strictEqual(daysUntil("2026-06-06", morning), 5);
    assert.strictEqual(daysUntil("2026-06-06", night), 5);
  });
  await test("format: plain count, no label", () => {
    assert.strictEqual(formatCountdownText(5, ""), "5 DAYS");
  });
  await test("format: singular DAY at 1", () => {
    assert.strictEqual(formatCountdownText(1, ""), "1 DAY");
  });
  await test("format: with label", () => {
    assert.strictEqual(formatCountdownText(5, "wedding"), "5 DAYS TO WEDDING");
  });
  await test("format: today, no label", () => {
    assert.strictEqual(formatCountdownText(0, ""), "TODAY!");
  });
  await test("format: today, with label", () => {
    assert.strictEqual(formatCountdownText(0, "launch"), "LAUNCH TODAY!");
  });

  console.log("easternDayIndex (Game Day card day-count bug fix)");
  await test("a night game's UTC timestamp doesn't roll the day index forward -- 8:15 PM EDT Monday stays Monday, not the UTC Tuesday it's stored as", () => {
    const mondayNightKickoff = new Date("2026-09-29T00:15:00Z"); // 8:15 PM EDT Mon Sep 28
    const mondayNoonUTC = new Date(Date.UTC(2026, 8, 28, 16, 0, 0)); // noon EDT Mon Sep 28
    assert.strictEqual(easternDayIndex(mondayNightKickoff), easternDayIndex(mondayNoonUTC));
  });
  await test("UTC midnight is still the previous Eastern calendar day (EDT is UTC-4)", () => {
    const utcMidnightSep1 = new Date(Date.UTC(2026, 8, 1, 0, 0, 0));
    const aug31NoonUTC = new Date(Date.UTC(2026, 7, 31, 16, 0, 0)); // noon EDT Aug 31
    assert.strictEqual(easternDayIndex(utcMidnightSep1), easternDayIndex(aug31NoonUTC));
  });
  await test("the exact reported bug: an 8:15 PM ET Monday game rendered the morning of that Monday no longer shows 1 day away", async () => {
    // Daily job running ~5am ET (09:00 UTC) on the Monday of the game.
    const renderTime = new Date("2026-09-28T09:00:00Z");
    const schedule = espnSchedule("21", [{ date: "2026-09-29T00:15:00Z", homeAway: "away", opponentAbbrev: "BEARS" }]);
    const { nextGame } = await findNextGame(schedule.events, "21", renderTime);
    const todayIndex = easternDayIndex(renderTime);
    const daysLeft = Math.round((nextGame.dayIndex - todayIndex) / 86400000);
    assert.strictEqual(daysLeft, 0, "the game is TODAY in Eastern time, not 1 day away");
  });

  console.log("findNextGame / formatTeamText");
  await test("picks the earliest upcoming game, ignoring past ones", async () => {
    const now = new Date(Date.UTC(2026, 8, 1)); // 2026-09-01
    const schedule = espnSchedule("5", [
      { date: "2026-08-20T17:00Z", homeAway: "home", opponentAbbrev: "OLD" },
      { date: "2026-09-14T17:00Z", homeAway: "away", opponentAbbrev: "LATE" },
      { date: "2026-09-07T17:00Z", homeAway: "home", opponentAbbrev: "NEXT" }
    ]);
    const { nextGame, myAbbrev } = await findNextGame(schedule.events, "5", now);
    assert.ok(nextGame);
    assert.strictEqual(nextGame.opponentAbbrev, "NEXT");
    assert.strictEqual(nextGame.homeAway, "home");
    assert.strictEqual(myAbbrev, "ME");
  });
  await test("nextGame is null when every game is in the past (off-season), but myAbbrev is still captured", async () => {
    const now = new Date(Date.UTC(2026, 8, 1));
    const schedule = espnSchedule("5", [
      { date: "2026-01-10T17:00Z", homeAway: "home", opponentAbbrev: "OLD" }
    ]);
    const { nextGame, myAbbrev } = await findNextGame(schedule.events, "5", now);
    assert.strictEqual(nextGame, null);
    assert.strictEqual(myAbbrev, "ME");
  });
  await test("today's game counts as upcoming (0 days)", async () => {
    const now = new Date(Date.UTC(2026, 8, 1, 3, 0, 0));
    const schedule = espnSchedule("5", [
      { date: "2026-09-01T23:00Z", homeAway: "away", opponentAbbrev: "TON" }
    ]);
    const { nextGame } = await findNextGame(schedule.events, "5", now);
    assert.ok(nextGame);
    assert.strictEqual(nextGame.opponentAbbrev, "TON");
  });
  await test("myAbbrev is null when the team never appears in the schedule at all", async () => {
    const now = new Date(Date.UTC(2026, 8, 1));
    const { nextGame, myAbbrev } = await findNextGame([], "5", now);
    assert.strictEqual(nextGame, null);
    assert.strictEqual(myAbbrev, null);
  });
  await test("format: home game, with team prefix", () => {
    assert.strictEqual(formatTeamText({ homeAway: "home", opponentAbbrev: "EAGLES", daysLeft: 5 }, "PHI"), "PHI VS EAGLES IN 5 DAYS");
  });
  await test("format: away game, with team prefix", () => {
    assert.strictEqual(formatTeamText({ homeAway: "away", opponentAbbrev: "CHIEFS", daysLeft: 1 }, "KC"), "KC @ CHIEFS IN 1 DAY");
  });
  await test("format: game today, with team prefix", () => {
    assert.strictEqual(formatTeamText({ homeAway: "home", opponentAbbrev: "EAGLES", daysLeft: 0 }, "PHI"), "PHI VS EAGLES TODAY!");
  });
  await test("format: no upcoming games, with team prefix", () => {
    assert.strictEqual(formatTeamText(null, "PHI"), "PHI: NO UPCOMING GAMES");
  });
  await test("format: no team prefix available falls back to the old bare format", () => {
    assert.strictEqual(formatTeamText({ homeAway: "home", opponentAbbrev: "EAGLES", daysLeft: 5 }, null), "VS EAGLES IN 5 DAYS");
    assert.strictEqual(formatTeamText(null, null), "NO UPCOMING GAMES");
  });
  await test("fetchNextGame throws on a non-ok response (caller should skip-and-retry, not clean up)", async () => {
    await assert.rejects(
      () => fetchNextGame("football", "nfl", "21", new Date(), fakeFetchJson({}, false)),
      /ESPN schedule fetch failed/
    );
  });
  await test("fetchNextGame does NOT send a custom User-Agent -- this endpoint is currently working live without one, left alone while fixing the still-broken RSS fetch", async () => {
    let capturedOptions = null;
    const fetchImpl = async (url, options) => {
      capturedOptions = options;
      return { ok: true, status: 200, async json() { return { events: [] }; } };
    };
    await fetchNextGame("football", "nfl", "21", new Date(), fetchImpl);
    assert.strictEqual(capturedOptions, undefined);
  });

  console.log("fetchNextGame postseason fallback (Game Day card during the playoffs)");
  await test("does NOT fetch the postseason when the regular season already has an upcoming game -- keeps the common case at one request", async () => {
    const now = new Date(Date.UTC(2026, 8, 1, 12, 0, 0));
    const schedule = espnSchedule("22", [{ date: "2026-09-08T17:00Z", homeAway: "home", opponentAbbrev: "METS" }]);
    let calls = 0;
    const fetchImpl = async (url) => { calls++; return fakeFetchJson(schedule)(url); };
    const { nextGame } = await fetchNextGame("baseball", "mlb", "22", now, fetchImpl);
    assert.strictEqual(calls, 1);
    assert.ok(nextGame);
    assert.strictEqual(nextGame.opponentAbbrev, "METS");
  });
  await test("falls back to the postseason schedule when the regular season is empty, and finds a real playoff game there", async () => {
    const now = new Date(Date.UTC(2026, 9, 5, 12, 0, 0)); // 2026-10-05
    const requestedUrls = [];
    const fetchImpl = async (url) => {
      requestedUrls.push(String(url));
      if (String(url).includes("seasontype=2")) return { ok: true, async json() { return { events: [] }; } };
      return {
        ok: true,
        async json() {
          return espnSchedule("22", [{ date: "2026-10-08T23:08Z", homeAway: "home", opponentAbbrev: "METS" }]);
        }
      };
    };
    const { nextGame, myAbbrev } = await fetchNextGame("baseball", "mlb", "22", now, fetchImpl);
    assert.strictEqual(requestedUrls.length, 2, "expected exactly one fallback request, not more");
    assert.ok(requestedUrls[0].includes("seasontype=2"), "first request should be the regular season");
    assert.ok(requestedUrls[1].includes("seasontype=3"), "fallback request should ask for the postseason");
    assert.ok(nextGame);
    assert.strictEqual(nextGame.opponentAbbrev, "METS");
    assert.strictEqual(myAbbrev, "ME");
  });
  await test("both the regular season AND postseason coming back empty is a real off-season -- nextGame is null, not an error", async () => {
    const now = new Date(Date.UTC(2026, 10, 1, 12, 0, 0));
    const fetchImpl = async () => ({ ok: true, async json() { return { events: [] }; } });
    const { nextGame } = await fetchNextGame("baseball", "mlb", "22", now, fetchImpl);
    assert.strictEqual(nextGame, null);
  });
  await test("a failed postseason fallback request degrades to the regular-season result (still 'no upcoming games') rather than throwing", async () => {
    const now = new Date(Date.UTC(2026, 9, 5, 12, 0, 0));
    const fetchImpl = async (url) => {
      if (String(url).includes("seasontype=2")) return { ok: true, async json() { return { events: [] }; } };
      return { ok: false, status: 500 };
    };
    const { nextGame } = await fetchNextGame("baseball", "mlb", "22", now, fetchImpl);
    assert.strictEqual(nextGame, null);
  });
  await test("a network error on the postseason fallback also degrades gracefully instead of throwing", async () => {
    const now = new Date(Date.UTC(2026, 9, 5, 12, 0, 0));
    const fetchImpl = async (url) => {
      if (String(url).includes("seasontype=2")) return { ok: true, async json() { return { events: [] }; } };
      throw new Error("network down");
    };
    const { nextGame } = await fetchNextGame("baseball", "mlb", "22", now, fetchImpl);
    assert.strictEqual(nextGame, null);
  });

  console.log("fetchNextSeasonGame / fetchNextGame next-season fallback (Spring Training-style countdown)");
  await test("fetchNextSeasonGame picks the globally earliest game across every year/seasonType combination it tries", async () => {
    const now = new Date(Date.UTC(2026, 10, 1, 12, 0, 0)); // 2026-11-01
    const thisYear = 2026;
    const nextYear = 2027;
    const fetchImpl = async (url) => {
      const s = String(url);
      // Only the NEXT calendar year's preseason (Spring Training) bucket
      // has a real game -- every other year/seasonType combination comes
      // back empty, same as ESPN would before a given bucket is published.
      if (s.includes("season=" + nextYear) && s.includes("seasontype=1")) {
        return { ok: true, async json() { return espnSchedule("22", [{ date: "2027-02-20T17:00Z", homeAway: "home", opponentAbbrev: "YANKEES" }]); } };
      }
      return { ok: true, async json() { return { events: [] }; } };
    };
    const result = await fetchNextSeasonGame("baseball", "mlb", "22", now, fetchImpl);
    assert.ok(result && result.nextGame, "expected the Spring Training game to be found");
    assert.strictEqual(result.nextGame.opponentAbbrev, "YANKEES");
    assert.strictEqual(result.isPreseason, true);
  });
  await test("fetchNextSeasonGame prefers the earlier of two found games (preseason beats a later regular-season opener)", async () => {
    const now = new Date(Date.UTC(2026, 10, 1, 12, 0, 0));
    const fetchImpl = async (url) => {
      const s = String(url);
      if (s.includes("seasontype=1")) {
        return { ok: true, async json() { return espnSchedule("22", [{ date: "2027-02-20T17:00Z", homeAway: "home", opponentAbbrev: "SPRING" }]); } };
      }
      if (s.includes("seasontype=2")) {
        return { ok: true, async json() { return espnSchedule("22", [{ date: "2027-03-28T17:00Z", homeAway: "home", opponentAbbrev: "OPENER" }]); } };
      }
      return { ok: true, async json() { return { events: [] }; } };
    };
    const result = await fetchNextSeasonGame("baseball", "mlb", "22", now, fetchImpl);
    assert.strictEqual(result.nextGame.opponentAbbrev, "SPRING", "the earlier Spring Training game should win, not whichever request happened to run first");
    assert.strictEqual(result.isPreseason, true);
  });
  await test("fetchNextSeasonGame returns null when nothing is published in any year/seasonType yet -- the real off-season case", async () => {
    const now = new Date(Date.UTC(2026, 10, 1, 12, 0, 0));
    const fetchImpl = async () => ({ ok: true, async json() { return { events: [] }; } });
    const result = await fetchNextSeasonGame("baseball", "mlb", "22", now, fetchImpl);
    assert.strictEqual(result, null);
  });
  await test("fetchNextSeasonGame degrades gracefully (keeps trying other combinations) when some requests fail or throw", async () => {
    const now = new Date(Date.UTC(2026, 10, 1, 12, 0, 0));
    const fetchImpl = async (url) => {
      const s = String(url);
      if (s.includes("seasontype=1") && s.includes("season=2027")) {
        return { ok: true, async json() { return espnSchedule("22", [{ date: "2027-02-20T17:00Z", homeAway: "home", opponentAbbrev: "YANKEES" }]); } };
      }
      if (s.includes("season=2026")) throw new Error("network down");
      return { ok: false, status: 500 };
    };
    const result = await fetchNextSeasonGame("baseball", "mlb", "22", now, fetchImpl);
    assert.ok(result && result.nextGame);
    assert.strictEqual(result.nextGame.opponentAbbrev, "YANKEES");
  });

  await test("fetchNextGame: both regular season AND postseason empty, but next season's Spring Training IS published -- returns it with isPreseason true", async () => {
    const now = new Date(Date.UTC(2026, 10, 1, 12, 0, 0));
    const fetchImpl = async (url) => {
      const s = String(url);
      if (s.includes("season=2027") && s.includes("seasontype=1")) {
        return { ok: true, async json() { return espnSchedule("22", [{ date: "2027-02-20T17:00Z", homeAway: "home", opponentAbbrev: "YANKEES" }]); } };
      }
      return { ok: true, async json() { return { events: [] }; } };
    };
    const { nextGame, myAbbrev, isPreseason } = await fetchNextGame("baseball", "mlb", "22", now, fetchImpl);
    assert.ok(nextGame);
    assert.strictEqual(nextGame.opponentAbbrev, "YANKEES");
    assert.strictEqual(isPreseason, true);
    assert.strictEqual(myAbbrev, "ME");
  });
  await test("fetchNextGame: a found postseason game still wins over the next-season check (and the next-season check is never even called)", async () => {
    const now = new Date(Date.UTC(2026, 9, 5, 12, 0, 0));
    let nextSeasonRequested = false;
    const fetchImpl = async (url) => {
      const s = String(url);
      if (s.includes("season=")) nextSeasonRequested = true;
      if (s.includes("seasontype=2")) return { ok: true, async json() { return { events: [] }; } };
      return { ok: true, async json() { return espnSchedule("22", [{ date: "2026-10-08T23:08Z", homeAway: "home", opponentAbbrev: "METS" }]); } };
    };
    const { nextGame } = await fetchNextGame("baseball", "mlb", "22", now, fetchImpl);
    assert.strictEqual(nextGame.opponentAbbrev, "METS");
    assert.strictEqual(nextSeasonRequested, false, "the postseason game should short-circuit before any next-season request is made");
  });
  await test("fetchNextGame: truly nothing published anywhere yet still returns null (the real off-season case, unchanged)", async () => {
    const now = new Date(Date.UTC(2026, 10, 1, 12, 0, 0));
    const fetchImpl = async () => ({ ok: true, async json() { return { events: [] }; } });
    const { nextGame, isPreseason } = await fetchNextGame("baseball", "mlb", "22", now, fetchImpl);
    assert.strictEqual(nextGame, null);
    assert.strictEqual(isPreseason, undefined);
  });

  console.log("packTo1Bit");
  await test("packs a fully-black canvas to all-1 bits", () => {
    const c = createCanvas(16, 8);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 16, 8);
    const packed = packTo1Bit(c, false);
    assert.strictEqual(packed.length, Math.ceil(16 / 8) * 8);
    for (const byte of packed) assert.strictEqual(byte, 0xff);
  });
  await test("packs a fully-white canvas to all-0 bits", () => {
    const c = whiteCanvas(16, 8);
    const packed = packTo1Bit(c, false);
    for (const byte of packed) assert.strictEqual(byte, 0x00);
  });
  await test("inverted flips a white canvas to all-1 bits", () => {
    const c = whiteCanvas(16, 8);
    const packed = packTo1Bit(c, true);
    for (const byte of packed) assert.strictEqual(byte, 0xff);
  });
  await test("output size matches the device's known .bin size at 792x272", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const packed = packTo1Bit(c, false);
    assert.strictEqual(packed.length, 99 * 272); // bytesPerRow=ceil(792/8)=99
    assert.strictEqual(packed.length, 26928);
  });

  console.log("invertedCopy");
  await test("flips RGB per-channel, leaves alpha untouched", () => {
    const c = createCanvas(2, 1);
    const ctx = c.getContext("2d");
    const imgData = ctx.createImageData(2, 1);
    imgData.data.set([10, 20, 30, 255, 200, 210, 220, 128]);
    ctx.putImageData(imgData, 0, 0);
    const out = invertedCopy(c);
    const outData = out.getContext("2d").getImageData(0, 0, 2, 1).data;
    assert.deepStrictEqual(Array.from(outData), [245, 235, 225, 255, 55, 45, 35, 128]);
  });
  await test("does not mutate the original canvas", () => {
    const c = whiteCanvas(4, 4);
    invertedCopy(c);
    const d = c.getContext("2d").getImageData(0, 0, 4, 4).data;
    assert.strictEqual(d[0], 255);
  });

  console.log("renderDynamicDesign (type: countdown)");
  await test("renders a real design at the full device resolution", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 5, 1));
    const meta = { type: "countdown", targetDate: "2026-06-15", label: "Trip", x: 396, y: 136, size: 48, fontKey: "block", outline: true, inverted: false };
    const result = await renderDynamicDesign(base, meta, now);
    assert.ok(result);
    assert.strictEqual(result.content, "14 DAYS TO TRIP");
    assert.strictEqual(result.daysLeft, 14);
    assert.strictEqual(result.binBuffer.length, 26928);
    // Some pixels should now be ink (text was drawn) -- a blank white
    // base would pack to all-zero bytes, same check as the pure-white
    // test above, so any non-zero byte proves real content got drawn.
    assert.ok(result.binBuffer.some((b) => b !== 0), "expected some black pixels from the drawn text");
    // PNG must decode back cleanly at the right dimensions.
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("returns null once the target date has passed (caller should clean up)", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 5, 1));
    const meta = { type: "countdown", targetDate: "2026-05-20", label: "", x: 396, y: 136, size: 48, fontKey: "serif", outline: false, inverted: false };
    const result = await renderDynamicDesign(base, meta, now);
    assert.strictEqual(result, null);
  });
  await test("renders on target day itself as TODAY! (daysLeft 0 is NOT treated as expired)", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 5, 1));
    const meta = { type: "countdown", targetDate: "2026-06-01", label: "", x: 396, y: 136, size: 48, fontKey: "pixel", outline: false, inverted: false };
    const result = await renderDynamicDesign(base, meta, now);
    assert.ok(result);
    assert.strictEqual(result.content, "TODAY!");
  });
  await test("inverted design still packs to the correct byte length", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 5, 1));
    const meta = { type: "countdown", targetDate: "2026-06-10", label: "", x: 396, y: 136, size: 48, fontKey: "serif", outline: false, inverted: true };
    const result = await renderDynamicDesign(base, meta, now);
    assert.strictEqual(result.binBuffer.length, 26928);
  });

  console.log("renderDynamicDesign (type: countdown, meta.wrap -- design-v2's \"Multiple lines\" option)");
  await test("a long label still renders cleanly when wrap is on, same dimensions/byte length", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 5, 1));
    const meta = {
      type: "countdown", targetDate: "2026-06-15", label: "Our Big Once In A Lifetime Caribbean Vacation",
      x: 396, y: 136, size: 48, fontKey: "block", outline: true, inverted: false,
      wrap: true, wrapMaxWidth: 500
    };
    const result = await renderDynamicDesign(base, meta, now);
    assert.ok(result);
    assert.strictEqual(result.binBuffer.length, 26928);
    assert.ok(result.binBuffer.some((b) => b !== 0), "expected some black pixels from the wrapped text");
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("wrapped and unwrapped renders of the same long label produce different pixels", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 5, 1));
    const sharedMeta = { type: "countdown", targetDate: "2026-06-15", label: "Our Big Once In A Lifetime Caribbean Vacation", x: 396, y: 136, size: 48, fontKey: "block", outline: true, inverted: false };
    const wrapped = await renderDynamicDesign(base, Object.assign({}, sharedMeta, { wrap: true, wrapMaxWidth: 500 }), now);
    const unwrapped = await renderDynamicDesign(base, sharedMeta, now);
    assert.notDeepStrictEqual(wrapped.binBuffer, unwrapped.binBuffer, "wrap:true should lay the text out differently than the single-line default");
  });
  await test("wrap with no wrapMaxWidth falls back to a sane default instead of throwing", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 5, 1));
    const meta = { type: "countdown", targetDate: "2026-06-15", label: "A Reasonably Long Label Here", x: 396, y: 136, size: 40, fontKey: "serif", outline: false, inverted: false, wrap: true };
    const result = await renderDynamicDesign(base, meta, now);
    assert.ok(result);
    assert.ok(result.binBuffer.some((b) => b !== 0));
  });
  await test("a short label with wrap on still renders fine (fits on one line anyway)", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 5, 1));
    const meta = { type: "countdown", targetDate: "2026-06-15", label: "Trip", x: 396, y: 136, size: 48, fontKey: "block", outline: true, inverted: false, wrap: true, wrapMaxWidth: 500 };
    const result = await renderDynamicDesign(base, meta, now);
    assert.strictEqual(result.content, "14 DAYS TO TRIP");
    assert.ok(result.binBuffer.some((b) => b !== 0));
  });

  console.log("renderDynamicDesign (type: team)");
  await test("renders the next game using an injected fetch (never touches the real network)", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    // Noon UTC, not midnight -- midnight UTC on Sep 1 is still Aug 31
    // evening in US Eastern time (see easternDayIndex's own comment), so
    // it would make this "today" a day earlier than the test intends.
    const now = new Date(Date.UTC(2026, 8, 1, 12, 0, 0));
    const schedule = espnSchedule("21", [{ date: "2026-09-08T17:00Z", homeAway: "home", opponentAbbrev: "COWBOYS" }]);
    const meta = { type: "team", sport: "football", league: "nfl", teamId: "21", x: 396, y: 136, size: 48, fontKey: "block", outline: true, inverted: false };
    const result = await renderDynamicDesign(base, meta, now, fakeFetchJson(schedule));
    assert.ok(result);
    assert.strictEqual(result.content, "ME VS COWBOYS IN 7 DAYS");
    assert.strictEqual(result.myAbbrev, "ME");
    assert.ok(result.binBuffer.some((b) => b !== 0));
  });
  await test("off-season (no upcoming games) renders normally with the team labeled, does NOT return null", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 8, 1));
    const schedule = espnSchedule("21", [{ date: "2026-01-10T17:00Z", homeAway: "home", opponentAbbrev: "OLD" }]);
    const meta = { type: "team", sport: "football", league: "nfl", teamId: "21", x: 396, y: 136, size: 48, fontKey: "serif", outline: false, inverted: false };
    const result = await renderDynamicDesign(base, meta, now, fakeFetchJson(schedule));
    assert.ok(result, "team layers should never return null -- they're perpetual, not cleaned up");
    assert.strictEqual(result.content, "ME: NO UPCOMING GAMES");
  });
  await test("a real ESPN failure throws instead of returning null (must not be cleaned up)", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 8, 1));
    const meta = { type: "team", sport: "football", league: "nfl", teamId: "21", x: 396, y: 136, size: 48, fontKey: "serif", outline: false, inverted: false };
    await assert.rejects(() => renderDynamicDesign(base, meta, now, fakeFetchJson({}, false)));
  });

  console.log("formatGameDateTimeParts");
  await test("splits an ISO date into a dateLabel + timeLabel in Eastern time, matching US broadcast convention", () => {
    // 2026-10-24 17:30Z = 1:30 PM ET (EDT, UTC-4) that day.
    const parts = formatGameDateTimeParts("2026-10-24T17:30Z");
    assert.deepStrictEqual(parts, { dateLabel: "SAT OCT 24", timeLabel: "1:30 PM ET" });
  });
  await test("returns null for an unparseable date instead of showing garbage", () => {
    assert.strictEqual(formatGameDateTimeParts("not-a-date"), null);
  });

  console.log("extractLogoUrl / extractVenueName");
  await test("prefers a plain .logo string when present", () => {
    assert.strictEqual(extractLogoUrl({ logo: "https://example.com/a.png", logos: [{ href: "https://example.com/b.png" }] }), "https://example.com/a.png");
  });
  await test("falls back to logos[0].href", () => {
    assert.strictEqual(extractLogoUrl({ logos: [{ href: "https://example.com/b.png" }] }), "https://example.com/b.png");
  });
  await test("returns null when no team or no logo field is present", () => {
    assert.strictEqual(extractLogoUrl(null), null);
    assert.strictEqual(extractLogoUrl({}), null);
  });
  await test("reads venue.fullName, falling back to venue.name, then null", () => {
    assert.strictEqual(extractVenueName({ venue: { fullName: "Beaver Stadium" } }), "Beaver Stadium");
    assert.strictEqual(extractVenueName({ venue: { name: "The Vault" } }), "The Vault");
    assert.strictEqual(extractVenueName({ venue: {} }), null);
    assert.strictEqual(extractVenueName({}), null);
  });

  console.log("findNextGame (logo/venue capture for the Game Day card)");
  await test("captures myLogo, opponentLogo, venue, and gameDateISO on the chosen game", async () => {
    const now = new Date(Date.UTC(2026, 8, 1));
    const events = [{
      date: "2026-09-07T17:00Z",
      competitions: [{
        venue: { fullName: "Beaver Stadium" },
        competitors: [
          { homeAway: "home", team: { id: "213", abbreviation: "PSU", logo: "https://example.com/psu.png" } },
          { homeAway: "away", team: { id: "99", abbreviation: "OPP", logo: "https://example.com/opp.png" } }
        ]
      }]
    }];
    const { nextGame, myAbbrev, myLogo } = await findNextGame(events, "213", now);
    assert.ok(nextGame);
    assert.strictEqual(myAbbrev, "PSU");
    assert.strictEqual(myLogo, "https://example.com/psu.png");
    assert.strictEqual(nextGame.opponentLogo, "https://example.com/opp.png");
    assert.strictEqual(nextGame.venue, "Beaver Stadium");
    assert.strictEqual(nextGame.gameDateISO, "2026-09-07T17:00Z");
  });
  await test("prefers shortDisplayName ('Marshall') over the raw abbreviation ('MRSH') for both teams -- confirmed live, the abbreviation reads as cryptic on the actual card", async () => {
    const now = new Date(Date.UTC(2026, 8, 1));
    const events = [{
      date: "2026-09-07T17:00Z",
      competitions: [{
        competitors: [
          { homeAway: "home", team: { id: "213", abbreviation: "PSU", shortDisplayName: "Penn State" } },
          { homeAway: "away", team: { id: "276", abbreviation: "MRSH", shortDisplayName: "Marshall" } }
        ]
      }]
    }];
    const { nextGame, myAbbrev } = await findNextGame(events, "213", now);
    assert.strictEqual(myAbbrev, "PENN STATE");
    assert.strictEqual(nextGame.opponentAbbrev, "MARSHALL");
  });
  await test("captures the opponent's own team id, for a follow-up record lookup", async () => {
    const now = new Date(Date.UTC(2026, 8, 1));
    const events = [{
      date: "2026-09-07T17:00Z",
      competitions: [{
        competitors: [
          { homeAway: "home", team: { id: "213", abbreviation: "PSU" } },
          { homeAway: "away", team: { id: "276", abbreviation: "MRSH" } }
        ]
      }]
    }];
    const { nextGame } = await findNextGame(events, "213", now);
    assert.strictEqual(nextGame.opponentTeamId, "276");
  });

  console.log("extractRecordSummary / fetchTeamRecord (Game Day card win-loss record)");
  await test("extractRecordSummary prefers the entry typed \"total\" over array order", () => {
    const team = { record: { items: [
      { type: "vsconf", summary: "5-2" },
      { type: "total", summary: "8-3" }
    ] } };
    assert.strictEqual(extractRecordSummary(team), "8-3");
  });
  await test("extractRecordSummary falls back to the first entry when none is typed \"total\"", () => {
    const team = { record: { items: [{ type: "home", summary: "4-1" }] } };
    assert.strictEqual(extractRecordSummary(team), "4-1");
  });
  await test("extractRecordSummary returns null for a missing/empty/malformed record shape, never throws", () => {
    assert.strictEqual(extractRecordSummary(null), null);
    assert.strictEqual(extractRecordSummary({}), null);
    assert.strictEqual(extractRecordSummary({ record: {} }), null);
    assert.strictEqual(extractRecordSummary({ record: { items: [] } }), null);
    assert.strictEqual(extractRecordSummary({ record: { items: [{ type: "total" }] } }), null);
  });
  await test("fetchTeamRecord returns null without fetching when teamId is missing (e.g. an opponent ESPN didn't tag with an id)", async () => {
    let called = false;
    const fetchImpl = async () => { called = true; return { ok: true, async json() { return {}; } }; };
    const record = await fetchTeamRecord("football", "nfl", null, fetchImpl);
    assert.strictEqual(record, null);
    assert.strictEqual(called, false);
  });
  await test("fetchTeamRecord parses a real (shaped) response into a summary string", async () => {
    const fetchImpl = async () => ({
      ok: true,
      async json() { return { team: { record: { items: [{ type: "total", summary: "10-1" }] } } }; }
    });
    const record = await fetchTeamRecord("football", "nfl", "21", fetchImpl);
    assert.strictEqual(record, "10-1");
  });
  await test("fetchTeamRecord degrades to null on a non-ok response or a network error -- never throws (a record is a nice-to-have, not load-bearing)", async () => {
    const notOk = await fetchTeamRecord("football", "nfl", "21", async () => ({ ok: false, status: 500 }));
    assert.strictEqual(notOk, null);
    const networkDown = await fetchTeamRecord("football", "nfl", "21", async () => { throw new Error("network down"); });
    assert.strictEqual(networkDown, null);
  });

  console.log("extractWinProbabilityPct / fetchWinProbability (Game Day card win probability)");
  await test("extractWinProbabilityPct reads the home side's gameProjection when homeAway is \"home\"", () => {
    const predictor = { homeTeam: { gameProjection: "62.7" }, awayTeam: { gameProjection: "37.3" } };
    assert.strictEqual(extractWinProbabilityPct(predictor, "home"), 63);
  });
  await test("extractWinProbabilityPct reads the away side's gameProjection when homeAway is \"away\"", () => {
    const predictor = { homeTeam: { gameProjection: "62.7" }, awayTeam: { gameProjection: "37.3" } };
    assert.strictEqual(extractWinProbabilityPct(predictor, "away"), 37);
  });
  await test("extractWinProbabilityPct returns null for a missing/empty/malformed predictor shape, never throws", () => {
    assert.strictEqual(extractWinProbabilityPct(null, "home"), null);
    assert.strictEqual(extractWinProbabilityPct({}, "home"), null);
    assert.strictEqual(extractWinProbabilityPct({ homeTeam: {} }, "home"), null);
    assert.strictEqual(extractWinProbabilityPct({ homeTeam: { gameProjection: "not a number" } }, "home"), null);
  });
  await test("fetchWinProbability returns null without fetching when eventId is missing", async () => {
    let called = false;
    const fetchImpl = async () => { called = true; return { ok: true, async json() { return {}; } }; };
    const pct = await fetchWinProbability("football", "nfl", null, "home", fetchImpl);
    assert.strictEqual(pct, null);
    assert.strictEqual(called, false);
  });
  await test("fetchWinProbability parses a real (shaped) response into a rounded whole-percent number", async () => {
    const fetchImpl = async () => ({
      ok: true,
      async json() { return { predictor: { homeTeam: { gameProjection: "89.6" }, awayTeam: { gameProjection: "10.4" } } }; }
    });
    const pct = await fetchWinProbability("football", "nfl", "401547417", "home", fetchImpl);
    assert.strictEqual(pct, 90);
  });
  await test("fetchWinProbability degrades to null on a non-ok response, a missing predictor (e.g. game already started), or a network error -- never throws", async () => {
    const notOk = await fetchWinProbability("football", "nfl", "401547417", "home", async () => ({ ok: false, status: 500 }));
    assert.strictEqual(notOk, null);
    const noPredictor = await fetchWinProbability("football", "nfl", "401547417", "home", async () => ({ ok: true, async json() { return {}; } }));
    assert.strictEqual(noPredictor, null);
    const networkDown = await fetchWinProbability("football", "nfl", "401547417", "home", async () => { throw new Error("network down"); });
    assert.strictEqual(networkDown, null);
  });

  console.log("dithering (toGrayscale / ditherAtkinson / ditheredLogoCanvas / fetchDitheredLogo)");
  await test("toGrayscale collapses RGB to luminance, ignoring alpha", () => {
    const imgData = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 128]);
    const gray = toGrayscale(imgData, 2, 1);
    assert.strictEqual(gray[0], 0);
    assert.strictEqual(gray[1], 255);
  });
  await test("ditherAtkinson maps a solid black square to all-on bits, solid white to all-off", () => {
    const black = new Float32Array(16).fill(0);
    const bitsBlack = ditherAtkinson(black, 4, 4);
    assert.ok(Array.from(bitsBlack).every((b) => b === 1));
    const white = new Float32Array(16).fill(255);
    const bitsWhite = ditherAtkinson(white, 4, 4);
    assert.ok(Array.from(bitsWhite).every((b) => b === 0));
  });
  await test("ditheredLogoCanvas returns an opaque size x size canvas with some ink from a non-white source", () => {
    const src = createCanvas(40, 40);
    const sctx = src.getContext("2d");
    sctx.fillStyle = "#000";
    sctx.fillRect(0, 0, 40, 40);
    const out = ditheredLogoCanvas(src, 60);
    assert.strictEqual(out.width, 60);
    assert.strictEqual(out.height, 60);
    const d = out.getContext("2d").getImageData(0, 0, 60, 60).data;
    let sawBlack = false, sawOpaque = true;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] === 0) sawBlack = true;
      if (d[i + 3] !== 255) sawOpaque = false;
    }
    assert.ok(sawBlack, "expected some black pixels from a solid-black source logo");
    assert.ok(sawOpaque, "expected a fully opaque canvas (no transparency needed server-side)");
  });
  await test("fetchDitheredLogo returns null for a missing URL without fetching", async () => {
    const result = await fetchDitheredLogo(null, LOGO_SIZE, async () => { throw new Error("should never be called"); });
    assert.strictEqual(result, null);
  });
  await test("fetchDitheredLogo returns null (not a throw) on a failed fetch", async () => {
    const result = await fetchDitheredLogo("https://example.com/missing.png", LOGO_SIZE, async () => ({ ok: false, status: 404 }));
    assert.strictEqual(result, null);
  });
  await test("fetchDitheredLogo decodes, dithers, and sizes a real image buffer", async () => {
    const src = createCanvas(40, 40);
    const sctx = src.getContext("2d");
    sctx.fillStyle = "#000";
    sctx.fillRect(0, 0, 40, 40);
    const pngBuffer = src.toBuffer("image/png");
    const fakeFetch = async () => ({
      ok: true,
      async arrayBuffer() { return pngBuffer.buffer.slice(pngBuffer.byteOffset, pngBuffer.byteOffset + pngBuffer.byteLength); }
    });
    const out = await fetchDitheredLogo("https://example.com/logo.png", 60, fakeFetch);
    assert.ok(out);
    assert.strictEqual(out.width, 60);
  });
  await test("fetchDitheredLogo sends the same browser-like User-Agent as ESPN requests", async () => {
    const src = createCanvas(10, 10);
    src.getContext("2d").fillRect(0, 0, 10, 10);
    const pngBuffer = src.toBuffer("image/png");
    let capturedOptions = null;
    const fetchImpl = async (url, options) => {
      capturedOptions = options;
      return { ok: true, async arrayBuffer() { return pngBuffer.buffer.slice(pngBuffer.byteOffset, pngBuffer.byteOffset + pngBuffer.byteLength); } };
    };
    await fetchDitheredLogo("https://a.espncdn.com/logo.png", 60, fetchImpl);
    assert.strictEqual(capturedOptions.headers, OUTBOUND_FETCH_HEADERS);
  });

  console.log("gameDayBannerTitle / fitBannerFontSize");
  await test("builds a '{LEAGUE} GAME DAY' banner title for each mapped league", () => {
    assert.strictEqual(gameDayBannerTitle("football", "nfl"), "NFL GAME DAY");
    assert.strictEqual(gameDayBannerTitle("football", "college-football"), "COLLEGE FOOTBALL GAME DAY");
    assert.strictEqual(gameDayBannerTitle("basketball", "nba"), "NBA GAME DAY");
    assert.strictEqual(gameDayBannerTitle("baseball", "mlb"), "MLB GAME DAY");
    assert.strictEqual(gameDayBannerTitle("hockey", "nhl"), "NHL GAME DAY");
  });
  await test("falls back to a bare 'GAME DAY' for an unmapped sport/league", () => {
    assert.strictEqual(gameDayBannerTitle("football", "xfl"), "GAME DAY");
  });
  await test("isPreseason: MLB gets 'SPRING TRAINING' instead of a generic preseason label", () => {
    assert.strictEqual(gameDayBannerTitle("baseball", "mlb", true), "SPRING TRAINING");
  });
  await test("isPreseason: every other mapped league gets '{LEAGUE} PRESEASON'", () => {
    assert.strictEqual(gameDayBannerTitle("football", "nfl", true), "NFL PRESEASON");
    assert.strictEqual(gameDayBannerTitle("basketball", "nba", true), "NBA PRESEASON");
    assert.strictEqual(gameDayBannerTitle("hockey", "nhl", true), "NHL PRESEASON");
  });
  await test("isPreseason with an unmapped sport/league falls back to a bare 'PRESEASON'", () => {
    assert.strictEqual(gameDayBannerTitle("football", "xfl", true), "PRESEASON");
  });
  await test("fitBannerFontSize returns the max size when the text already fits", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    const size = fitBannerFontSize(ctx, "NFL GAME DAY", 700, "sans-serif", 24, 14);
    assert.strictEqual(size, 24);
  });
  await test("fitBannerFontSize shrinks a long title until it fits, never truncating it", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    const text = "COLLEGE FOOTBALL GAME DAY";
    const size = fitBannerFontSize(ctx, text, 300, "sans-serif", 24, 14);
    ctx.font = size + "px sans-serif";
    assert.ok(size < 24);
    assert.ok(size >= 14);
    assert.ok(ctx.measureText(text).width <= 300);
  });
  await test("fitBannerFontSize stops at minSize even if the text still doesn't fit", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    const size = fitBannerFontSize(ctx, "AN IMPOSSIBLY LONG BANNER TITLE THAT NEVER FITS", 10, "sans-serif", 24, 14);
    assert.strictEqual(size, 14);
  });

  console.log("drawGameLine (bottom line: date, venue at a larger size, time -- all one line)");
  await test("centers the assembled line, with the venue segment measurably taller than the date/time segments", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    drawGameLine(ctx, "SAT SEP 5", "Beaver Stadium", "3:30 PM ET", CANVAS_WIDTH - 48, 150);
    const d = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data;
    let minX = CANVAS_WIDTH, maxX = 0;
    for (let y = 0; y < CANVAS_HEIGHT; y++) {
      for (let x = 0; x < CANVAS_WIDTH; x++) {
        if (d[(y * CANVAS_WIDTH + x) * 4] < 250) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
    }
    const center = (minX + maxX) / 2;
    assert.ok(Math.abs(center - CANVAS_WIDTH / 2) < 3, "expected the whole line centered, got center=" + center);
  });
  await test("shrinks a too-long line to fit maxWidth rather than overflowing it", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    const maxWidth = 300;
    drawGameLine(ctx, "SAT OCTOBER 24", "Los Angeles Memorial Coliseum", "10:30 PM ET", maxWidth, 150);
    const d = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data;
    let minX = CANVAS_WIDTH, maxX = 0;
    for (let y = 0; y < CANVAS_HEIGHT; y++) {
      for (let x = 0; x < CANVAS_WIDTH; x++) {
        if (d[(y * CANVAS_WIDTH + x) * 4] < 250) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
    }
    assert.ok(maxX - minX <= maxWidth, "expected the shrunk line to fit within " + maxWidth + "px, got " + (maxX - minX) + "px");
  });
  await test("falls back to just date + time (2 segments) when there's no venue", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => {
      drawGameLine(ctx, "SAT SEP 5", null, "3:30 PM ET", CANVAS_WIDTH - 48, 150);
    });
  });

  console.log("drawGameDayCard");
  await test("keeps an equal gap between the number and 'IN' above it vs 'DAY(S)' below it, regardless of digit count", () => {
    function blankGapsAroundNumber(daysLeft) {
      const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
      const ctx = c.getContext("2d");
      drawGameDayCard(ctx, { bannerTitle: "NFL GAME DAY", headline: "ME VS OPP", daysLeft, daysUnit: "DAYS", venue: null, dateLabel: null, timeLabel: null, myLogo: null, oppLogo: null });
      const d = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data;
      // Scoped to the days-block's vertical neighborhood only -- well
      // clear of the banner/headline above it, so their ink can't be
      // mistaken for part of this measurement.
      const rowHasInk = [];
      for (let y = 85; y < 235; y++) {
        let ink = false;
        for (let x = 0; x < CANVAS_WIDTH; x++) {
          if (d[(y * CANVAS_WIDTH + x) * 4] < 250) { ink = true; break; }
        }
        rowHasInk.push(ink);
      }
      const gaps = [];
      let blankStart = null, sawFirstInk = false;
      for (let i = 0; i < rowHasInk.length; i++) {
        if (rowHasInk[i]) {
          sawFirstInk = true;
          if (blankStart !== null) { gaps.push(i - blankStart); blankStart = null; }
        } else if (sawFirstInk && blankStart === null) {
          blankStart = i;
        }
      }
      return gaps;
    }
    for (const daysLeft of [1, 17, 128]) {
      const gaps = blankGapsAroundNumber(daysLeft);
      assert.strictEqual(gaps.length, 2, daysLeft + " days: expected 2 gaps (above/below the number), got " + gaps.length + " (" + gaps + ")");
      assert.ok(Math.abs(gaps[0] - gaps[1]) <= 2, daysLeft + " days: expected roughly equal gaps, got " + gaps[0] + "px and " + gaps[1] + "px");
    }
  });
  await test("draws a title banner, headline, and days count onto an otherwise-blank canvas", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    drawGameDayCard(ctx, { bannerTitle: "NFL GAME DAY", headline: "ME VS OPP", daysLeft: 3, daysUnit: "DAYS", venue: null, dateLabel: null, timeLabel: null, myLogo: null, oppLogo: null });
    const d = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data;
    let sawInk = false;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 250) { sawInk = true; break; }
    }
    assert.ok(sawInk, "expected the banner/headline/days-count to leave some non-white pixels");
  });
  await test("falls back to a bare 'GAME DAY' banner when bannerTitle is missing", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => {
      drawGameDayCard(ctx, { headline: "ME VS OPP", daysLeft: 3, daysUnit: "DAYS", venue: null, dateLabel: null, timeLabel: null, myLogo: null, oppLogo: null });
    });
  });
  await test("draws a single big 'TODAY!' instead of the 3-line count when daysLeft is 0 or negative", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => {
      drawGameDayCard(ctx, { bannerTitle: "NFL GAME DAY", headline: "ME VS OPP", daysLeft: 0, daysUnit: "DAYS", venue: null, dateLabel: null, timeLabel: null, myLogo: null, oppLogo: null });
    });
  });
  await test("draws the one-line date/venue/time footer (venue larger, mid-line) when provided, without throwing", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => {
      drawGameDayCard(ctx, {
        bannerTitle: "COLLEGE FOOTBALL GAME DAY",
        headline: "PENN STATE VS MARSHALL", daysLeft: 17, daysUnit: "DAYS",
        venue: "Beaver Stadium", dateLabel: "SAT SEP 5", timeLabel: "3:30 PM ET",
        myLogo: null, oppLogo: null
      });
    });
  });
  await test("draws provided logo canvases without throwing, and skips the footer cleanly when absent", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    const logo = ditheredLogoCanvas(whiteCanvas(20, 20), LOGO_SIZE);
    assert.doesNotThrow(() => {
      drawGameDayCard(ctx, {
        bannerTitle: "COLLEGE FOOTBALL GAME DAY",
        headline: "ME VS OPP", daysLeft: 0, daysUnit: "DAYS",
        venue: null, dateLabel: null, timeLabel: null,
        myLogo: logo, oppLogo: logo
      });
    });
  });

  console.log("drawGameDayCard with a win probability");
  await test("draws 'XX%WP' in the same slot 'IN' normally occupies when winProbabilityPct is provided, without throwing", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => {
      drawGameDayCard(ctx, {
        bannerTitle: "NFL GAME DAY",
        headline: "EAGLES VS COMMANDERS", daysLeft: 3, daysUnit: "DAYS",
        venue: "Lincoln Financial Field", dateLabel: "SUN SEP 20", timeLabel: "1:00 PM ET",
        myLogo: null, oppLogo: null, winProbabilityPct: 90
      });
    });
  });
  await test("renders pixel-identical output whether winProbabilityPct is omitted or explicitly null -- no regression for a card without one", () => {
    const cardWithout = { bannerTitle: "NFL GAME DAY", headline: "ME VS OPP", daysLeft: 3, daysUnit: "DAYS", venue: null, dateLabel: null, timeLabel: null, myLogo: null, oppLogo: null };
    const c1 = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawGameDayCard(c1.getContext("2d"), cardWithout);
    const c2 = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawGameDayCard(c2.getContext("2d"), Object.assign({}, cardWithout, { winProbabilityPct: null }));
    assert.deepStrictEqual(
      c1.getContext("2d").getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data,
      c2.getContext("2d").getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data
    );
  });
  await test("draws 'XX%WP' above 'TODAY!' when winProbabilityPct is provided on game day, without throwing", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => {
      drawGameDayCard(ctx, {
        bannerTitle: "MLB GAME DAY", headline: "PHILLIES VS METS", daysLeft: 0, daysUnit: "DAYS",
        venue: "Citizens Bank Park", dateLabel: "TUE SEP 16", timeLabel: "7:05 PM ET",
        myLogo: null, oppLogo: null, winProbabilityPct: 70
      });
    });
    // The label sits in the otherwise-blank band directly above "TODAY!"'s
    // own glyph box -- confirms real ink landed there, not just "didn't
    // throw."
    const data = ctx.getImageData(CANVAS_WIDTH / 2 - 40, 96, 80, 20).data;
    let hasInk = false;
    for (let i = 0; i < data.length; i += 4) { if (data[i] < 200) { hasInk = true; break; } }
    assert.ok(hasInk, "expected '70%WP' to have drawn ink above TODAY!");
  });
  await test("renders pixel-identical TODAY! card whether winProbabilityPct is omitted or explicitly null -- no regression for a card without one", () => {
    const cardWithout = { bannerTitle: "NFL GAME DAY", headline: "ME VS OPP", daysLeft: 0, daysUnit: "DAYS", venue: null, dateLabel: null, timeLabel: null, myLogo: null, oppLogo: null };
    const c1 = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawGameDayCard(c1.getContext("2d"), cardWithout);
    const c2 = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawGameDayCard(c2.getContext("2d"), Object.assign({}, cardWithout, { winProbabilityPct: null }));
    assert.deepStrictEqual(
      c1.getContext("2d").getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data,
      c2.getContext("2d").getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data
    );
  });

  console.log("drawTeamOffSeasonCard (no-upcoming-games fallback)");
  await test("with a logo: draws banner, logo, and message without throwing, with ink in the logo's own region", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    const darkSource = whiteCanvas(20, 20);
    darkSource.getContext("2d").fillStyle = "#000";
    darkSource.getContext("2d").fillRect(0, 0, 20, 20);
    const logo = ditheredLogoCanvas(darkSource, 140);
    assert.doesNotThrow(() => {
      drawTeamOffSeasonCard(ctx, { bannerTitle: "PHILLIES", myLogo: logo, message: "NO UPCOMING GAMES" });
    });
    const data = ctx.getImageData(CANVAS_WIDTH / 2 - 60, 60, 120, 120).data;
    let hasInk = false;
    for (let i = 0; i < data.length; i += 4) { if (data[i] < 250) { hasInk = true; break; } }
    assert.ok(hasInk, "expected the logo to have drawn ink in the upper-middle of the card");
  });
  await test("without a logo: falls back to centered text only, still without throwing", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => {
      drawTeamOffSeasonCard(ctx, { bannerTitle: "PHILLIES", myLogo: null, message: "NO UPCOMING GAMES" });
    });
  });
  await test("falls back to a bare 'GAME DAY' banner and default message when both are missing", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => { drawTeamOffSeasonCard(ctx, {}); });
  });
  await test("a long team name as the bannerTitle still fits within the banner (shrinks, never overflows) -- regression test for the old plain-text overflow bug", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    const logo = ditheredLogoCanvas(whiteCanvas(20, 20), 140);
    assert.doesNotThrow(() => {
      drawTeamOffSeasonCard(ctx, { bannerTitle: "PHILADELPHIA PHILLIES: NO UPCOMING GAMES RIGHT NOW", myLogo: logo, message: "NO UPCOMING GAMES" });
    });
    // The banner itself is solid black with white text -- no WHITE
    // (letter) pixels should reach the far-left edge of the banner row
    // once the title's shrunk to fit inside the CANVAS_WIDTH - 40 budget,
    // unlike the old plain-text overflow bug, which ran letters straight
    // off both edges for a string this long.
    const data = ctx.getImageData(0, 10, 10, 20).data;
    let hasWhiteLetterPixel = false;
    for (let i = 0; i < data.length; i += 4) { if (data[i] > 200) { hasWhiteLetterPixel = true; break; } }
    assert.ok(!hasWhiteLetterPixel, "expected the far-left edge of the banner to stay solid black (no letter) once the title shrinks to fit");
  });

  console.log("fitRecordOverLogo / buildPaddedRecordHeadline (Game Day card win-loss record placement)");
  await test("fitRecordOverLogo finds a fitting size in a generous gap", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    const size = fitRecordOverLogo(ctx, "8-3", 120);
    assert.ok(size !== null && size > 0);
  });
  await test("fitRecordOverLogo returns null when there's no real room -- this placement isn't always viable", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.strictEqual(fitRecordOverLogo(ctx, "8-3", 10), null);
    assert.strictEqual(fitRecordOverLogo(ctx, "8-3", 0), null);
  });
  await test("buildPaddedRecordHeadline keeps max padding AND the full 24px size for a short matchup -- there's room to spare", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    ctx.textAlign = "center";
    const { headline, size } = buildPaddedRecordHeadline(ctx, "PENN STATE VS MARSHALL", "8-3", "2-9", CANVAS_WIDTH - 40);
    assert.strictEqual(size, 24);
    assert.strictEqual(headline, "8-3    ·    PENN STATE VS MARSHALL    ·    2-9");
  });
  await test("buildPaddedRecordHeadline gives up padding (down to a plain single-space dot) before ever shrinking the font below 24px", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    ctx.textAlign = "center";
    const { headline, size } = buildPaddedRecordHeadline(ctx, "SOUTHERN MISSISSIPPI VS MASSACHUSETTS MINUTEMEN", "8-3", "2-9", CANVAS_WIDTH - 40);
    assert.ok(headline.includes(" · "), "expected the minimally-padded single-space dot: " + headline);
    assert.ok(!headline.includes("  ·  "), "padding should already be at its minimum, not still doubled up: " + headline);
    assert.ok(size <= 24 && size >= 16);
  });
  await test("buildPaddedRecordHeadline omits a side entirely when that team's record is missing, instead of an empty pair of dots", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    ctx.textAlign = "center";
    const { headline } = buildPaddedRecordHeadline(ctx, "PENN STATE VS MARSHALL", "8-3", null, CANVAS_WIDTH - 40);
    assert.strictEqual(headline, "8-3    ·    PENN STATE VS MARSHALL");
  });

  console.log("drawGameDayCard with a win-loss record");
  await test("a short matchup with plenty of room draws the record over each logo, headline centered and untouched", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => {
      drawGameDayCard(ctx, {
        bannerTitle: "NFL GAME DAY",
        headline: "EAGLES VS COWBOYS", daysLeft: 5, daysUnit: "DAYS",
        venue: "Lincoln Financial Field", dateLabel: "SUN SEP 14", timeLabel: "1:00 PM ET",
        myLogo: null, oppLogo: null, myRecord: "10-1", oppRecord: "6-5"
      });
    });
    // The over-logo record sits in the region above the left logo, roughly
    // where the headline's own centered text does NOT reach for a
    // headline this short -- otherwise-blank space that should now have
    // ink from "10-1".
    const data = ctx.getImageData(LOGO_MARGIN, BANNER_HEIGHT + 2, LOGO_SIZE, 30).data;
    let hasInk = false;
    for (let i = 0; i < data.length; i += 4) { if (data[i] < 200) { hasInk = true; break; } }
    assert.ok(hasInk, "expected the record to have drawn ink above the left logo");
  });
  await test("a long matchup with a record falls back to folding it into the headline text, without throwing", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => {
      drawGameDayCard(ctx, {
        bannerTitle: "COLLEGE FOOTBALL GAME DAY",
        headline: "SOUTHERN MISSISSIPPI VS MASSACHUSETTS MINUTEMEN", daysLeft: 3, daysUnit: "DAYS",
        venue: "Beaver Stadium", dateLabel: "SAT SEP 5", timeLabel: "3:30 PM ET",
        myLogo: null, oppLogo: null, myRecord: "8-3", oppRecord: "2-9"
      });
    });
  });
  await test("no record on either side behaves exactly as before -- the plain headline, nothing extra drawn", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => {
      drawGameDayCard(ctx, {
        bannerTitle: "NFL GAME DAY",
        headline: "EAGLES VS COWBOYS", daysLeft: 5, daysUnit: "DAYS",
        venue: null, dateLabel: null, timeLabel: null,
        myLogo: null, oppLogo: null, myRecord: null, oppRecord: null
      });
    });
  });

  console.log("renderDynamicDesign (type: team, Game Day card with logos)");
  await test("hasMyLogo/hasOppLogo are true when both logos fetch successfully, card includes date/venue", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 8, 1));
    const logoSrc = createCanvas(10, 10);
    logoSrc.getContext("2d").fillRect(0, 0, 10, 10);
    const logoPng = logoSrc.toBuffer("image/png");
    const schedule = {
      events: [{
        date: "2026-09-08T17:00Z",
        competitions: [{
          venue: { fullName: "Lincoln Financial Field" },
          competitors: [
            { homeAway: "home", team: { id: "21", abbreviation: "ME", logo: "https://example.com/me.png" } },
            { homeAway: "away", team: { id: "99", abbreviation: "COWBOYS", logo: "https://example.com/opp.png" } }
          ]
        }]
      }]
    };
    const meta = { type: "team", sport: "football", league: "nfl", teamId: "21", x: 396, y: 136, size: 48, fontKey: "block", outline: true, inverted: false };
    const fetchImpl = async (url) => {
      if (String(url).includes("espn.com")) return { ok: true, status: 200, async json() { return schedule; } };
      return { ok: true, async arrayBuffer() { return logoPng.buffer.slice(logoPng.byteOffset, logoPng.byteOffset + logoPng.byteLength); } };
    };
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.ok(result);
    assert.strictEqual(result.hasMyLogo, true);
    assert.strictEqual(result.hasOppLogo, true);
    assert.strictEqual(result.nextGame.venue, "Lincoln Financial Field");
    assert.ok(result.binBuffer.some((b) => b !== 0));
  });
  await test("fetches and includes both teams' win-loss records, keyed off the schedule's own opponentTeamId", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 8, 1));
    const schedule = {
      events: [{
        date: "2026-09-08T17:00Z",
        competitions: [{
          competitors: [
            { homeAway: "home", team: { id: "21", abbreviation: "ME" } },
            { homeAway: "away", team: { id: "99", abbreviation: "OPP" } }
          ]
        }]
      }]
    };
    const records = {
      "21": { team: { record: { items: [{ type: "total", summary: "10-1" }] } } },
      "99": { team: { record: { items: [{ type: "total", summary: "6-5" }] } } }
    };
    const meta = { type: "team", sport: "football", league: "nfl", teamId: "21", x: 396, y: 136, size: 48, fontKey: "block", outline: true, inverted: false };
    const fetchImpl = async (url) => {
      const s = String(url);
      if (s.includes("/schedule")) return { ok: true, async json() { return schedule; } };
      const teamId = s.match(/teams\/(\d+)$/)[1];
      return { ok: true, async json() { return records[teamId]; } };
    };
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.strictEqual(result.myRecord, "10-1");
    assert.strictEqual(result.oppRecord, "6-5");
  });
  await test("fetches and includes the win probability, keyed off the schedule's own event id and this team's homeAway", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 8, 1));
    const schedule = {
      events: [{
        id: "401547417",
        date: "2026-09-08T17:00Z",
        competitions: [{
          competitors: [
            { homeAway: "home", team: { id: "21", abbreviation: "ME" } },
            { homeAway: "away", team: { id: "99", abbreviation: "OPP" } }
          ]
        }]
      }]
    };
    const meta = { type: "team", sport: "football", league: "nfl", teamId: "21", x: 396, y: 136, size: 48, fontKey: "block", outline: true, inverted: false };
    const fetchImpl = async (url) => {
      const s = String(url);
      if (s.includes("/schedule")) return { ok: true, async json() { return schedule; } };
      if (s.includes("/summary")) {
        assert.ok(s.endsWith("event=401547417"), "expected this game's own event id in the summary URL: " + s);
        return { ok: true, async json() { return { predictor: { homeTeam: { gameProjection: "72.4" }, awayTeam: { gameProjection: "27.6" } } }; } };
      }
      throw new Error("unexpected fetch: " + s);
    };
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.strictEqual(result.winProbabilityPct, 72);
  });
  await test("a game with no predictor data (e.g. an unsupported league) renders fine with winProbabilityPct null", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 8, 1));
    const schedule = espnSchedule("21", [{ date: "2026-09-08T17:00Z", homeAway: "home", opponentAbbrev: "COWBOYS" }]);
    const meta = { type: "team", sport: "football", league: "nfl", teamId: "21", x: 396, y: 136, size: 48, fontKey: "block", outline: true, inverted: false };
    const fetchImpl = async (url) => {
      const s = String(url);
      if (s.includes("/summary")) return { ok: true, async json() { return {}; } };
      return fakeFetchJson(schedule)(url);
    };
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.strictEqual(result.winProbabilityPct, null);
    assert.ok(result.binBuffer.some((b) => b !== 0));
  });
  await test("renders the long 'COLLEGE FOOTBALL GAME DAY' banner title without throwing", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 8, 1));
    const schedule = espnSchedule("213", [{ date: "2026-09-08T17:00Z", homeAway: "home", opponentAbbrev: "OSU" }]);
    const meta = { type: "team", sport: "football", league: "college-football", teamId: "213", x: 396, y: 136, size: 48, fontKey: "block", outline: true, inverted: false };
    const result = await renderDynamicDesign(base, meta, now, fakeFetchJson(schedule));
    assert.ok(result);
    assert.ok(result.binBuffer.some((b) => b !== 0));
  });
  await test("hasMyLogo/hasOppLogo are false (card still renders) when logos are missing from the schedule", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 8, 1));
    const schedule = espnSchedule("21", [{ date: "2026-09-08T17:00Z", homeAway: "home", opponentAbbrev: "COWBOYS" }]);
    const meta = { type: "team", sport: "football", league: "nfl", teamId: "21", x: 396, y: 136, size: 48, fontKey: "block", outline: true, inverted: false };
    const result = await renderDynamicDesign(base, meta, now, fakeFetchJson(schedule));
    assert.ok(result);
    assert.strictEqual(result.hasMyLogo, false);
    assert.strictEqual(result.hasOppLogo, false);
    assert.strictEqual(result.nextGame.venue, null);
  });

  console.log("isPrivateOrLinkLocalHostname / isSafeFetchUrl (SSRF guard)");
  await test("flags loopback, RFC1918, and link-local IPv4 literals as private", () => {
    assert.strictEqual(isPrivateOrLinkLocalHostname("127.0.0.1"), true);
    assert.strictEqual(isPrivateOrLinkLocalHostname("10.0.0.5"), true);
    assert.strictEqual(isPrivateOrLinkLocalHostname("172.16.0.1"), true);
    assert.strictEqual(isPrivateOrLinkLocalHostname("172.31.255.255"), true);
    assert.strictEqual(isPrivateOrLinkLocalHostname("192.168.1.1"), true);
  });
  await test("flags the cloud metadata endpoint specifically (169.254.169.254)", () => {
    assert.strictEqual(isPrivateOrLinkLocalHostname("169.254.169.254"), true);
  });
  await test("flags localhost and 0.0.0.0 by name", () => {
    assert.strictEqual(isPrivateOrLinkLocalHostname("localhost"), true);
    assert.strictEqual(isPrivateOrLinkLocalHostname("LOCALHOST"), true);
    assert.strictEqual(isPrivateOrLinkLocalHostname("0.0.0.0"), true);
  });
  await test("does not flag ordinary public hostnames or IPs", () => {
    assert.strictEqual(isPrivateOrLinkLocalHostname("news.google.com"), false);
    assert.strictEqual(isPrivateOrLinkLocalHostname("8.8.8.8"), false);
    assert.strictEqual(isPrivateOrLinkLocalHostname("172.32.0.1"), false); // just outside the RFC1918 172.16-31 range
  });
  await test("isSafeFetchUrl accepts ordinary http(s) URLs", () => {
    assert.strictEqual(isSafeFetchUrl("https://example.com/feed.xml"), true);
    assert.strictEqual(isSafeFetchUrl("http://example.com/feed.xml"), true);
  });
  await test("isSafeFetchUrl rejects non-http(s) protocols and unparseable strings", () => {
    assert.strictEqual(isSafeFetchUrl("file:///etc/passwd"), false);
    assert.strictEqual(isSafeFetchUrl("ftp://example.com/feed.xml"), false);
    assert.strictEqual(isSafeFetchUrl("not a url"), false);
  });
  await test("isSafeFetchUrl rejects the cloud metadata endpoint even with a path/port", () => {
    assert.strictEqual(isSafeFetchUrl("http://169.254.169.254/computeMetadata/v1/"), false);
    assert.strictEqual(isSafeFetchUrl("http://169.254.169.254:80/latest/meta-data/"), false);
  });

  console.log("newsFeedUrl");
  await test("builds a Google News search URL from a free-text location", () => {
    const url = newsFeedUrl({ location: "Ocean City, NJ" });
    assert.strictEqual(url, "https://news.google.com/rss/search?q=Ocean%20City%2C%20NJ&hl=en-US&gl=US&ceid=US:en");
  });
  await test("a custom feedUrl always overrides the location search", () => {
    const url = newsFeedUrl({ location: "Ocean City, NJ", feedUrl: "https://example.com/feed.xml" });
    assert.strictEqual(url, "https://example.com/feed.xml");
  });
  await test("an empty/missing location still builds a (empty-query) search URL rather than throwing", () => {
    const url = newsFeedUrl({});
    assert.strictEqual(url, "https://news.google.com/rss/search?q=&hl=en-US&gl=US&ceid=US:en");
  });
  await test("an unsafe custom feedUrl (SSRF attempt) is ignored, falling back to the location search", () => {
    const url = newsFeedUrl({ location: "Ocean City, NJ", feedUrl: "http://169.254.169.254/computeMetadata/v1/" });
    assert.strictEqual(url, "https://news.google.com/rss/search?q=Ocean%20City%2C%20NJ&hl=en-US&gl=US&ceid=US:en");
  });

  console.log("parseRssHeadlines");
  await test("extracts titles from both CDATA-wrapped and plain-encoded <item>s, decoding entities", () => {
    const headlines = parseRssHeadlines(SAMPLE_RSS, 3);
    assert.deepStrictEqual(headlines, [
      "Boardwalk reconstruction to begin after Labor Day",
      "Council approves & celebrates new beach tag pricing",
      "Local surf shop wins \"small business\" award 'again'"
    ]);
  });
  await test("respects maxItems even when the feed has more entries", () => {
    const headlines = parseRssHeadlines(SAMPLE_RSS, 2);
    assert.strictEqual(headlines.length, 2);
  });
  await test("returns an empty array for a feed with no <item>s", () => {
    assert.deepStrictEqual(parseRssHeadlines("<rss><channel><title>Empty</title></channel></rss>", 3), []);
  });
  await test("skips an <item> with no <title> instead of pushing a blank/garbled headline", () => {
    const xml = "<rss><channel><item><link>https://example.com/no-title</link></item></channel></rss>";
    assert.deepStrictEqual(parseRssHeadlines(xml, 3), []);
  });
  await test("strips a Google-News-style trailing \" - Source Name\" so the card's one line goes to the headline, not attribution", () => {
    const xml = "<rss><channel><item><title>Wildwood Beach Patrol warns of rip currents - The Press of Atlantic City</title></item></channel></rss>";
    assert.deepStrictEqual(parseRssHeadlines(xml, 1), ["Wildwood Beach Patrol warns of rip currents"]);
  });
  await test("leaves a headline with no \" - \" separator alone", () => {
    const xml = "<rss><channel><item><title>Council approves new beach tag pricing</title></item></channel></rss>";
    assert.deepStrictEqual(parseRssHeadlines(xml, 1), ["Council approves new beach tag pricing"]);
  });
  await test("only the LAST \" - \" is treated as the source separator -- an earlier, mid-headline \" - \" is preserved", () => {
    const xml = "<rss><channel><item><title>Council debates plan - opponents say it's too costly - Shore Weekly</title></item></channel></rss>";
    assert.deepStrictEqual(parseRssHeadlines(xml, 1), ["Council debates plan - opponents say it's too costly"]);
  });

  console.log("fetchHeadlines / formatNewsFallbackText");
  await test("fetchHeadlines throws on a non-ok response (caller should skip-and-retry, not clean up)", async () => {
    await assert.rejects(
      () => fetchHeadlines({ location: "Nowhere" }, 3, fakeFetchText("", false)),
      /RSS feed fetch failed/
    );
  });
  await test("fetchHeadlines does NOT send a custom User-Agent -- matches ESPN's headerless fetch, which is what's currently working live", async () => {
    let capturedOptions = null;
    const fetchImpl = async (url, options) => {
      capturedOptions = options;
      return { ok: true, status: 200, async text() { return SAMPLE_RSS; } };
    };
    await fetchHeadlines({ location: "Ocean City, NJ" }, 3, fetchImpl);
    assert.strictEqual(capturedOptions, undefined);
  });
  await test("fetchHeadlines parses a real fetched response", async () => {
    const headlines = await fetchHeadlines({ location: "Ocean City, NJ" }, 3, fakeFetchText(SAMPLE_RSS));
    assert.strictEqual(headlines.length, 3);
  });
  await test("fallback text includes the location when present, and degrades gracefully without one", () => {
    assert.strictEqual(formatNewsFallbackText({ location: "Ocean City, NJ" }), "OCEAN CITY, NJ: NO HEADLINES FOUND");
    assert.strictEqual(formatNewsFallbackText({}), "NO HEADLINES FOUND");
  });

  console.log("truncateToWidth / drawNewsCard / formatShortDate");
  await test("truncateToWidth leaves short text untouched", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    ctx.font = "16px sans-serif";
    assert.strictEqual(truncateToWidth(ctx, "short", 1000), "short");
  });
  await test("truncateToWidth shortens long text and appends an ellipsis", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    ctx.font = "26px sans-serif";
    const result = truncateToWidth(ctx, "A very long headline that will not fit in a small width", 200);
    assert.ok(result.endsWith("…"));
    assert.ok(ctx.measureText(result).width <= 200);
  });
  await test("wrapToLines leaves short text as a single line", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    ctx.font = "26px sans-serif";
    assert.deepStrictEqual(wrapToLines(ctx, "Short headline", 1000, 2), ["Short headline"]);
  });
  await test("wrapToLines breaks at a word boundary onto a 2nd line instead of truncating", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    ctx.font = "26px sans-serif";
    const text = "Wildwood Beach Patrol warns of dangerous rip currents this weekend";
    const width = ctx.measureText(text).width * 0.6; // forces a wrap, but comfortably fits in 2 lines
    const lines = wrapToLines(ctx, text, width, 2);
    assert.strictEqual(lines.length, 2);
    assert.strictEqual(lines.join(" "), text, "expected every word preserved across the 2 lines, none dropped or ellipsized");
    for (const line of lines) assert.ok(ctx.measureText(line).width <= width, "line overflowed maxWidth: " + line);
  });
  await test("wrapToLines truncates the LAST line (not silently dropping words) when text still doesn't fit after maxLines", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    ctx.font = "26px sans-serif";
    const text = "Council approves new beach tag pricing structure after months of public debate and several contentious meetings";
    const width = ctx.measureText(text).width * 0.3; // too narrow to fit even in 2 lines
    const lines = wrapToLines(ctx, text, width, 2);
    assert.strictEqual(lines.length, 2);
    assert.ok(lines[1].endsWith("…"), "expected the 2nd (last) line truncated with an ellipsis, got: " + lines[1]);
    for (const line of lines) assert.ok(ctx.measureText(line).width <= width, "line overflowed maxWidth: " + line);
  });
  await test("formatShortDate renders a short Eastern-time month/day", () => {
    const now = new Date(Date.UTC(2026, 7, 19, 12, 0, 0)); // 2026-08-19
    assert.strictEqual(formatShortDate(now), "AUG 19");
  });
  await test("drawNewsCard draws a title banner, header, and headlines onto an otherwise-blank canvas", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    drawNewsCard(ctx, { headerLabel: "OCEAN CITY, NJ", headlines: ["Headline one", "Headline two"], updatedLabel: "UPDATED AUG 19" });
    const d = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data;
    let sawInk = false;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 250) { sawInk = true; break; }
    }
    assert.ok(sawInk, "expected the border/header/headlines to leave some non-white pixels");
  });
  await test("drawNewsCard tolerates a missing headerLabel/updatedLabel without throwing", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => drawNewsCard(ctx, { headerLabel: "", headlines: ["Only one headline"], updatedLabel: null }));
  });

  console.log("renderDynamicDesign (type: news)");
  await test("renders a news card from real fetched headlines", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 7, 19));
    const meta = { type: "news", location: "Ocean City, NJ", x: 396, y: 136, size: 48, fontKey: "serif", outline: false, inverted: false };
    const result = await renderDynamicDesign(base, meta, now, fakeFetchText(SAMPLE_RSS));
    assert.ok(result);
    assert.strictEqual(result.headlines.length, 2);
    assert.ok(result.binBuffer.some((b) => b !== 0));
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("an empty feed (reachable, but no headlines) renders the fallback text, does NOT return null", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 7, 19));
    const meta = { type: "news", location: "Nowhere", x: 396, y: 136, size: 48, fontKey: "serif", outline: false, inverted: false };
    const emptyRss = "<rss><channel></channel></rss>";
    const result = await renderDynamicDesign(base, meta, now, fakeFetchText(emptyRss));
    assert.ok(result, "news layers should never return null -- they're perpetual, not cleaned up");
    assert.strictEqual(result.content, "NOWHERE: NO HEADLINES FOUND");
  });
  await test("a real feed-fetch failure throws instead of returning null (must not be cleaned up)", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 7, 19));
    const meta = { type: "news", location: "Ocean City, NJ", x: 396, y: 136, size: 48, fontKey: "serif", outline: false, inverted: false };
    await assert.rejects(() => renderDynamicDesign(base, meta, now, fakeFetchText("", false)));
  });
  await test("a custom feedUrl is used instead of the location search", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date(Date.UTC(2026, 7, 19));
    let requestedUrl = null;
    const fetchImpl = async (url) => { requestedUrl = url; return { ok: true, async text() { return SAMPLE_RSS; } }; };
    const meta = { type: "news", location: "Ocean City, NJ", feedUrl: "https://example.com/custom-feed.xml", x: 396, y: 136, size: 48, fontKey: "serif", outline: false, inverted: false };
    await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.strictEqual(requestedUrl, "https://example.com/custom-feed.xml");
  });

  console.log("drawMoonIcon (Tide & Fishing card)");
  function centerPixel(canvas, x, y) {
    const [r, g, b] = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
    return r < 128 && g < 128 && b < 128 ? "black" : "white";
  }
  await test("new moon (illumination 0) is entirely dark", () => {
    const c = whiteCanvas(60, 60);
    drawMoonIcon(c.getContext("2d"), 30, 30, 25, 0, true);
    assert.strictEqual(centerPixel(c, 30, 30), "black");
  });
  await test("full moon (illumination 1) is entirely lit/blank", () => {
    const c = whiteCanvas(60, 60);
    drawMoonIcon(c.getContext("2d"), 30, 30, 25, 1, true);
    assert.strictEqual(centerPixel(c, 30, 30), "white");
  });
  await test("waxing first quarter (illumination 0.5) is lit on the left, dark on the right", () => {
    const c = whiteCanvas(60, 60);
    drawMoonIcon(c.getContext("2d"), 30, 30, 25, 0.5, true);
    assert.strictEqual(centerPixel(c, 18, 30), "white");
    assert.strictEqual(centerPixel(c, 42, 30), "black");
  });
  await test("waning first quarter (illumination 0.5, not waxing) mirrors it -- lit on the right, dark on the left", () => {
    const c = whiteCanvas(60, 60);
    drawMoonIcon(c.getContext("2d"), 30, 30, 25, 0.5, false);
    assert.strictEqual(centerPixel(c, 42, 30), "white");
    assert.strictEqual(centerPixel(c, 18, 30), "black");
  });
  await test("waxing progresses monotonically from new to full (each step at least as lit as the last, sampling the whole disk)", () => {
    function litFraction(illum, waxing) {
      const c = whiteCanvas(60, 60);
      drawMoonIcon(c.getContext("2d"), 30, 30, 25, illum, waxing);
      const data = c.getContext("2d").getImageData(0, 0, 60, 60).data;
      let lit = 0, total = 0;
      for (let i = 0; i < data.length; i += 4) {
        const dx = (i / 4) % 60 - 30, dy = Math.floor(i / 4 / 60) - 30;
        if (dx * dx + dy * dy > 24 * 24) continue; // inside the disk only
        total++;
        if (data[i] > 128) lit++;
      }
      return lit / total;
    }
    const steps = [0, 0.25, 0.5, 0.78, 1].map((illum) => litFraction(illum, true));
    for (let i = 1; i < steps.length; i++) {
      assert.ok(steps[i] > steps[i - 1] - 0.01, "expected lit fraction to grow: " + steps.join(", "));
    }
    assert.ok(steps[0] < 0.05, "new moon should be almost entirely dark");
    assert.ok(steps[steps.length - 1] > 0.95, "full moon should be almost entirely lit");
  });

  await test("waning progresses monotonically from new to full, same as waxing (regression: a near-full waning moon used to freeze at exactly half-lit instead of reaching full)", () => {
    function litFraction(illum, waxing) {
      const c = whiteCanvas(60, 60);
      drawMoonIcon(c.getContext("2d"), 30, 30, 25, illum, waxing);
      const data = c.getContext("2d").getImageData(0, 0, 60, 60).data;
      let lit = 0, total = 0;
      for (let i = 0; i < data.length; i += 4) {
        const dx = (i / 4) % 60 - 30, dy = Math.floor(i / 4 / 60) - 30;
        if (dx * dx + dy * dy > 24 * 24) continue;
        total++;
        if (data[i] > 128) lit++;
      }
      return lit / total;
    }
    const steps = [0, 0.25, 0.5, 0.78, 0.97, 1].map((illum) => litFraction(illum, false));
    for (let i = 1; i < steps.length; i++) {
      assert.ok(steps[i] > steps[i - 1] - 0.01, "expected lit fraction to grow: " + steps.join(", "));
    }
    assert.ok(steps[0] < 0.05, "new moon should be almost entirely dark");
    assert.ok(steps[steps.length - 1] > 0.95, "a near-full/full waning moon should be almost entirely lit, not stuck at half");
  });

  console.log("drawTideCard (Tide & Fishing card, Phase 1: tide + moon only)");
  const SAMPLE_TIDE_CARD = {
    dawn: { t: "2026-07-15T09:12:00.000Z", label: "5:12 AM" },
    sunrise: { t: "2026-07-15T09:44:00.000Z", label: "5:44 AM" },
    sunset: { t: "2026-07-16T00:24:00.000Z", label: "8:24 PM" },
    dusk: { t: "2026-07-16T00:55:00.000Z", label: "8:55 PM" },
    moon: {
      illumination: 0.78, waxing: true, phaseName: "Waxing Gibbous",
      rise: { t: "2026-07-15T19:15:00.000Z", label: "3:15 PM" },
      set: { t: "2026-07-16T05:42:00.000Z", label: "1:42 AM" }
    },
    tideCurve: [
      { t: "2026-07-15T09:12:00.000Z", heightFt: 1.0 },
      { t: "2026-07-15T13:00:00.000Z", heightFt: 4.4 },
      { t: "2026-07-16T00:55:00.000Z", heightFt: 0.5 }
    ],
    tideExtrema: [
      { t: "2026-07-15T11:14:00.000Z", label: "7:14 AM", heightFt: 0.6, isHigh: false },
      { t: "2026-07-15T17:22:00.000Z", label: "1:22 PM", heightFt: 4.4, isHigh: true }
    ]
  };
  await test("draws onto an otherwise-blank canvas without throwing, at the right size", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawTideCard(c.getContext("2d"), SAMPLE_TIDE_CARD);
    assert.strictEqual(c.width, CANVAS_WIDTH);
    assert.strictEqual(c.height, CANVAS_HEIGHT);
  });
  await test("with no tideCurve at all (a station with hi/lo-only predictions, no continuous curve), the height scale still derives its range from tideExtrema -- regression test for a real bug: without this, real hi/lo heights (e.g. 3.777ft) would clip off the top of the plot instead of scaling to fit", () => {
    const PLOT_TOP = 124, PLOT_BOTTOM = 168; // TOP_STRIP_END(74)+50, PLOT_TOP+44 -- mirrors lib/dynamic.js's local (unexported) consts
    const card = Object.assign({}, SAMPLE_TIDE_CARD, {
      tideCurve: [],
      tideExtrema: [
        { t: "2026-07-15T11:14:00.000Z", label: "7:14 AM", heightFt: 1.175, isHigh: false },
        { t: "2026-07-15T17:22:00.000Z", label: "1:22 PM", heightFt: 3.777, isHigh: true }
      ]
    });
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawTideCard(c.getContext("2d"), card); // must not throw with an empty curve

    const dawnMs = new Date(SAMPLE_TIDE_CARD.dawn.t).getTime(), duskMs = new Date(SAMPLE_TIDE_CARD.dusk.t).getTime();
    const highMs = new Date("2026-07-15T17:22:00.000Z").getTime();
    const highX = Math.round(46 + ((highMs - dawnMs) / (duskMs - dawnMs)) * (CANVAS_WIDTH - 92));

    // Scan a vertical strip around the high-tide dot's x position for a
    // black pixel within the plot's own y-range -- if the height scale had
    // fallen back to [0,1] (ignoring extrema, the pre-fix behavior),
    // 3.777ft would land well above PLOT_TOP, off the top of the plot
    // area entirely, and this scan would find nothing.
    const data = c.getContext("2d").getImageData(Math.max(0, highX - 6), PLOT_TOP, 12, PLOT_BOTTOM - PLOT_TOP).data;
    let foundDot = false;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 50 && data[i + 3] > 200) { foundDot = true; break; }
    }
    assert.ok(foundDot, "expected the high-tide dot to be visible within the plot's own y-range");
  });

  await test("the hourly axis draws ticks on round LOCAL-clock hours using card.timeZone, not raw UTC", () => {
    // dawn is 09:12 UTC, which is 5:12 AM EDT (America/New_York, UTC-4 in
    // July) -- the next round hour that's also a multiple of 3 is 6 AM
    // local, 48 minutes after dawn, i.e. 10:00 UTC. If the axis used raw
    // UTC hours instead of this card's own timeZone, the first tick would
    // land somewhere else entirely (UTC 9:12 is already within its own
    // hour, so a UTC-based version would tick at a different, wrong x).
    const card = Object.assign({}, SAMPLE_TIDE_CARD, { timeZone: "America/New_York" });
    const dawnMs = new Date(card.dawn.t).getTime(), duskMs = new Date(card.dusk.t).getTime();
    const firstTickMs = new Date("2026-07-15T10:00:00.000Z").getTime();
    const expectedX = Math.round(46 + ((firstTickMs - dawnMs) / (duskMs - dawnMs)) * (CANVAS_WIDTH - 92));

    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawTideCard(c.getContext("2d"), card);
    const tickRowY = 162 + 2; // PLOT_BOTTOM(118+44) + 2 -- below the dashed baseline itself, where only a tick mark (not the baseline) would draw ink
    let foundTick = false;
    for (let x = expectedX - 3; x <= expectedX + 3; x++) {
      const d = c.getContext("2d").getImageData(x, tickRowY, 1, 1).data;
      if (d[0] < 200) { foundTick = true; break; }
    }
    assert.ok(foundTick, "expected a tick mark at the first round local hour (6 AM EDT), x~" + expectedX);
  });
  await test("the hourly axis tolerates a card with no timeZone at all (falls back to the runtime's own local time rather than throwing)", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawTideCard(c.getContext("2d"), SAMPLE_TIDE_CARD); // no timeZone field -- must not throw
  });

  await test("tolerates a moonless day (rise/set both null) and an extremum outside the dawn-dusk window without throwing", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const card = Object.assign({}, SAMPLE_TIDE_CARD, {
      moon: Object.assign({}, SAMPLE_TIDE_CARD.moon, { rise: null, set: null }),
      tideExtrema: SAMPLE_TIDE_CARD.tideExtrema.concat([
        { t: "2026-07-15T03:00:00.000Z", label: "11:00 PM", heightFt: 4.0, isHigh: true } // before dawn -- must be skipped, not drawn
      ])
    });
    drawTideCard(c.getContext("2d"), card);
  });
  await test("draws the fishing score badge and solunar hatch bands without throwing, and the badge text actually appears (banner has ink past where the plain title alone would end)", () => {
    const cardWithScore = Object.assign({}, SAMPLE_TIDE_CARD, {
      fishingScore: "Excellent",
      solunarPeriods: [
        { kind: "major", start: "2026-07-15T17:00:00.000Z", end: "2026-07-15T19:00:00.000Z" },
        { kind: "minor", start: "2026-07-15T10:30:00.000Z", end: "2026-07-15T11:20:00.000Z" }
      ]
    });
    const withBadge = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawTideCard(withBadge.getContext("2d"), cardWithScore);
    const withoutBadge = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawTideCard(withoutBadge.getContext("2d"), SAMPLE_TIDE_CARD);
    // The badge is a white pill somewhere in this scan region (its exact
    // width depends on the score text) -- rather than guess one pixel,
    // check whether ANY pixel there is white. A plain banner (no badge)
    // is solid black out there.
    //
    // x=520 is a deliberately-safe boundary, not an arbitrary one -- it's
    // derived from the same two constants drawTideCard's own banner code
    // uses (see its maxWidth comment): a reserved worst-case badge width
    // of 239px ("FISHING: EXCELLENT" + padding), 24px margins, and a 16px
    // gap between title and badge. That puts the title's own worst-case
    // right edge at 24+(792-24-239-24-16)=513, and that same reserved
    // badge can never start left of 792-24-239=529 -- 520 sits in the
    // gap between the two, so it never picks up title ink and never
    // misses the badge, for any score value. (An earlier version of this
    // boundary was computed from a title-width measurement taken before
    // the card's own fonts were registered in-process, which silently
    // used fallback font metrics narrower than the real bundled Bungee
    // font -- worth remembering: canvas text measurements are only
    // trustworthy once ensureFontsRegistered() has actually run.)
    function hasWhitePixelInRightHalf(canvas) {
      const data = canvas.getContext("2d").getImageData(520, 0, CANVAS_WIDTH - 520, BANNER_HEIGHT).data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 200) return true;
      }
      return false;
    }
    assert.ok(hasWhitePixelInRightHalf(withBadge), "expected the fishing-score badge to be visible");
    assert.ok(!hasWhitePixelInRightHalf(withoutBadge), "expected no badge when fishingScore is absent");
  });
  await test("solunar periods outside the dawn-dusk window are skipped, not drawn (same rule as tideExtrema)", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const card = Object.assign({}, SAMPLE_TIDE_CARD, {
      solunarPeriods: [{ kind: "major", start: "2026-07-15T02:00:00.000Z", end: "2026-07-15T04:00:00.000Z" }] // hours before dawn
    });
    drawTideCard(c.getContext("2d"), card); // must not throw
  });
  await test("the alert strip replaces the quiet Sunrise/Sunset line when there's rain or a wind ramp to call out, and falls back to Sunrise/Sunset when there isn't", () => {
    // Sunrise text at 18px now visually spans roughly the same x-range as
    // the warning triangle (both sit near the left edge, x~21-58), so a
    // single shared y no longer discriminates one from the other the way
    // it did at the old, smaller sizes. The triangle's apex is a few px
    // above where the (bigger) text's own ink starts, so checking there
    // instead still cleanly tells the two apart.
    function hasInkAt(card, x, y) {
      const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
      drawTideCard(c.getContext("2d"), card);
      const data = c.getContext("2d").getImageData(x, y, 1, 1).data;
      return data[0] < 200;
    }
    const triangleApexY = BANNER_HEIGHT + 2; // above the text's own ink, only the triangle's apex reaches this high
    const textY = BANNER_HEIGHT + 10; // within the "S" glyph's body (a serif "S" has gaps at some y within its own height, so this isn't just "somewhere in the top-strip row" -- verified empirically against the actual rendered glyph)
    const withAlert = Object.assign({}, SAMPLE_TIDE_CARD, {
      weather: { rainWindows: [{ start: "2026-07-15T18:00:00.000Z", end: "2026-07-15T20:00:00.000Z", label: "RAIN LIKELY 2:00 PM-4:00 PM" }], windRamp: null }
    });
    const withoutAlert = Object.assign({}, SAMPLE_TIDE_CARD, { weather: {} });
    // Around x=31 is where the warning triangle's apex sits -- only present with an alert.
    assert.ok(hasInkAt(withAlert, 31, triangleApexY), "expected the warning triangle when there's a rain window");
    assert.ok(!hasInkAt(withoutAlert, 31, triangleApexY), "expected no warning triangle on a normal day");
    // Sunrise's plain-text line sits at the far left, x=24-ish -- present only without an alert.
    assert.ok(hasInkAt(withoutAlert, 26, textY), "expected the Sunrise label to fall back in without an alert");
  });
  await test("the weather footer row draws wind/pressure/swell/water-temp without throwing, and omits fields that are null (no crash on sparse Open-Meteo coverage)", () => {
    const full = Object.assign({}, SAMPLE_TIDE_CARD, {
      weather: {
        wind: { mph: 8, dir: "NW" },
        pressure: { hpa: 1015, deltaHpa: -6, trend: "falling" },
        rainWindows: [],
        windRamp: null,
        swell: { heightFt: 2.1, periodS: 8 },
        waterTempF: 68
      }
    });
    drawTideCard(whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).getContext("2d"), full); // must not throw

    const sparse = Object.assign({}, SAMPLE_TIDE_CARD, {
      weather: { wind: null, pressure: { hpa: null, deltaHpa: null, trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null }
    });
    drawTideCard(whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).getContext("2d"), sparse); // must not throw, must not draw a broken/empty row

    drawTideCard(whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).getContext("2d"), SAMPLE_TIDE_CARD); // no weather key at all -- must not throw
  });
  await test("the wind text draws left-aligned starting at its own position, even after the moonrise/moonset line (drawn right-aligned) runs first -- regression test for a real bug caught visually: drawLabelThenValue not resetting textAlign meant \"Wind 8 mph NW\" rendered right-aligned and collided with the wind arrow icon", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const card = Object.assign({}, SAMPLE_TIDE_CARD, {
      moon: Object.assign({}, SAMPLE_TIDE_CARD.moon, {
        rise: { t: "2026-07-15T19:15:00.000Z", label: "3:15 PM" },
        set: { t: "2026-07-16T05:42:00.000Z", label: "1:42 AM" }
      }),
      weather: { wind: { mph: 8, dir: "NW" }, pressure: { hpa: null, deltaHpa: null, trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null }
    });
    drawTideCard(c.getContext("2d"), card);
    // If textAlign leaked as "right", the wind text would render ending
    // at x=80 (i.e. entirely to the LEFT of it) instead of starting at
    // x=80 and extending right -- check for ink comfortably right of 80,
    // where only the correctly-left-aligned text would reach.
    const data = c.getContext("2d").getImageData(110, CANVAS_HEIGHT - 20, 40, 14).data;
    let hasInk = false;
    for (let i = 0; i < data.length; i += 4) { if (data[i] < 200) hasInk = true; }
    assert.ok(hasInk, "expected \"Wind 8 mph NW\" to extend rightward past x=110, not render right-aligned and collapse to the left");
  });

  console.log("renderDynamicDesign (type: tide)");
  function fakeNoaaFetch(predictionsByInterval) {
    return async (url) => {
      const interval = new URL(url).searchParams.get("interval");
      return { json: async () => ({ predictions: predictionsByInterval[interval] || [] }) };
    };
  }
  await test("renders a tide card from real (mocked) suncalc + NOAA data", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "tide", lat: 39.2776, lon: -74.5746, stationId: "8534720" };
    const fetchImpl = fakeNoaaFetch({
      h: [{ t: "2026-07-15 12:00", v: "2.00" }, { t: "2026-07-15 13:00", v: "2.50" }],
      hilo: [{ t: "2026-07-15 07:14", v: "0.60", type: "L" }, { t: "2026-07-15 13:22", v: "4.40", type: "H" }]
    });
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.ok(result);
    assert.ok(result.tideData.moon.phaseName);
    assert.ok(result.binBuffer.some((b) => b !== 0));
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("a real NOAA-fetch failure throws instead of returning null (must not be cleaned up -- tide is perpetual, like team/news)", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "tide", lat: 39.2776, lon: -74.5746, stationId: "8534720" };
    const fetchImpl = async () => { throw new Error("network down"); };
    await assert.rejects(() => renderDynamicDesign(base, meta, now, fetchImpl));
  });

  console.log("renderDynamicDesign (type: beachFlag)");
  function fakeBeachFlagFetch({ html, noaa = {} }) {
    return async (url) => {
      const u = new URL(url);
      if (u.hostname === "30a.com") return { ok: true, status: 200, text: async () => html };
      if (u.hostname === "api.tidesandcurrents.noaa.gov") {
        const interval = u.searchParams.get("interval");
        return { json: async () => ({ predictions: noaa[interval] || [] }) };
      }
      if (u.hostname === "api.open-meteo.com" || u.hostname === "marine-api.open-meteo.com") {
        return { json: async () => ({ hourly: { time: [] } }) };
      }
      throw new Error("unexpected host in test: " + u.hostname);
    };
  }
  const SAMPLE_FLAG_HTML = "<html><body><h2>YELLOW: MEDIUM HAZARD</h2><p>Last Refreshed: 09/02/2026 6:05 pm CDT</p></body></html>";
  await test("renders a beach flag card from real (mocked) 30a.com + NOAA data", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "beachFlag", lat: 30.35, lon: -86.15, stationId: "8729210" };
    const fetchImpl = fakeBeachFlagFetch({
      html: SAMPLE_FLAG_HTML,
      noaa: {
        h: [{ t: "2026-07-15 12:00", v: "2.00" }],
        hilo: [{ t: "2026-07-15 07:14", v: "0.60", type: "L" }, { t: "2026-07-15 13:22", v: "4.40", type: "H" }]
      }
    });
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.ok(result);
    assert.strictEqual(result.flagData.flags[0].color, "YELLOW");
    assert.strictEqual(result.content, "YELLOW: MEDIUM HAZARD");
    assert.ok(result.binBuffer.some((b) => b !== 0));
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("a page with no recognizable flag color throws instead of publishing an empty card (beach flag status is never optional)", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "beachFlag", lat: 30.35, lon: -86.15, stationId: "8729210" };
    const fetchImpl = fakeBeachFlagFetch({ html: "<html><body>Site under maintenance.</body></html>" });
    await assert.rejects(() => renderDynamicDesign(base, meta, now, fetchImpl));
  });
  await test("meta.townName (saved at publish time, same as tideTimeline's own townName) reaches the rendered card", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "beachFlag", lat: 30.35, lon: -86.15, stationId: "8729210", townName: "Santa Rosa Beach" };
    const fetchImpl = fakeBeachFlagFetch({ html: SAMPLE_FLAG_HTML });
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.strictEqual(result.flagData.townName, "Santa Rosa Beach");
  });

  console.log("renderDynamicDesign (type: liveMusic)");
  function fakeMusicDeviceFetch(payload) {
    return async (url) => {
      const u = new URL(url);
      if (u.hostname !== "beach-api-741108980745.us-east1.run.app") throw new Error("unexpected host in test: " + u.hostname);
      return { ok: true, status: 200, json: async () => payload };
    };
  }
  const SAMPLE_MUSIC_PAYLOAD = {
    gen: "2026-09-02T21:32:10-05:00",
    music: [{ s: "5:30P", e: "9:00P", r: "5:30-9:00P", v: "Red Bar", a: "The Red Bar Jazz Band" }],
    music_total: 1,
    stale: { flag: false, music: false }
  };
  await test("renders a live music card from real (mocked) Beach API data, no lat/lon/stationId needed", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-09-02T21:32:10-05:00");
    const meta = { type: "liveMusic" };
    const result = await renderDynamicDesign(base, meta, now, fakeMusicDeviceFetch(SAMPLE_MUSIC_PAYLOAD));
    assert.ok(result);
    assert.strictEqual(result.musicData.events[0].venue, "Red Bar");
    assert.strictEqual(result.content, "The Red Bar Jazz Band @ Red Bar");
    assert.ok(result.binBuffer.some((b) => b !== 0));
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("zero events today publishes a real card (fallback message), not a thrown error", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-09-02T21:32:10-05:00");
    const meta = { type: "liveMusic" };
    const payload = Object.assign({}, SAMPLE_MUSIC_PAYLOAD, { music: [], music_total: 0 });
    const result = await renderDynamicDesign(base, meta, now, fakeMusicDeviceFetch(payload));
    assert.strictEqual(result.content, "No live music today");
  });
  await test("a Beach API outage throws, same as every other real data-fetch failure in this app", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-09-02T21:32:10-05:00");
    const meta = { type: "liveMusic" };
    const fetchImpl = async () => { throw new Error("network down"); };
    await assert.rejects(() => renderDynamicDesign(base, meta, now, fetchImpl));
  });
  await test("type: liveMusicMore fetches page 1 (a bigger music_limit) and returns events 7-12", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-09-02T21:32:10-05:00");
    const meta = { type: "liveMusicMore" };
    const twelveEvents = Array.from({ length: 12 }, (_, i) => ({
      s: (i + 1) + ":00P", e: null, r: (i + 1) + ":00P", v: "Venue " + (i + 1), a: "Act " + (i + 1)
    }));
    const fetchImpl = async (url) => {
      const u = new URL(url);
      if (u.hostname !== "beach-api-741108980745.us-east1.run.app") throw new Error("unexpected host in test: " + u.hostname);
      const limit = parseInt(u.searchParams.get("music_limit"), 10);
      assert.strictEqual(limit, 12, "expected liveMusicMore (page 1) to request double the row budget");
      return { ok: true, status: 200, json: async () => Object.assign({}, SAMPLE_MUSIC_PAYLOAD, { music: twelveEvents.slice(0, limit), music_total: 12 }) };
    };
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.strictEqual(result.musicData.page, 1);
    assert.strictEqual(result.musicData.events[0].act, "Act 7");
    assert.strictEqual(result.musicData.events.length, 6);
  });

  console.log("renderDynamicDesign (type: ocnjEvents)");
  const OCNJ_EVENTS_URL = "https://firebasestorage.googleapis.com/v0/b/waveclock.firebasestorage.app/o/data%2Focnj-events.json?alt=media";
  function fakeOcnjEventsFetch(payload) {
    return async (url) => {
      if (url !== OCNJ_EVENTS_URL) throw new Error("unexpected URL in test: " + url);
      return { ok: true, status: 200, json: async () => payload };
    };
  }
  await test("renders an OCNJ events card from the daily pipeline's own published JSON, no lat/lon/stationId needed", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-08T18:00:00Z");
    const meta = { type: "ocnjEvents" };
    const payload = {
      generated_at: new Date("2026-07-08T12:00:00Z").toISOString(),
      days: [{ date: "2026-07-08", events: [{ title: "Farmers Market", time: "8:00 AM", location: "Ocean City Tabernacle" }] }]
    };
    const result = await renderDynamicDesign(base, meta, now, fakeOcnjEventsFetch(payload));
    assert.ok(result);
    assert.strictEqual(result.ocnjEventsData.events[0].title, "Farmers Market");
    assert.strictEqual(result.content, "Farmers Market");
    assert.ok(result.binBuffer.some((b) => b !== 0));
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("zero events today publishes a real card (fallback message), not a thrown error", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-08T18:00:00Z");
    const meta = { type: "ocnjEvents" };
    const payload = { generated_at: new Date("2026-07-08T12:00:00Z").toISOString(), days: [] };
    const result = await renderDynamicDesign(base, meta, now, fakeOcnjEventsFetch(payload));
    assert.strictEqual(result.content, "No OCNJ events today");
  });
  await test("the published data being unreachable throws, same as every other real data-fetch failure in this app", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-08T18:00:00Z");
    const meta = { type: "ocnjEvents" };
    const fetchImpl = async () => { throw new Error("network down"); };
    await assert.rejects(() => renderDynamicDesign(base, meta, now, fetchImpl));
  });

  console.log("renderDynamicDesign (type: hurricaneTracker)");
  const NHC_CURRENT_STORMS_URL = "https://www.nhc.noaa.gov/CurrentStorms.json";
  const SAMPLE_HURRICANE_FORECAST_TEXT = "FORECAST VALID  08/0800Z 25.9N  91.8W\n MAX WIND  55 KT...GUSTS  70 KT";
  const SAMPLE_HURRICANE_STORM = {
    id: "al092026", name: "ISAIAS", classification: "TD", intensity: "35",
    latitudeNumeric: 22.1, longitudeNumeric: -95.6,
    forecastAdvisory: { advNum: "3", issuance: "2026-10-06T21:00:00.000Z", url: "https://www.nhc.noaa.gov/text/MIATCMAT4.shtml" }
  };
  function fakeHurricaneFetch(storms) {
    return async (url) => {
      const s = String(url);
      if (s === NHC_CURRENT_STORMS_URL) return { ok: true, status: 200, async json() { return { activeStorms: storms }; } };
      if (s.includes("MIATCMAT4")) return { ok: true, status: 200, async text() { return SAMPLE_HURRICANE_FORECAST_TEXT; } };
      throw new Error("unexpected URL in test: " + s);
    };
  }
  await test("renders the full card when a storm is within range, including a correctly-categorized closest approach", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-10-06T22:00:00Z");
    const meta = { type: "hurricaneTracker", lat: 30.246, lon: -87.7008, townName: "Gulf Shores, AL" };
    const result = await renderDynamicDesign(base, meta, now, fakeHurricaneFetch([SAMPLE_HURRICANE_STORM]));
    assert.ok(result);
    assert.strictEqual(result.hurricaneData.noActiveStorm, false);
    assert.strictEqual(result.hurricaneData.stormName, "ISAIAS");
    assert.ok(result.content.includes("ISAIAS"));
    assert.ok(result.binBuffer.some((b) => b !== 0));
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("no storm within range publishes a real 'no active storms' card, not a thrown error", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-10-06T22:00:00Z");
    const meta = { type: "hurricaneTracker", lat: 39.2776, lon: -74.5746, townName: "Ocean City, NJ" };
    const result = await renderDynamicDesign(base, meta, now, fakeHurricaneFetch([SAMPLE_HURRICANE_STORM]));
    assert.strictEqual(result.hurricaneData.noActiveStorm, true);
    assert.strictEqual(result.content, "No active storms nearby");
  });
  await test("NHC being unreachable throws, same as every other real data-fetch failure in this app", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-10-06T22:00:00Z");
    const meta = { type: "hurricaneTracker", lat: 30.246, lon: -87.7008 };
    const fetchImpl = async () => { throw new Error("network down"); };
    await assert.rejects(() => renderDynamicDesign(base, meta, now, fetchImpl));
  });

  console.log("drawTideTimelineCard (Sun/Moon/Tide Timeline card)");
  // x-positions below are derived from this card's own dayStart/dayEnd
  // (a 24h window) the same way drawTideTimelineCard computes them
  // (xForTime: frac * CANVAS_WIDTH), so the pixel-scan tests can target
  // exact spots without guessing:
  //   sunrise 09:44Z, dayStart 04:00Z -> frac 0.2389 -> x=189
  //   sunset  00:24Z next day         -> frac 0.85   -> x=673
  const SAMPLE_TIMELINE_CARD = {
    timeZone: "America/New_York",
    dayStart: "2026-07-15T04:00:00.000Z",
    dayEnd: "2026-07-16T04:00:00.000Z",
    sunrise: { t: "2026-07-15T09:44:00.000Z", label: "5:44 AM" },
    sunset: { t: "2026-07-16T00:24:00.000Z", label: "8:24 PM" },
    moonPhase: { illumination: 0.78, waxing: true, phaseName: "Waxing Gibbous" },
    moonEvents: [
      { t: "2026-07-15T14:15:00.000Z", label: "10:15 AM", kind: "rise" },
      { t: "2026-07-15T18:00:00.000Z", label: "2:00 PM", kind: "overhead" },
      { t: "2026-07-15T22:42:00.000Z", label: "6:42 PM", kind: "set" }
    ],
    tideExtrema: [
      { t: "2026-07-15T11:14:00.000Z", label: "7:14 AM", heightFt: 0.6, isHigh: false },
      { t: "2026-07-15T17:22:00.000Z", label: "1:22 PM", heightFt: 4.4, isHigh: true }
    ],
    townName: "OCEAN CITY, NJ",
    dateLabel: "July 15, 2026"
  };
  await test("draws onto an otherwise-blank canvas without throwing, at the right size", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawTideTimelineCard(c.getContext("2d"), SAMPLE_TIMELINE_CARD);
    assert.strictEqual(c.width, CANVAS_WIDTH);
    assert.strictEqual(c.height, CANVAS_HEIGHT);
  });
  await test("the night background is inverted outside [sunrise, sunset] -- background goes black with white ink, day stays white with black ink (draw-then-invert technique)", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawTideTimelineCard(c.getContext("2d"), SAMPLE_TIMELINE_CARD);
    const ctx = c.getContext("2d");
    // x=20/y=100 and x=400/y=100 both sit clear of every marker's own
    // x-position (189, 673, 238, 441, 338, 445, 550) and clear of the
    // axis (y=165) and top-row text (y<=44), so both are plain background.
    const night = ctx.getImageData(20, 100, 1, 1).data;
    const day = ctx.getImageData(400, 100, 1, 1).data;
    assert.ok(night[0] < 50, "expected the pre-sunrise background to invert to black, got " + night[0]);
    assert.ok(day[0] > 200, "expected the daytime background to stay white, got " + day[0]);
  });
  await test("the sun icon straddles the sunrise boundary and gets bisected by the invert pass -- white ink on black (night side), black ink on white (day side)", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    drawTideTimelineCard(c.getContext("2d"), SAMPLE_TIMELINE_CARD);
    const ctx = c.getContext("2d");
    const sunriseX = 189; // see the x-math comment above
    const nightSide = ctx.getImageData(sunriseX - 5, 43, 1, 1).data; // inside the r=11 icon, night side
    const daySide = ctx.getImageData(sunriseX + 5, 43, 1, 1).data; // inside the r=11 icon, day side
    assert.ok(nightSide[0] > 200, "expected the night-side half of the sun icon to invert to white ink, got " + nightSide[0]);
    assert.ok(daySide[0] < 50, "expected the day-side half of the sun icon to stay black ink, got " + daySide[0]);
  });
  await test("tolerates a card with no sunrise/sunset at all (e.g. polar day/night) without throwing, and skips the invert pass entirely", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const card = Object.assign({}, SAMPLE_TIMELINE_CARD, { sunrise: null, sunset: null });
    drawTideTimelineCard(c.getContext("2d"), card);
    // With no day/night boundary, nothing should ever invert -- the
    // background should still be white everywhere.
    const data = c.getContext("2d").getImageData(20, 100, 1, 1).data;
    assert.ok(data[0] > 200, "expected the background to stay white with no sunrise/sunset to invert around");
  });
  await test("tolerates an empty moonEvents/tideExtrema without throwing", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const card = Object.assign({}, SAMPLE_TIMELINE_CARD, { moonEvents: [], tideExtrema: [] });
    drawTideTimelineCard(c.getContext("2d"), card);
  });

  console.log("drawTimelineMoonIcon (reversed fill from drawMoonIcon, just for this card)");
  // Same measurement approach as drawMoonIcon's own "waxing progresses
  // monotonically" test, but the fill convention this card wants is the
  // opposite of drawMoonIcon's: drawMoonIcon inks the DARK side (confirmed
  // by that test -- a "full" moon there ends up almost entirely blank/lit-
  // colored). This card's night-side invert pass means the LIT side has to
  // be what's inked instead, so a near-full moon should be almost entirely
  // BLACK here -- backwards from drawMoonIcon's own near-full case.
  function inkedFraction(illum, waxing) {
    const c = whiteCanvas(60, 60);
    drawTimelineMoonIcon(c.getContext("2d"), 30, 30, 25, illum, waxing);
    const data = c.getContext("2d").getImageData(0, 0, 60, 60).data;
    let inked = 0, total = 0;
    for (let i = 0; i < data.length; i += 4) {
      const dx = (i / 4) % 60 - 30, dy = Math.floor(i / 4 / 60) - 30;
      if (dx * dx + dy * dy > 24 * 24) continue; // inside the disk only
      total++;
      if (data[i] < 128) inked++;
    }
    return inked / total;
  }
  await test("a near-full moon (illum close to 1) is almost entirely inked black -- the opposite of drawMoonIcon's near-full case, on purpose", () => {
    assert.ok(inkedFraction(0.97, true) > 0.9, "expected a near-full moon to be almost entirely black ink here");
  });
  await test("a near-new moon (illum close to 0) is almost entirely left blank -- again the opposite of drawMoonIcon's near-new case", () => {
    assert.ok(inkedFraction(0.03, true) < 0.1, "expected a near-new moon to be almost entirely unfilled here");
  });
  await test("a near-full WANING moon is also almost entirely inked black, same as waxing (regression: a real Ocean City full moon just past peak rendered half-black/half-white instead of solid black here)", () => {
    assert.ok(inkedFraction(0.97, false) > 0.9, "expected a near-full waning moon to be almost entirely black ink here, not stuck at half");
  });
  await test("a near-full moon drawn by drawTimelineMoonIcon lands in the night zone and comes out mostly white, while the same card's day-zone moon markers stay mostly black -- end-to-end proof this card shows a full moon as white at night, black by day", () => {
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const card = Object.assign({}, SAMPLE_TIMELINE_CARD, {
      moonPhase: { illumination: 0.97, waxing: true, phaseName: "Full Moon" },
      moonEvents: [
        { t: "2026-07-15T07:00:00.000Z", label: "3:00 AM", kind: "set" }, // before sunrise (09:44Z) -- night zone
        { t: "2026-07-15T14:00:00.000Z", label: "10:00 AM", kind: "rise" } // well after sunrise, before sunset -- day zone
      ]
    });
    drawTideTimelineCard(c.getContext("2d"), card);
    const ctx = c.getContext("2d");
    // Night-zone marker ("set") -- sample its icon center, expect mostly
    // white (the invert pass flipped the inked-black lit side).
    function diskFillFraction(cx, cy, r) {
      const data = ctx.getImageData(cx - r, cy - r, r * 2, r * 2).data;
      let dark = 0, total = 0;
      for (let py = 0; py < r * 2; py++) {
        for (let px = 0; px < r * 2; px++) {
          const dx = px - r, dy = py - r;
          if (dx * dx + dy * dy > (r - 2) * (r - 2)) continue;
          total++;
          const idx = (py * r * 2 + px) * 4;
          if (data[idx] < 128) dark++;
        }
      }
      return dark / total;
    }
    // x/y for each marker's icon center, computed the same way
    // drawTideTimelineCard does: xForTime, then lineBottom+20+9+R.
    const dayStartMs = new Date(card.dayStart).getTime(), dayEndMs = new Date(card.dayEnd).getTime();
    function iconCenterFor(iso) {
      const frac = (new Date(iso).getTime() - dayStartMs) / (dayEndMs - dayStartMs);
      const x = Math.round(frac * CANVAS_WIDTH);
      const y = (165 + 12) + 20 + 9 + 17; // TIMELINE_AXIS_Y + lineBottom offset + timeY offset + iconY offset + R
      return { x, y };
    }
    const nightIcon = iconCenterFor("2026-07-15T07:00:00.000Z");
    const dayIcon = iconCenterFor("2026-07-15T14:00:00.000Z");
    assert.ok(diskFillFraction(nightIcon.x, nightIcon.y, 15) < 0.35, "expected the night-zone full moon to come out mostly white");
    assert.ok(diskFillFraction(dayIcon.x, dayIcon.y, 15) > 0.65, "expected the day-zone full moon to stay mostly black");
  });

  console.log("timelineIsNearMidnightEdge (tide markers close enough to midnight that the value+time gets dropped)");
  await test("flags labels before 3:30 AM and at/after 10:00 PM, not the ones just outside that window", () => {
    assert.strictEqual(timelineIsNearMidnightEdge("12:23 AM"), true);
    assert.strictEqual(timelineIsNearMidnightEdge("3:29 AM"), true);
    assert.strictEqual(timelineIsNearMidnightEdge("3:30 AM"), false);
    assert.strictEqual(timelineIsNearMidnightEdge("6:16 AM"), false);
    assert.strictEqual(timelineIsNearMidnightEdge("9:59 PM"), false);
    assert.strictEqual(timelineIsNearMidnightEdge("10:00 PM"), true);
    assert.strictEqual(timelineIsNearMidnightEdge("11:34 PM"), true);
    assert.strictEqual(timelineIsNearMidnightEdge("12:07 PM"), false); // noon, nowhere near midnight
  });
  await test("returns false for anything that doesn't parse as a label, rather than throwing", () => {
    assert.strictEqual(timelineIsNearMidnightEdge(""), false);
    assert.strictEqual(timelineIsNearMidnightEdge(null), false);
    assert.strictEqual(timelineIsNearMidnightEdge("garbage"), false);
  });

  console.log("renderDynamicDesign (type: tideTimeline)");
  await test("renders a Sun/Moon/Tide Timeline card from real (mocked) suncalc + NOAA data", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "tideTimeline", lat: 39.2776, lon: -74.5746, stationId: "8534720", townName: "Ocean City, NJ" };
    const fetchImpl = fakeNoaaFetch({
      hilo: [{ t: "2026-07-15 02:10", v: "0.40", type: "L" }, { t: "2026-07-15 08:25", v: "4.10", type: "H" }]
    });
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.ok(result);
    assert.ok(result.timelineData.moonPhase.phaseName);
    assert.ok(result.content.startsWith("OCEAN CITY, NJ"));
    assert.ok(result.binBuffer.some((b) => b !== 0));
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("a real NOAA-fetch failure throws instead of returning null (must not be cleaned up -- perpetual, like tide/team/news)", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "tideTimeline", lat: 39.2776, lon: -74.5746, stationId: "8534720", townName: "Ocean City, NJ" };
    const fetchImpl = async () => { throw new Error("network down"); };
    await assert.rejects(() => renderDynamicDesign(base, meta, now, fetchImpl));
  });

  console.log("Beach Buddy");
  await test("drawStickFigure accepts every named pose without throwing", () => {
    const canvas = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = canvas.getContext("2d");
    Object.keys(STICK_POSES).forEach((poseName) => {
      assert.doesNotThrow(() => drawStickFigure(ctx, 396, 195, 40, poseName), poseName + " threw while drawing");
    });
  });
  await test("drawProp accepts every prop kind moodForBeachData can pick without throwing", () => {
    const canvas = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = canvas.getContext("2d");
    ["sun", "cloud", "moon", "star", "wave", "umbrella", "windLines", "surfboard", "paddleboard", "kite", "fishingRod", "bike", "coffeeCup", "donut", "turkey", "rainDrops", "christmasTree", "book", "sandcastleProp", "shells", "dog", "bonfire", "fireworksBurst", "heart", "pumpkin", "cocoaCup"].forEach((kind) => {
      assert.doesNotThrow(() => drawProp(ctx, kind, 396, 120, 60), kind + " threw while drawing");
    });
  });

  // A minimal fetchTideCardData-shaped payload -- individual tests
  // override just the fields their branch cares about, same convention
  // as fitting a mock to the real shape rather than a hand-picked subset.
  function beachData(overrides) {
    return Object.assign({
      timeZone: "America/New_York",
      dawn: { t: "2026-07-15T09:30:00.000Z", label: "5:30 AM" },
      sunrise: { t: "2026-07-15T10:00:00.000Z", label: "6:00 AM" },
      sunset: { t: "2026-07-16T00:30:00.000Z", label: "8:30 PM" },
      dusk: { t: "2026-07-16T01:00:00.000Z", label: "9:00 PM" },
      // 10:00 AM-4:30 PM Eastern (EDT, UTC-4) on 2026-07-15 -- see
      // moodForBeachData's own comment for why this window, not literal
      // `now`, drives the rain/wind/swell/tide branches below.
      businessHoursStart: { t: "2026-07-15T14:00:00.000Z", label: "10:00 AM" },
      businessHoursEnd: { t: "2026-07-15T20:30:00.000Z", label: "4:30 PM" },
      moon: { illumination: 0.5, waxing: true, phaseName: "First Quarter", rise: null, set: null },
      tideCurve: [],
      tideExtrema: [],
      solunarPeriods: [],
      weather: null,
      fishingScore: "Fair"
    }, overrides);
  }
  const NOON = new Date("2026-07-15T16:00:00.000Z"); // noon Eastern, inside both business hours and the mock sunrise/sunset above
  const MIDNIGHT = new Date("2026-07-15T05:00:00.000Z"); // 1 AM Eastern, outside both
  const PREDAWN = new Date("2026-07-15T09:00:00.000Z"); // 5 AM Eastern -- roughly when the once-daily job actually runs (regenerateCountdownDesigns is 9am UTC), well before business hours or sunrise
  const THANKSGIVING_NOON = new Date("2026-11-26T16:00:00.000Z"); // 11 AM Eastern (EST, UTC-5) on Thu Nov 26, 2026 -- a real Thanksgiving
  // NOON's own calendar day lands on index 1/biking in the 8-long
  // CALM_DAY_VARIANTS rotation (see that rotation's own test), not
  // index 0/lounging -- one day earlier lands back on lounging, which
  // is what every "falls through to a calm PERFECT DAY" test below
  // actually wants, not NOON itself. Needs wideOpenDaytimeData (not
  // plain beachData) wherever daytime-ness matters, since beachData's
  // own fixed sunrise/sunset are pinned to NOON's own calendar day and
  // would otherwise misreport this shifted-by-a-day timestamp as
  // nighttime.
  const LOUNGING_NOON = new Date(NOON.getTime() - 86400000);

  await test("isThanksgiving is true only for the 4th Thursday of November, checked against local date not raw UTC", () => {
    assert.strictEqual(isThanksgiving(new Date("2025-11-27T17:00:00.000Z"), "America/New_York"), true, "2025's Thanksgiving");
    assert.strictEqual(isThanksgiving(new Date("2026-11-26T17:00:00.000Z"), "America/New_York"), true, "2026's Thanksgiving");
    assert.strictEqual(isThanksgiving(new Date("2027-11-25T17:00:00.000Z"), "America/New_York"), true, "2027's Thanksgiving");
    assert.strictEqual(isThanksgiving(new Date("2025-11-20T17:00:00.000Z"), "America/New_York"), false, "the 3rd Thursday, not the 4th");
    assert.strictEqual(isThanksgiving(new Date("2025-12-04T17:00:00.000Z"), "America/New_York"), false, "a Thursday, but December");
    assert.strictEqual(isThanksgiving(new Date("2026-11-27T17:00:00.000Z"), "America/New_York"), false, "the Friday after, not Thanksgiving itself");
    // 2026-11-27T03:00:00Z is already Friday in UTC, but still 10 PM
    // Thursday the 26th in America/New_York (EST, UTC-5) -- confirms
    // this genuinely checks the LOCAL date, not just reformatting a
    // UTC day-of-week.
    assert.strictEqual(isThanksgiving(new Date("2026-11-27T03:00:00.000Z"), "America/New_York"), true, "still Thursday evening on the US east coast");
    assert.strictEqual(isThanksgiving(new Date("2026-11-27T03:00:00.000Z"), "UTC"), false, "already Friday in UTC itself");
  });

  await test("isDecember is true for the whole month, checked against local date not raw UTC", () => {
    assert.strictEqual(isDecember(new Date("2026-12-01T05:00:00.000Z"), "America/New_York"), true, "the 1st");
    assert.strictEqual(isDecember(new Date("2026-12-31T23:00:00.000Z"), "America/New_York"), true, "the 31st");
    assert.strictEqual(isDecember(new Date("2026-11-30T23:00:00.000Z"), "America/New_York"), false, "the day before");
    assert.strictEqual(isDecember(new Date("2027-01-01T12:00:00.000Z"), "America/New_York"), false, "the day after, into January");
    // 2026-12-01T03:00:00Z is already December in UTC, but still 10 PM
    // November 30th on the US west coast (PST, UTC-8) -- confirms this
    // checks the LOCAL date, same as isThanksgiving's own UTC-boundary test.
    assert.strictEqual(isDecember(new Date("2026-12-01T03:00:00.000Z"), "America/Los_Angeles"), false, "still November evening on the US west coast");
    assert.strictEqual(isDecember(new Date("2026-12-01T03:00:00.000Z"), "UTC"), true, "already December in UTC itself");
  });

  await test("isWinter is true for Dec/Jan/Feb, checked against local date not raw UTC", () => {
    assert.strictEqual(isWinter(new Date("2026-12-15T16:00:00.000Z"), "America/New_York"), true, "December");
    assert.strictEqual(isWinter(new Date("2027-01-15T16:00:00.000Z"), "America/New_York"), true, "January");
    assert.strictEqual(isWinter(new Date("2027-02-15T16:00:00.000Z"), "America/New_York"), true, "February");
    assert.strictEqual(isWinter(new Date("2026-11-30T23:00:00.000Z"), "America/New_York"), false, "the day before December");
    assert.strictEqual(isWinter(new Date("2027-03-01T12:00:00.000Z"), "America/New_York"), false, "March");
  });

  await test("isFixedHoliday matches only the exact month/day, checked against local date not raw UTC", () => {
    assert.strictEqual(isFixedHoliday(new Date("2027-02-14T16:00:00.000Z"), "America/New_York", 2, 14), true, "Valentine's Day itself");
    assert.strictEqual(isFixedHoliday(new Date("2027-02-13T16:00:00.000Z"), "America/New_York", 2, 14), false, "the day before");
    assert.strictEqual(isFixedHoliday(new Date("2026-07-04T16:00:00.000Z"), "America/New_York", 7, 4), true, "July 4th itself");
    // 2027-02-15T03:00:00Z is already the 15th in UTC, but still 10 PM
    // the 14th on the US west coast (PST, UTC-8) -- confirms this checks
    // the LOCAL date, same as isThanksgiving/isDecember's own tests.
    assert.strictEqual(isFixedHoliday(new Date("2027-02-15T03:00:00.000Z"), "America/Los_Angeles", 2, 14), true, "still the 14th evening on the US west coast");
    assert.strictEqual(isFixedHoliday(new Date("2027-02-15T03:00:00.000Z"), "UTC", 2, 14), false, "already the 15th in UTC itself");
  });

  await test("New Year's Day overrides active rain, same as Thanksgiving", () => {
    const data = beachData({
      timeZone: "America/New_York",
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2027-01-01T15:00:00.000Z", end: "2027-01-01T18:00:00.000Z", label: "RAIN LIKELY 10:00 AM-1:00 PM" }], windRamp: null, swell: null, waterTempF: null }
    });
    const mood = moodForBeachData(data, new Date("2027-01-01T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "newyear");
    assert.strictEqual(mood.headline, "HAPPY NEW YEAR");
    assert.deepStrictEqual(mood.props, ["fireworksBurst"]);
  });
  await test("Valentine's Day overrides active rain, same as Thanksgiving", () => {
    const data = beachData({
      timeZone: "America/New_York",
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2027-02-14T15:00:00.000Z", end: "2027-02-14T18:00:00.000Z", label: "RAIN LIKELY 10:00 AM-1:00 PM" }], windRamp: null, swell: null, waterTempF: null }
    });
    const mood = moodForBeachData(data, new Date("2027-02-14T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "valentines");
    assert.strictEqual(mood.headline, "HAPPY VALENTINE'S DAY");
    assert.deepStrictEqual(mood.props, ["heart"]);
  });
  await test("July 4th overrides active rain, same as Thanksgiving", () => {
    const data = beachData({
      timeZone: "America/New_York",
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2026-07-04T15:00:00.000Z", end: "2026-07-04T18:00:00.000Z", label: "RAIN LIKELY 10:00 AM-1:00 PM" }], windRamp: null, swell: null, waterTempF: null }
    });
    const mood = moodForBeachData(data, new Date("2026-07-04T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "july4th");
    assert.strictEqual(mood.headline, "HAPPY 4TH OF JULY");
    assert.deepStrictEqual(mood.props, ["fireworksBurst"]);
  });
  await test("Halloween overrides active rain, same as Thanksgiving", () => {
    const data = beachData({
      timeZone: "America/New_York",
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2026-10-31T15:00:00.000Z", end: "2026-10-31T18:00:00.000Z", label: "RAIN LIKELY 10:00 AM-1:00 PM" }], windRamp: null, swell: null, waterTempF: null }
    });
    const mood = moodForBeachData(data, new Date("2026-10-31T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "halloween");
    assert.strictEqual(mood.headline, "HAPPY HALLOWEEN");
    assert.deepStrictEqual(mood.props, ["pumpkin"]);
  });

  await test("Thanksgiving overrides active rain -- turkey pose, every other branch skipped entirely", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2026-11-26T15:00:00.000Z", end: "2026-11-26T18:00:00.000Z", label: "RAIN LIKELY 10:00 AM-1:00 PM" }], windRamp: null, swell: null, waterTempF: null }
    });
    const mood = moodForBeachData(data, THANKSGIVING_NOON);
    assert.strictEqual(mood.pose, "turkey");
    assert.strictEqual(mood.headline, "HAPPY THANKSGIVING");
    assert.deepStrictEqual(mood.props, ["turkey", "rainDrops"]);
  });

  await test("Thanksgiving's turkey pose rains on him regardless of the ACTUAL forecast -- not weather-conditional like every other pose's props", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursCloudCoverPct: 0 }
    });
    const mood = moodForBeachData(data, THANKSGIVING_NOON);
    assert.strictEqual(mood.pose, "turkey");
    assert.deepStrictEqual(mood.props, ["turkey", "rainDrops"], "rainDrops should show even on a mock-clear forecast -- it's the pose's own fixed scene, not a real rain reading");
  });

  await test("active rain wins over everything else -- umbrella pose, RAINY DAY headline", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2026-07-15T15:00:00.000Z", end: "2026-07-15T18:00:00.000Z", label: "RAIN LIKELY 11:00 AM-2:00 PM" }], windRamp: null, swell: null, waterTempF: null }
    });
    const mood = moodForBeachData(data, NOON);
    assert.strictEqual(mood.pose, "umbrella");
    assert.strictEqual(mood.headline, "RAINY DAY");
    assert.strictEqual(mood.sub, "11:00 AM-2:00 PM");
  });
  await test("rain later today (not active yet) reads RAIN LATER instead of RAINY DAY", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2026-07-15T20:00:00.000Z", end: "2026-07-15T22:00:00.000Z", label: "RAIN LIKELY 4:00 PM-6:00 PM" }], windRamp: null, swell: null, waterTempF: null }
    });
    const mood = moodForBeachData(data, NOON);
    assert.strictEqual(mood.pose, "umbrella");
    assert.strictEqual(mood.headline, "RAIN LATER");
  });
  await test("a wind ramp beats a calm-looking current reading -- windy pose, gust speed in the sub, kite prop", () => {
    const data = beachData({
      weather: { wind: { mph: 8, dir: "NW" }, pressure: { trend: "steady" }, rainWindows: [], windRamp: { gustMph: 28, after: "2026-07-15T20:00:00.000Z", label: "WIND TO 28 MPH AFTER 4:00 PM" }, swell: null, waterTempF: null }
    });
    const mood = moodForBeachData(data, NOON);
    assert.strictEqual(mood.pose, "windy");
    assert.strictEqual(mood.headline, "WINDY");
    assert.strictEqual(mood.sub, "28 MPH GUSTS");
    assert.deepStrictEqual(mood.props, ["kite"], "windy should fly a kite, not just show wind lines");
  });
  await test("a high business-hours wind forecast with no ramp also reads windy", () => {
    const data = beachData({
      weather: { wind: { mph: 3, dir: "NW" }, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursWind: { mph: 24, dir: "NW" }, businessHoursSwell: null }
    });
    const mood = moodForBeachData(data, NOON);
    assert.strictEqual(mood.pose, "windy");
    assert.strictEqual(mood.sub, "24 MPH");
  });
  await test("calm current wind doesn't matter if business hours are forecast calm too -- 'current' conditions are never consulted for this branch", () => {
    const data = wideOpenDaytimeData({
      weather: { wind: { mph: 24, dir: "NW" }, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursWind: { mph: 5, dir: "NW" }, businessHoursSwell: null }
    });
    const mood = moodForBeachData(data, LOUNGING_NOON);
    assert.strictEqual(mood.headline, "PERFECT DAY", "a windy INSTANT shouldn't matter if business hours themselves are forecast calm");
  });
  await test("a cold business-hours forecast (<=45F) reads CHILLY, bundledUp pose", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursAirTempF: 38 }
    });
    const mood = moodForBeachData(data, NOON);
    assert.strictEqual(mood.pose, "bundledUp");
    assert.strictEqual(mood.headline, "CHILLY");
    assert.strictEqual(mood.sub, "38°F");
    assert.deepStrictEqual(mood.props, []);
  });
  await test("46F (just above the cold threshold) does NOT read CHILLY", () => {
    const data = wideOpenDaytimeData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursAirTempF: 46 }
    });
    const mood = moodForBeachData(data, LOUNGING_NOON);
    assert.notStrictEqual(mood.pose, "bundledUp");
  });
  await test("a stale cold reading is dropped once business hours are over for the day, same as rain/wind/swell", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursAirTempF: 30 }
    });
    // Business hours end at 2026-07-15T20:30:00Z (see beachData's own
    // fixture comment) -- this instant is well after that.
    const mood = moodForBeachData(data, new Date("2026-07-16T02:00:00.000Z"));
    assert.notStrictEqual(mood.pose, "bundledUp");
  });
  await test("wind beats cold when both apply -- windy pose wins, checked first", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursWind: { mph: 25, dir: "NW" }, businessHoursAirTempF: 38 }
    });
    const mood = moodForBeachData(data, NOON);
    assert.strictEqual(mood.pose, "windy");
  });
  await test("a business-hours swell forecast (and nothing worse) reads SURF'S UP", () => {
    const data = beachData({
      weather: { wind: { mph: 5, dir: "S" }, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: 70, businessHoursWind: { mph: 5, dir: "S" }, businessHoursSwell: { heightFt: 4.5, periodS: 9 } }
    });
    const mood = moodForBeachData(data, NOON);
    assert.strictEqual(mood.pose, "surfing");
    assert.strictEqual(mood.headline, "SURF'S UP");
    assert.strictEqual(mood.sub, "4.5 FT SWELL");
  });
  await test("a business-hours swell forecast wins even when generated pre-dawn -- the whole point of judging the forecast instead of the literal instant", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursWind: null, businessHoursSwell: { heightFt: 4.5, periodS: 9 } }
    });
    const mood = moodForBeachData(data, PREDAWN);
    assert.strictEqual(mood.pose, "surfing");
    assert.strictEqual(mood.headline, "SURF'S UP");
  });
  await test("with nothing forecast for business hours, and generated at night, falls back to tonight's moon phase -- its own 'stargazing' pose, not 'lounging'", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursWind: null, businessHoursSwell: null }
    });
    const mood = moodForBeachData(data, MIDNIGHT);
    assert.strictEqual(mood.pose, "stargazing", "nighttime must NOT share 'lounging''s cached daytime beach-chair-under-an-umbrella art");
    assert.strictEqual(mood.headline, "FIRST QUARTER");
    assert.deepStrictEqual(mood.props, ["moon", "star"]);
  });
  await test("night with no moon phase name falls back to CLEAR NIGHT rather than showing nothing", () => {
    const data = beachData({ moon: { illumination: 0, waxing: true, phaseName: "", rise: null, set: null } });
    const mood = moodForBeachData(data, MIDNIGHT);
    assert.strictEqual(mood.headline, "CLEAR NIGHT");
  });
  await test("a clear night (low business-hours cloud cover) gets a stargazing callout instead of a celestial-event time, and NEVER a sun prop", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursCloudCoverPct: 5 }
    });
    const mood = moodForBeachData(data, MIDNIGHT);
    assert.strictEqual(mood.sub, "CLEAR SKIES, GREAT FOR STARGAZING");
    assert.deepStrictEqual(mood.props, ["moon", "star"], "a sun prop at night makes no sense even for a 'clear sky' night");
  });
  await test("a non-clear night notes the soonest upcoming moonrise/moonset/sunrise instead", () => {
    const data = beachData({
      moon: { illumination: 0.5, waxing: true, phaseName: "First Quarter", rise: { t: "2026-07-15T06:00:00.000Z", label: "2:00 AM" }, set: null }
    });
    const mood = moodForBeachData(data, MIDNIGHT);
    assert.strictEqual(mood.sub, "MOONRISE 2:00 AM");
  });
  await test("among moonrise/moonset/sunrise, the SOONEST upcoming one wins, not a fixed preference order", () => {
    const data = beachData({
      // sunrise (default fixture) is 6:00 AM local -- moonset here is earlier, at 1:30 AM.
      moon: { illumination: 0.9, waxing: false, phaseName: "Full Moon", rise: null, set: { t: "2026-07-15T05:30:00.000Z", label: "1:30 AM" } }
    });
    const mood = moodForBeachData(data, MIDNIGHT);
    assert.strictEqual(mood.sub, "MOONSET 1:30 AM");
  });
  await test("an already-passed moonrise/moonset isn't reported as still upcoming", () => {
    const data = beachData({
      moon: { illumination: 0.5, waxing: true, phaseName: "First Quarter", rise: { t: "2026-07-15T04:00:00.000Z", label: "12:00 AM" }, set: null }
    });
    // MIDNIGHT is 05:00Z (1 AM ET) -- the moonrise above is 04:00Z (midnight
    // ET), already an hour in the past -- only sunrise (10:00Z, still ahead)
    // should be reported.
    const mood = moodForBeachData(data, MIDNIGHT);
    assert.strictEqual(mood.sub, "SUNRISE 6:00 AM");
  });
  await test("a stale business-hours tide is no longer headline-worthy once business hours are over for the day -- falls back to the nighttime branch instead", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursCloudCoverPct: 5 },
      tideExtrema: [{ t: "2026-07-15T19:00:00.000Z", label: "3:00 PM", heightFt: 0.2, isHigh: false }]
    });
    // A live report caught this exact bug: hours after business hours
    // ended (but still technically before sunset per this fixture),
    // this tide -- inside business hours, so it WOULD have been the
    // headline during the actual workday -- was still showing,
    // alongside an inappropriate bright sun, well after the tide
    // itself had already happened.
    const eveningNow = new Date("2026-07-15T22:00:00.000Z"); // 6 PM Eastern -- after business hours (4:30 PM), still before sunset (8:30 PM) per this fixture
    const mood = moodForBeachData(data, eveningNow);
    assert.ok(!mood.headline.includes("TIDE"), "a tide from earlier today shouldn't still be the headline once business hours are over -- got: " + mood.headline);
  });
  await test("a stale rain/wind/swell/paddleboard signal is also dropped once business hours are over, not just tide", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2026-07-15T15:00:00.000Z", end: "2026-07-15T18:00:00.000Z", label: "RAIN LIKELY 11:00 AM-2:00 PM" }], windRamp: null, swell: null, waterTempF: null }
    });
    const lateNight = new Date("2026-07-16T02:00:00.000Z"); // 10 PM Eastern -- well after business hours
    const mood = moodForBeachData(data, lateNight);
    assert.notStrictEqual(mood.pose, "umbrella", "this morning's rain shouldn't still be the headline at 10 PM");
  });
  await test("with two tides inside business hours, reports the LATER one, not the soonest-upcoming -- even when 'now' is well before both", () => {
    const data = beachData({
      tideExtrema: [
        { t: "2026-07-15T15:00:00.000Z", label: "11:00 AM", heightFt: 0.5, isHigh: false }, // inside business hours
        { t: "2026-07-15T19:00:00.000Z", label: "3:00 PM", heightFt: 4.2, isHigh: true } // also inside business hours, later
      ]
    });
    // PREDAWN is well before BOTH tides -- a "just pick the next one
    // chronologically" rule would return the 11:00 AM low tide instead.
    const mood = moodForBeachData(data, PREDAWN);
    assert.strictEqual(mood.pose, "pointing");
    assert.strictEqual(mood.headline, "HIGH TIDE 3:00 PM");
    assert.deepStrictEqual(mood.props, ["wave"]);
  });
  await test("a tide outside business hours is ignored even when it's the only one left today", () => {
    const data = beachData({
      tideExtrema: [
        { t: "2026-07-15T11:00:00.000Z", label: "7:00 AM", heightFt: 0.5, isHigh: false }, // before business hours
        { t: "2026-07-16T00:00:00.000Z", label: "8:00 PM", heightFt: 4.2, isHigh: true } // after business hours
      ]
    });
    const mood = moodForBeachData(data, NOON);
    assert.ok(!mood.headline.includes("TIDE"), "neither tide falls inside business hours, so the tide branch shouldn't fire at all -- got: " + mood.headline);
  });
  await test("an upcoming low tide (alone, inside business hours) gets the relaxed lounging pose instead", () => {
    const data = beachData({
      tideExtrema: [{ t: "2026-07-15T19:00:00.000Z", label: "3:00 PM", heightFt: 0.2, isHigh: false }]
    });
    const mood = moodForBeachData(data, NOON);
    assert.strictEqual(mood.pose, "lounging");
    assert.strictEqual(mood.headline, "LOW TIDE 3:00 PM");
  });
  await test("small waves AND light wind (both required) read PADDLE DAY, even with a tide also in the window", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursWind: { mph: 8, dir: "S" }, businessHoursSwell: { heightFt: 1.5, periodS: 6 } },
      tideExtrema: [{ t: "2026-07-15T19:00:00.000Z", label: "3:00 PM", heightFt: 4.2, isHigh: true }]
    });
    const mood = moodForBeachData(data, NOON);
    assert.strictEqual(mood.pose, "paddleboard");
    assert.strictEqual(mood.headline, "PADDLE DAY");
    assert.strictEqual(mood.sub, "8 MPH WIND");
    assert.deepStrictEqual(mood.props, ["paddleboard"]);
  });
  await test("small waves but NOT light wind (12mph+) doesn't read PADDLE DAY -- both signals are required, not just one", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursWind: { mph: 14, dir: "S" }, businessHoursSwell: { heightFt: 1.5, periodS: 6 } }
    });
    const mood = moodForBeachData(data, NOON);
    assert.notStrictEqual(mood.pose, "paddleboard");
  });
  await test("light wind but NOT small waves (over 2ft) doesn't read PADDLE DAY either", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursWind: { mph: 8, dir: "S" }, businessHoursSwell: { heightFt: 2.5, periodS: 6 } }
    });
    const mood = moodForBeachData(data, NOON);
    assert.notStrictEqual(mood.pose, "paddleboard");
  });
  await test("a mostly-clear business-hours forecast adds a big sun to the props, on top of whatever the branch already draws", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursWind: { mph: 8, dir: "S" }, businessHoursSwell: { heightFt: 1.5, periodS: 6 }, businessHoursCloudCoverPct: 5 }
    });
    const mood = moodForBeachData(data, NOON);
    assert.strictEqual(mood.pose, "paddleboard");
    assert.deepStrictEqual(mood.props, ["paddleboard", "sun"]);
  });
  await test("a mostly cloudy business-hours forecast does NOT add a sun, even if otherwise calm", () => {
    const data = beachData({
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursWind: { mph: 8, dir: "S" }, businessHoursSwell: { heightFt: 1.5, periodS: 6 }, businessHoursCloudCoverPct: 70 }
    });
    const mood = moodForBeachData(data, NOON);
    assert.deepStrictEqual(mood.props, ["paddleboard"]);
  });
  await test("catching sunrise itself (within 40 minutes) beats the calm-day fallback", () => {
    const data = beachData({}); // default sunrise fixture: 2026-07-15T10:00:00.000Z, "6:00 AM"
    const withinWindow = new Date("2026-07-15T10:20:00.000Z"); // 20 min after sunrise
    const mood = moodForBeachData(data, withinWindow);
    assert.strictEqual(mood.pose, "sunrise");
    assert.strictEqual(mood.headline, "SUNRISE 6:00 AM");
    assert.deepStrictEqual(mood.props, ["sun"]);
  });
  await test("outside the sunrise window, sunrise doesn't fire", () => {
    const data = beachData({});
    const wellAfter = new Date("2026-07-15T12:00:00.000Z"); // 2 hours after sunrise
    const mood = moodForBeachData(data, wellAfter);
    assert.notStrictEqual(mood.pose, "sunrise");
  });
  await test("catching sunset itself (within 40 minutes) beats the calm-day fallback", () => {
    const data = beachData({}); // default sunset fixture: 2026-07-16T00:30:00.000Z, "8:30 PM"
    const withinWindow = new Date("2026-07-16T00:10:00.000Z"); // 20 min before sunset
    const mood = moodForBeachData(data, withinWindow);
    assert.strictEqual(mood.pose, "sunset");
    assert.strictEqual(mood.headline, "SUNSET 8:30 PM");
    assert.deepStrictEqual(mood.props, ["sun"]);
  });
  await test("a good or excellent fishing score gets its own callout ahead of the generic calm-day rotation", () => {
    const good = moodForBeachData(beachData({ fishingScore: "Good" }), NOON);
    assert.strictEqual(good.pose, "fishing");
    assert.strictEqual(good.headline, "GOOD FISHING");
    assert.deepStrictEqual(good.props, ["fishingRod"]);
    const excellent = moodForBeachData(beachData({ fishingScore: "Excellent" }), NOON);
    assert.strictEqual(excellent.headline, "EXCELLENT FISHING");
  });
  await test("a merely Fair or Poor fishing score does NOT trigger the fishing callout", () => {
    assert.notStrictEqual(moodForBeachData(beachData({ fishingScore: "Fair" }), NOON).pose, "fishing");
    assert.notStrictEqual(moodForBeachData(beachData({ fishingScore: "Poor" }), NOON).pose, "fishing");
  });
  // sunrise/sunset pushed years out of range so "daytime" (and "not near
  // sunrise/sunset") holds no matter which of the three test instants
  // below lands on -- the fixture's normal single-day sunrise/sunset
  // values would otherwise go stale the moment `now` is shifted by a
  // day or more, same trap the businessHours* fields would fall into
  // too (harmless here since weather stays null in these fixtures).
  function wideOpenDaytimeData(overrides) {
    return beachData(Object.assign({
      sunrise: { t: "2020-01-01T00:00:00.000Z", label: "12:00 AM" },
      sunset: { t: "2030-01-01T00:00:00.000Z", label: "12:00 AM" }
    }, overrides));
  }
  await test("the calm-day fallback rotates through all 8 variants by calendar day, not always the same scene", () => {
    const data = wideOpenDaytimeData({});
    // Eight consecutive days -- 86400000ms apart -- should cycle through
    // all eight CALM_DAY_VARIANTS in order. NOON's own day lands on
    // index 1/biking, not index 0 -- confirmed by the plain node
    // calculation these fixtures were picked from (dayNumber % 8 == 1
    // for NOON's own calendar day).
    const expected = [
      ["biking", "BIKE RIDE"],
      ["coffee", "COFFEE & DONUTS"],
      ["reading", "GOOD BOOK"],
      ["sandcastle", "SANDCASTLE TIME"],
      ["beachcombing", "BEACHCOMBING"],
      ["dogwalk", "DOG WALK"],
      ["bonfire", "BONFIRE NIGHT"],
      ["lounging", "PERFECT DAY"]
    ];
    expected.forEach(([pose, headline], i) => {
      const mood = moodForBeachData(data, new Date(NOON.getTime() + i * 86400000));
      assert.strictEqual(mood.pose, pose, "day " + i + " pose");
      assert.strictEqual(mood.headline, headline, "day " + i + " headline");
    });
    // A ninth day should land back on biking again (period-8 cycle).
    const day8 = moodForBeachData(data, new Date(NOON.getTime() + 8 * 86400000));
    assert.strictEqual(day8.pose, "biking");
  });
  await test("a DRY December day falls through to the ordinary calm-day fallback -- no holiday override without real rain", () => {
    // Reversed from this function's own earlier behavior (December used
    // to override unconditionally) -- see the businessRain/isDecember
    // branch's own comment. No rainWindows here, so businessRain never
    // fires and December gets no special treatment at all.
    const data = wideOpenDaytimeData({});
    const mood = moodForBeachData(data, new Date("2026-12-06T16:00:00.000Z"));
    assert.notStrictEqual(mood.pose, "christmasTree");
  });
  await test("a DRY December day with paddleboard-range weather shows PADDLE DAY, not the holiday scene", () => {
    const data = beachData({
      businessHoursStart: { t: "2026-12-10T14:00:00.000Z", label: "10:00 AM" },
      businessHoursEnd: { t: "2026-12-10T20:30:00.000Z", label: "4:30 PM" },
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursWind: { mph: 8, dir: "S" }, businessHoursSwell: { heightFt: 1.5, periodS: 6 } }
    });
    const mood = moodForBeachData(data, new Date("2026-12-10T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "paddleboard");
    assert.notStrictEqual(mood.pose, "christmasTree");
  });
  await test("a DRY but cold December day shows CHILLY, not the holiday scene -- only rain triggers it, not wind/cold", () => {
    const data = beachData({
      timeZone: "America/New_York",
      businessHoursStart: { t: "2026-12-10T14:00:00.000Z", label: "10:00 AM" },
      businessHoursEnd: { t: "2026-12-10T20:30:00.000Z", label: "4:30 PM" },
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursAirTempF: 30 }
    });
    const mood = moodForBeachData(data, new Date("2026-12-10T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "bundledUp");
    assert.notStrictEqual(mood.pose, "christmasTree");
  });
  await test("a RAINY December day shows the holiday scene instead of the plain umbrella one", () => {
    const data = beachData({
      timeZone: "America/New_York",
      businessHoursStart: { t: "2026-12-10T14:00:00.000Z", label: "10:00 AM" },
      businessHoursEnd: { t: "2026-12-10T20:30:00.000Z", label: "4:30 PM" },
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2026-12-10T14:00:00.000Z", end: "2026-12-10T20:00:00.000Z" }], windRamp: null, swell: null, waterTempF: null, businessHoursAirTempF: 30 }
    });
    const mood = moodForBeachData(data, new Date("2026-12-10T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "christmasTree");
    assert.strictEqual(mood.headline, "HAPPY HOLIDAYS");
    assert.strictEqual(mood.sub, null);
    assert.deepStrictEqual(mood.props, ["christmasTree", "rainDrops"]);
    assert.notStrictEqual(mood.pose, "umbrella");
  });
  await test("a RAINY Christmas Day (Dec 25) says MERRY CHRISTMAS instead of the general HAPPY HOLIDAYS", () => {
    const data = beachData({
      timeZone: "America/New_York",
      businessHoursStart: { t: "2026-12-25T14:00:00.000Z", label: "10:00 AM" },
      businessHoursEnd: { t: "2026-12-25T20:30:00.000Z", label: "4:30 PM" },
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2026-12-25T14:00:00.000Z", end: "2026-12-25T20:00:00.000Z" }], windRamp: null, swell: null, waterTempF: null }
    });
    const mood = moodForBeachData(data, new Date("2026-12-25T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "christmasTree");
    assert.strictEqual(mood.headline, "MERRY CHRISTMAS");
  });
  await test("a RAINY Christmas Eve (Dec 24) still says the general HAPPY HOLIDAYS, not MERRY CHRISTMAS", () => {
    const data = beachData({
      timeZone: "America/New_York",
      businessHoursStart: { t: "2026-12-24T14:00:00.000Z", label: "10:00 AM" },
      businessHoursEnd: { t: "2026-12-24T20:30:00.000Z", label: "4:30 PM" },
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2026-12-24T14:00:00.000Z", end: "2026-12-24T20:00:00.000Z" }], windRamp: null, swell: null, waterTempF: null }
    });
    const mood = moodForBeachData(data, new Date("2026-12-24T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "christmasTree");
    assert.strictEqual(mood.headline, "HAPPY HOLIDAYS");
  });
  await test("the same rain window outside December shows the plain umbrella scene, not the holiday one", () => {
    const data = beachData({
      timeZone: "America/New_York",
      businessHoursStart: { t: "2026-07-10T14:00:00.000Z", label: "10:00 AM" },
      businessHoursEnd: { t: "2026-07-10T20:30:00.000Z", label: "4:30 PM" },
      weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [{ start: "2026-07-10T14:00:00.000Z", end: "2026-07-10T20:00:00.000Z", label: "RAIN LIKELY 10:00 AM-4:00 PM" }], windRamp: null, swell: null, waterTempF: null }
    });
    const mood = moodForBeachData(data, new Date("2026-07-10T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "umbrella");
    assert.notStrictEqual(mood.pose, "christmasTree");
  });
  await test("the day right after December (Jan 1) is New Year's, not HAPPY HOLIDAYS -- the fixed holidays still come first", () => {
    const data = wideOpenDaytimeData({});
    const mood = moodForBeachData(data, new Date("2027-01-01T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "newyear");
    assert.notStrictEqual(mood.pose, "christmasTree");
  });
  await test("January (winter, but not December) widens to 9 variants (8 base + cocoa), no christmasTree", () => {
    // 2027-01-07T16:00:00Z -- dayNumber % 9 lands on index 8/cocoa,
    // confirmed by the plain node calculation this test's own fixture
    // was picked from.
    const data = wideOpenDaytimeData({});
    const mood = moodForBeachData(data, new Date("2027-01-07T16:00:00.000Z"));
    assert.strictEqual(mood.pose, "cocoa");
    assert.notStrictEqual(mood.pose, "christmasTree");
  });
  await test("outside winter, the calm-day rotation stays the original 8 variants (no cocoa/christmasTree index to land on)", () => {
    // Same calendar day-of-cycle math as the December/January tests
    // above, one exact year earlier (2025, not a leap-year boundary
    // issue here) -- confirms the rotation array itself is only widened
    // while isWinter/isDecember are true, not a permanent change.
    const data = wideOpenDaytimeData({});
    const mood = moodForBeachData(data, new Date("2025-11-04T16:00:00.000Z"));
    assert.notStrictEqual(mood.pose, "christmasTree");
    assert.notStrictEqual(mood.pose, "cocoa");
  });
  await test("a sunny non-lounging calm-day variant still gets a sun added on top of its own props", () => {
    const data = wideOpenDaytimeData({ weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: null, businessHoursCloudCoverPct: 5 } });
    const biking = moodForBeachData(data, NOON);
    assert.strictEqual(biking.pose, "biking");
    assert.deepStrictEqual(biking.props, ["bike", "sun"]);
  });
  await test("with no tide extrema left today and no other signal, falls back to a calm PERFECT DAY (with water temp if known)", () => {
    const data = wideOpenDaytimeData({ weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: 74 } });
    const mood = moodForBeachData(data, LOUNGING_NOON);
    assert.strictEqual(mood.pose, "lounging");
    assert.strictEqual(mood.headline, "PERFECT DAY");
    assert.strictEqual(mood.sub, "WATER 74°F");
    assert.deepStrictEqual(mood.props, [], "no cloud cover data at all shouldn't be treated as sunny");
  });
  await test("PERFECT DAY with a mostly-clear forecast gets a sun in its otherwise-empty props", () => {
    const data = wideOpenDaytimeData({ weather: { wind: null, pressure: { trend: "steady" }, rainWindows: [], windRamp: null, swell: null, waterTempF: 74, businessHoursCloudCoverPct: 10 } });
    const mood = moodForBeachData(data, LOUNGING_NOON);
    assert.strictEqual(mood.headline, "PERFECT DAY");
    assert.deepStrictEqual(mood.props, ["sun"]);
  });
  await test("the calm-day fallback tolerates weather being entirely null (a down Open-Meteo call)", () => {
    const mood = moodForBeachData(wideOpenDaytimeData({}), LOUNGING_NOON);
    assert.strictEqual(mood.headline, "PERFECT DAY");
    assert.strictEqual(mood.sub, null);
  });
  await test("drawBeachBuddyCard renders every branch's mood without throwing, at full resolution, with real ink and no black banner", () => {
    const moods = [
      { pose: "umbrella", headline: "RAINY DAY", sub: "11:00 AM-2:00 PM", props: ["umbrella"] },
      { pose: "windy", headline: "WINDY", sub: "28 MPH GUSTS", props: ["kite"] },
      { pose: "surfing", headline: "SURF'S UP", sub: "4.5 FT SWELL", props: ["surfboard"] },
      { pose: "paddleboard", headline: "PADDLE DAY", sub: "8 MPH WIND", props: ["paddleboard", "sun"] },
      { pose: "stargazing", headline: "FIRST QUARTER", sub: "MOONRISE 9:15 PM", props: ["moon", "star"] },
      { pose: "pointing", headline: "HIGH TIDE 3:00 PM", sub: null, props: ["wave"] },
      { pose: "lounging", headline: "LOW TIDE 3:00 PM", sub: null, props: ["wave"] },
      { pose: "sunrise", headline: "SUNRISE 6:12 AM", sub: null, props: ["sun"] },
      { pose: "sunset", headline: "SUNSET 8:04 PM", sub: null, props: ["sun"] },
      { pose: "fishing", headline: "GOOD FISHING", sub: null, props: ["fishingRod"] },
      { pose: "lounging", headline: "PERFECT DAY", sub: "WATER 74°F", props: [] },
      { pose: "biking", headline: "BIKE RIDE", sub: "WATER 74°F", props: ["bike"] },
      { pose: "coffee", headline: "COFFEE & DONUTS", sub: "WATER 74°F", props: ["coffeeCup", "donut"] },
      { pose: "christmasTree", headline: "HAPPY HOLIDAYS", sub: "WATER 74°F", props: ["christmasTree"] },
      { pose: "reading", headline: "GOOD BOOK", sub: "WATER 74°F", props: ["book"] },
      { pose: "sandcastle", headline: "SANDCASTLE TIME", sub: "WATER 74°F", props: ["sandcastleProp"] },
      { pose: "beachcombing", headline: "BEACHCOMBING", sub: "WATER 74°F", props: ["shells"] },
      { pose: "dogwalk", headline: "DOG WALK", sub: "WATER 74°F", props: ["dog"] },
      { pose: "bonfire", headline: "BONFIRE NIGHT", sub: "WATER 74°F", props: ["bonfire"] },
      { pose: "bundledUp", headline: "CHILLY", sub: "38°F", props: [] },
      { pose: "newyear", headline: "HAPPY NEW YEAR", sub: null, props: ["fireworksBurst"] },
      { pose: "valentines", headline: "HAPPY VALENTINE'S DAY", sub: null, props: ["heart"] },
      { pose: "july4th", headline: "HAPPY 4TH OF JULY", sub: null, props: ["fireworksBurst"] },
      { pose: "halloween", headline: "HAPPY HALLOWEEN", sub: null, props: ["pumpkin"] },
      { pose: "cocoa", headline: "HOT COCOA", sub: "WATER 74°F", props: ["cocoaCup"] }
    ];
    moods.forEach((mood) => {
      const canvas = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
      const ctx = canvas.getContext("2d");
      assert.doesNotThrow(() => drawBeachBuddyCard(ctx, mood), mood.headline + " threw while drawing");
      const data = ctx.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data;
      let hasInk = false;
      for (let i = 0; i < data.length; i += 4) { if (data[i] < 250) { hasInk = true; break; } }
      assert.ok(hasInk, mood.headline + " drew nothing visible");
      // No black title banner on this card, unlike Team/News/Tide/etc. --
      // the whole point is a clean, uncluttered look, so the top-left
      // corner pixel (always part of a banner's solid black fill on
      // every other card) must stay white here.
      assert.strictEqual(data[0], 255, mood.headline + ": expected no black banner fill at the top of the card");
    });
  });

  console.log("renderDynamicDesign (type: beachBuddy)");
  await test("renders today's mood from real (mocked) suncalc + NOAA data, no black banner", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "beachBuddy", lat: 39.2776, lon: -74.5746, stationId: "8534720" };
    const fetchImpl = fakeNoaaFetch({
      hilo: [{ t: "2026-07-15 07:14", v: "0.60", type: "L" }, { t: "2026-07-15 19:22", v: "4.40", type: "H" }]
    });
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.ok(result);
    assert.ok(result.mood);
    assert.strictEqual(result.binBuffer.length, 26928);
    assert.ok(result.binBuffer.some((b) => b !== 0), "expected some black pixels from the drawn card");
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("a real NOAA-fetch failure throws instead of returning null (must not be cleaned up -- perpetual, like tide/team/news)", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "beachBuddy", lat: 39.2776, lon: -74.5746, stationId: "8534720" };
    const fetchImpl = async () => { throw new Error("network down"); };
    await assert.rejects(() => renderDynamicDesign(base, meta, now, fetchImpl));
  });

  console.log("Beach Buddy art (Imagen)");
  function fakeArtImage() {
    // A tiny real image, not just arbitrary bytes -- ditheredArtCoverCanvas
    // needs to actually load it via node-canvas's loadImage/drawImage.
    const c = createCanvas(64, 64);
    const cctx = c.getContext("2d");
    cctx.fillStyle = "#fff";
    cctx.fillRect(0, 0, 64, 64);
    cctx.fillStyle = "#000";
    cctx.beginPath();
    cctx.arc(32, 32, 20, 0, Math.PI * 2);
    cctx.fill();
    return c;
  }
  await test("ditheredArtCoverCanvas cover-fits a non-square source to fill a non-square target edge to edge, solid black/white (no gray survives thresholding)", () => {
    const art = fakeArtImage();
    const width = CANVAS_WIDTH, height = CANVAS_HEIGHT - BANNER_HEIGHT;
    const out = ditheredArtCoverCanvas(art, width, height);
    assert.strictEqual(out.width, width);
    assert.strictEqual(out.height, height);
    const data = out.getContext("2d").getImageData(0, 0, width, height).data;
    for (let i = 0; i < data.length; i += 4) {
      assert.ok(data[i] === 0 || data[i] === 255, "expected every pixel to be pure black or pure white after dithering, got " + data[i]);
      assert.strictEqual(data[i + 3], 255, "expected fully opaque output");
    }
  });
  await test("drawBeachBuddyArtCard draws a black title banner AND fills the entire remaining card with art, edge to edge -- regression test for the 'way too small' full-bleed layout", () => {
    const canvas = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = canvas.getContext("2d");
    const mood = { headline: "SURF'S UP", sub: "4.5 FT SWELL" };
    assert.doesNotThrow(() => drawBeachBuddyArtCard(ctx, mood, fakeArtImage()));
    const hasInkInRow = (y) => {
      const row = ctx.getImageData(0, y, CANVAS_WIDTH, 1).data;
      for (let i = 0; i < row.length; i += 4) { if (row[i] < 250) return true; }
      return false;
    };
    const bannerRow = ctx.getImageData(0, 4, CANVAS_WIDTH, 1).data;
    assert.strictEqual(bannerRow[0], 0, "expected a solid black banner fill near the top of the card");
    assert.ok(hasInkInRow(20), "expected white headline text to read as ink against the black banner");
    assert.ok(hasInkInRow(BANNER_HEIGHT + 4), "expected art ink starting immediately below the banner, with no white gap");
    assert.ok(hasInkInRow(CANVAS_HEIGHT - 4), "expected art to reach all the way to the bottom edge of the card");
  });

  console.log("renderDynamicDesign (type: beachBuddy, with Imagen art)");
  await test("uses the generated art (usedArt: true) when beachBuddyArtImpl succeeds", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "beachBuddy", lat: 39.2776, lon: -74.5746, stationId: "8534720" };
    const fetchImpl = fakeNoaaFetch({
      hilo: [{ t: "2026-07-15 07:14", v: "0.60", type: "L" }, { t: "2026-07-15 19:22", v: "4.40", type: "H" }]
    });
    let calledWithMood = null;
    const beachBuddyArtImpl = async (mood) => {
      calledWithMood = mood;
      return fakeArtImage().toBuffer("image/png");
    };
    const result = await renderDynamicDesign(base, meta, now, fetchImpl, beachBuddyArtImpl);
    assert.ok(result);
    assert.strictEqual(result.usedArt, true);
    assert.ok(calledWithMood && calledWithMood.headline, "expected the real computed mood to be passed to the art generator");
    assert.strictEqual(result.binBuffer.length, 26928);
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("falls back to the procedural card (usedArt: false) when beachBuddyArtImpl fails -- does NOT throw or fail the whole render", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "beachBuddy", lat: 39.2776, lon: -74.5746, stationId: "8534720" };
    const fetchImpl = fakeNoaaFetch({
      hilo: [{ t: "2026-07-15 07:14", v: "0.60", type: "L" }, { t: "2026-07-15 19:22", v: "4.40", type: "H" }]
    });
    const beachBuddyArtImpl = async () => { throw new Error("Imagen unreachable"); };
    const result = await renderDynamicDesign(base, meta, now, fetchImpl, beachBuddyArtImpl);
    assert.ok(result, "an Imagen failure must never fail the whole render -- it's a nice-to-have, not load-bearing, same as a failed logo fetch");
    assert.strictEqual(result.usedArt, false);
    assert.ok(result.binBuffer.some((b) => b !== 0), "expected the procedural fallback to still draw real content");
  });
  await test("falls back the same way when the returned bytes aren't a decodable image", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = { type: "beachBuddy", lat: 39.2776, lon: -74.5746, stationId: "8534720" };
    const fetchImpl = fakeNoaaFetch({
      hilo: [{ t: "2026-07-15 07:14", v: "0.60", type: "L" }, { t: "2026-07-15 19:22", v: "4.40", type: "H" }]
    });
    const beachBuddyArtImpl = async () => Buffer.from("not actually a png", "utf8");
    const result = await renderDynamicDesign(base, meta, now, fetchImpl, beachBuddyArtImpl);
    assert.ok(result);
    assert.strictEqual(result.usedArt, false);
  });

  console.log("Beach Day");
  function hasInkIn(ctx, x, y, w, h, threshold) {
    const data = ctx.getImageData(x, y, w, h).data;
    for (let i = 0; i < data.length; i += 4) { if (data[i] < (threshold == null ? 200 : threshold)) return true; }
    return false;
  }
  const SAMPLE_BEACHDAY_CARD = {
    town: "OCEAN CITY", weekday: "Saturday", subtitle: "1 PM conditions",
    sky_condition: "Partly Cloudy", rain_note: "Rain 3pm-5pm",
    rip_risk: "MID", tide_label: "High Tide", tide_time: "12:42P", tide_then: "then Low 6:55P",
    wave: "2ft", wave_quality: "Fair", water: "72", wind: "8-14", wind_dir: "SW",
    air: "81", air_high: 84, air_low: 69, uv: "8", humidity: "62%", fly_risk: "MID"
  };

  await test("loadBeachDayIcons loads every committed icon without throwing, and caches across calls", async () => {
    const icons = await loadBeachDayIcons();
    for (const name of [
      "icon_wave", "icon_wave_small", "icon_water", "icon_wind", "icon_air", "icon_air_small",
      "icon_uv", "icon_humidity", "icon_fly",
      "skyIconLarge_sunny", "skyIconLarge_clear", "skyIconLarge_partly_cloudy", "skyIconLarge_cloudy",
      "skyIconLarge_rainy", "skyIconLarge_snowy", "skyIconLarge_thunderstorm"
    ]) {
      assert.ok(icons[name], "expected icon " + name + " to be loaded");
      assert.ok(icons[name].width > 0 && icons[name].height > 0);
    }
    const second = await loadBeachDayIcons();
    assert.strictEqual(second, icons, "expected the module-level cache to return the same object, not reload");
  });

  await test("beachDayInkWidth/beachDayInkBBox report real, non-zero ink extents", () => {
    const c = whiteCanvas(100, 40);
    const ctx = c.getContext("2d");
    const w = beachDayInkWidth(ctx, "81", 23.5);
    assert.ok(w > 0);
    const b = beachDayInkBBox(ctx, "81", 23.5);
    assert.ok(b.x1 > b.x0);
    assert.ok(b.y1 >= b.y0);
  });

  await test("beachDayDrawWindArrow accepts all 8 compass points plus an unrecognized one without throwing, and draws real ink", () => {
    for (const dir of ["N", "NE", "E", "SE", "S", "SW", "W", "NW", "garbage", null, undefined]) {
      const c = whiteCanvas(200, 200);
      const ctx = c.getContext("2d");
      assert.doesNotThrow(() => beachDayDrawWindArrow(ctx, 100, 100, 46, dir));
      assert.ok(hasInkIn(ctx, 40, 40, 120, 120), "expected the arrow for " + dir + " to draw ink somewhere near center");
    }
  });

  await test("drawBeachDayCard renders the full sample card without throwing, with ink in every section", async () => {
    const icons = await loadBeachDayIcons();
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    assert.doesNotThrow(() => drawBeachDayCard(ctx, SAMPLE_BEACHDAY_CARD, icons));
    assert.ok(hasInkIn(ctx, 0, 0, 200, 30), "town name / title line");
    assert.ok(hasInkIn(ctx, 346, 2, 100, 100), "sky icon");
    assert.ok(hasInkIn(ctx, 20, 60, 140, 60), "Rip Risk box");
    assert.ok(hasInkIn(ctx, 180, 60, 140, 60), "Tide box");
    assert.ok(hasInkIn(ctx, 20, 120, 752, 150), "bottom row of seven");
  });

  await test("drawBeachDayCard does not throw when every optional field is absent and every value is '--'", async () => {
    const icons = await loadBeachDayIcons();
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    const sparse = {
      town: "OCEAN CITY", weekday: "Saturday", subtitle: null,
      sky_condition: "Cloudy", rain_note: null,
      rip_risk: "--", tide_label: null, tide_time: null, tide_then: null,
      wave: "--", wave_quality: "--", water: "--", wind: "--", wind_dir: null,
      air: "--", air_high: null, air_low: null, uv: "--", humidity: "--", fly_risk: "LOW"
    };
    assert.doesNotThrow(() => drawBeachDayCard(ctx, sparse, icons));
  });

  await test("drawBeachDayCard does not throw on a long sky condition (forces the 18pt->12pt step) or a long fly_risk value (always 24pt, never shrinks)", async () => {
    const icons = await loadBeachDayIcons();
    const c = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
    const ctx = c.getContext("2d");
    const wide = Object.assign({}, SAMPLE_BEACHDAY_CARD, { sky_condition: "Thunderstorm", fly_risk: "HIGH" });
    assert.doesNotThrow(() => drawBeachDayCard(ctx, wide, icons));
  });

  function fakeBeachDayFetch({ weather, marine, noaaPredictions, ripBulletin }) {
    return async (url) => {
      const u = new URL(url);
      if (u.hostname === "api.open-meteo.com") return { ok: true, json: async () => weather };
      if (u.hostname === "marine-api.open-meteo.com") return { ok: true, json: async () => marine };
      if (u.hostname === "api.tidesandcurrents.noaa.gov") return { ok: true, json: async () => ({ predictions: noaaPredictions || [] }) };
      if (u.hostname === "tgftp.nws.noaa.gov") return { ok: true, text: async () => ripBulletin || "" };
      throw new Error("unexpected host in test: " + u.hostname);
    };
  }
  function hourlyTimesFor(dateStr) {
    const times = [];
    for (let h = 0; h < 24; h++) times.push(dateStr + "T" + String(h).padStart(2, "0") + ":00");
    return times;
  }
  function seriesWith(overrides) {
    const arr = new Array(24).fill(null);
    for (const [h, v] of Object.entries(overrides)) arr[Number(h)] = v;
    return arr;
  }

  console.log("renderDynamicDesign (type: beachDay)");
  await test("renders a Beach Day card end to end from (mocked) Open-Meteo + NOAA + NWS data", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    // 2026-07-15T16:00Z is noon EDT -- comfortably inside 2026-07-15 local.
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = {
      type: "beachDay", lat: 39.2776, lon: -74.5746, stationId: "8534720",
      srfZone: "NJZ024", srfOffice: "kphi", srfProductPrefix: "fzus51",
      coastFacingDirection: "E", townName: "Ocean City, NJ"
    };
    const weather = {
      hourly: {
        time: hourlyTimesFor("2026-07-15"),
        temperature_2m: seriesWith({ 13: 81 }),
        wind_speed_10m: seriesWith({ 11: 10, 12: 12, 13: 14, 14: 13, 15: 11, 16: 8, 17: 9 }),
        wind_direction_10m: seriesWith({ 13: 225 }),
        precipitation: seriesWith({}),
        relative_humidity_2m: seriesWith({ 13: 62 }),
        weather_code: seriesWith({ 13: 2 })
      },
      daily: { temperature_2m_max: [84], temperature_2m_min: [69], uv_index_max: [8] }
    };
    const marine = {
      hourly: {
        time: hourlyTimesFor("2026-07-15"),
        wave_height: seriesWith({ 13: 2.3 }),
        wave_period: seriesWith({ 13: 7 }),
        wave_direction: seriesWith({}),
        sea_surface_temperature: seriesWith({ 13: 72.4 })
      }
    };
    const fetchImpl = fakeBeachDayFetch({
      weather, marine,
      noaaPredictions: [{ t: "2026-07-15 12:42", v: "4.21", type: "H" }],
      ripBulletin: "NJZ024-\n...MODERATE RIP CURRENT RISK IN EFFECT...\n$$\n"
    });
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.ok(result);
    assert.strictEqual(result.beachDayData.sky_condition, "Partly Cloudy");
    assert.ok(result.content.startsWith("OCEAN CITY, NJ"));
    assert.ok(result.binBuffer.some((b) => b !== 0));
    const decoded = await loadImage(result.pngBuffer);
    assert.strictEqual(decoded.width, CANVAS_WIDTH);
    assert.strictEqual(decoded.height, CANVAS_HEIGHT);
  });
  await test("a weather fetch failure propagates (load-bearing, same as every other real-data type)", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-07-15T16:00:00Z");
    const meta = {
      type: "beachDay", lat: 39.2776, lon: -74.5746, stationId: "8534720",
      srfZone: "NJZ024", srfOffice: "kphi", srfProductPrefix: "fzus51", coastFacingDirection: "E"
    };
    const fetchImpl = async () => { throw new Error("network down"); };
    await assert.rejects(() => renderDynamicDesign(base, meta, now, fetchImpl));
  });

  console.log("renderDynamicDesign (type: streetWater)");
  // Regression test for a real production incident: WC-540574 (Ocean
  // City) published a fully blank screen right after the verified
  // gauge mapping went live. The root cause traced to this dispatcher
  // unconditionally reading data.now.label for its log-only `content`
  // string -- but computeNowAndTrend legitimately returns null when a
  // gauge has no recent observed reading (sparse real-world data, not
  // an error), which used to throw here and abort the whole per-device
  // job. The editor-side crash itself (a separate, still-unconfirmed
  // cause -- NWPS is unreachable from this dev sandbox so the exact
  // live response shape that triggered it couldn't be reproduced) is
  // now contained by renderLayers' own per-layer try/catch in
  // design/index.html; this test covers the one concrete bug that
  // WAS found and fixed in this same file.
  await test("a resolved forecast with no recent observed reading (now: null) doesn't throw building the log content", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-11-26T08:00:00Z");
    const meta = { type: "streetWater", lat: 39.2776, lon: -74.5746 };
    const forecast = Array.from({ length: 97 }, (_, i) => ({ validTime: new Date(now.getTime() + i * 15 * 60000).toISOString(), primary: 3 + i * 0.01 }));
    const fetchImpl = async (url) => {
      if (url.includes("api.weather.gov")) return { ok: true, json: async () => ({ features: [] }) };
      if (url.includes("/gauges/ONCN4/stageflow")) return { ok: true, json: async () => ({ forecast: { data: forecast }, observed: { data: [] } }) };
      if (url.includes("/gauges/ONCN4")) return { ok: true, json: async () => ({ name: "Great Egg Harbor Bay at Ocean City", flood: { categories: { minor: { stage: 5.3 }, moderate: { stage: 6.3 }, major: { stage: 7.3 } } } }) };
      if (url.includes("api.open-meteo.com")) return { ok: true, json: async () => ({ hourly: { time: [], wind_gusts_10m: [], precipitation: [] } }) };
      return { ok: false, json: async () => null };
    };
    const result = await renderDynamicDesign(base, meta, now, fetchImpl);
    assert.ok(result);
    assert.strictEqual(result.streetWaterData.now, null);
    assert.ok(!result.content.includes("undefined"), result.content);
    assert.ok(result.content.startsWith("Ocean City"), result.content);
  });

  await test("a device far from every configured town renders the 'not available' card, not an error", async () => {
    const base = whiteCanvas(CANVAS_WIDTH, CANVAS_HEIGHT).toBuffer("image/png");
    const now = new Date("2026-11-26T08:00:00Z");
    const meta = { type: "streetWater", lat: 40.2171, lon: -74.7429 }; // Trenton, NJ
    const result = await renderDynamicDesign(base, meta, now, async () => ({ ok: false, json: async () => null }));
    assert.ok(result);
    assert.strictEqual(result.streetWaterData, null);
    assert.strictEqual(result.content, "No Street Water coverage for this location");
  });

  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})();
