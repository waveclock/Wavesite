"use strict";

// NOAA outage handling in fetchNoaaPredictions: retry, saved predictions,
// and the two proxies end to end. In-memory bucket, stubbed fetch.

const assert = require("assert");
const { fetchNoaaPredictions, fetchTideCardData, noaaLocalDateParam } = require("../lib/astro");
const { setNoaaCacheBucket, cachePath } = require("../lib/noaaCache");
const { astroProxyHandler, astroTimelineProxyHandler } = require("../index.js")._internal;

const TZ = "America/New_York";
const DAY = 24 * 3600000;
const LOC = { lat: 38.53921, lon: -75.0631, stationId: "8558690" };
const T0 = new Date("2026-07-15T16:00:00Z");
const html504 = () => new Response("<html> <head><title>504</title></head></html>", { status: 504 });
const json = (body) => new Response(JSON.stringify(body), { status: 200 });

function useBucket(files) {
  const store = new Map(Object.entries(files || {}));
  const bucket = { file: (path) => ({
    async download() {
      if (!store.has(path)) throw Object.assign(new Error("not found"), { code: 404 });
      return [Buffer.from(store.get(path))];
    },
    async save(data) { store.set(path, data); }
  }) };
  setNoaaCacheBucket(() => bucket);
  return store;
}

// Answers like NOAA: rows on the real clock, clipped to the asked window.
function fakeNoaa({ noCurve } = {}) {
  const state = { down: false, calls: 0 };
  state.fetch = async (url) => {
    const u = new URL(url);
    if (u.hostname !== "api.tidesandcurrents.noaa.gov") return json({ hourly: { time: [] } });
    state.calls++;
    if (state.down) return html504();
    const q = u.searchParams, hilo = q.get("interval") === "hilo";
    if (noCurve && !hilo) return json({ error: { message: "No Predictions data was found." } });
    const predictions = [];
    const step = hilo ? 6 * 3600000 : 3600000;
    const start = Date.parse("2026-07-01T04:00:00Z");
    for (let t = Math.min(start, Date.now() - 40 * DAY), i = 0; t < Math.max(start, Date.now()) + 90 * DAY; t += step, i++) {
      const at = new Date(Math.floor(t / step) * step);
      const p = noaaLocalDateParam(at, TZ);
      const first = hilo ? q.get("begin_date") : q.get("begin_date").slice(0, -2) + "00"; // as the real API does
      if (p < first || p > q.get("end_date")) continue;
      const row = { t: p.slice(0, 4) + "-" + p.slice(4, 6) + "-" + p.slice(6), v: String(i % 2 ? 4 : 0.5) };
      if (hilo) row.type = i % 2 ? "H" : "L";
      predictions.push(row);
    }
    return json({ predictions });
  };
  return state;
}

function fakeRes() {
  return { status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
}

let passed = 0, failed = 0;
async function test(name, fn) {
  const quiet = { warn: console.warn, error: console.error };
  console.warn = console.error = () => {};
  try { await fn(); passed++; console.log("  ok - " + name); }
  catch (err) { failed++; console.log("  FAIL - " + name + "\n    " + err.stack); }
  finally { Object.assign(console, quiet); setNoaaCacheBucket(null); }
}

(async () => {
  await test("with nothing saved, retries once and recovers from a single 504", async () => {
    const noaa = fakeNoaa();
    let n = 0;
    const rows = await fetchNoaaPredictions("8558690", T0, new Date(+T0 + DAY), "hilo", TZ, (u) => n++ ? noaa.fetch(u) : Promise.resolve(html504()));
    assert.strictEqual(n, 2);
    assert.ok(rows.length >= 4);
  });

  await test("with nothing saved, gives up after exactly two attempts and names the status", async () => {
    const noaa = fakeNoaa();
    noaa.down = true;
    await assert.rejects(fetchNoaaPredictions("8558690", T0, new Date(+T0 + DAY), "hilo", TZ, noaa.fetch), (e) => /HTTP 504/.test(e.message) && !e.noaaDataError);
    assert.strictEqual(noaa.calls, 2);
  });

  await test("an explicit 'no data' answer is not retried", async () => {
    const noaa = fakeNoaa({ noCurve: true });
    await assert.rejects(fetchNoaaPredictions("8558690", T0, new Date(+T0 + DAY), "h", TZ, noaa.fetch), (e) => e.noaaDataError);
    assert.strictEqual(noaa.calls, 1);
  });

  for (const interval of ["hilo", "h"]) {
    await test("an outage days later returns that later day's own rows, identical to live (" + interval + ")", async () => {
      useBucket();
      const noaa = fakeNoaa();
      await fetchNoaaPredictions("8558690", T0, new Date(+T0 + DAY), interval, TZ, noaa.fetch);
      const b = new Date(+T0 + 9 * DAY + 47 * 60000), e = new Date(+T0 + 10 * DAY);
      const live = await fetchNoaaPredictions("8558690", b, e, interval, TZ, noaa.fetch);
      noaa.down = true; noaa.calls = 0;
      const saved = await fetchNoaaPredictions("8558690", b, e, interval, TZ, noaa.fetch);
      assert.ok(live.length > 0);
      assert.deepStrictEqual(saved, live);
      assert.strictEqual(noaa.calls, 1);
    });
  }

  await test("saved rows that don't cover the requested day are never used", async () => {
    useBucket();
    const noaa = fakeNoaa();
    await fetchNoaaPredictions("8558690", T0, new Date(+T0 + DAY), "hilo", TZ, noaa.fetch);
    noaa.down = true;
    await assert.rejects(fetchNoaaPredictions("8558690", new Date(+T0 + 40 * DAY), new Date(+T0 + 41 * DAY), "hilo", TZ, noaa.fetch), /HTTP 504/);
  });

  await test("saves ahead once, not on every request, then tops up when it runs low", async () => {
    useBucket();
    const noaa = fakeNoaa();
    const at = async (d) => { noaa.calls = 0; await fetchNoaaPredictions("8558690", new Date(+T0 + d * DAY), new Date(+T0 + (d + 1) * DAY), "hilo", TZ, noaa.fetch); return noaa.calls; };
    assert.deepStrictEqual([await at(0), await at(1), await at(20), await at(21)], [2, 1, 2, 1]);
  });

  await test("a station with no hourly curve still gets its card during an outage", async () => {
    const store = useBucket();
    const noaa = fakeNoaa({ noCurve: true });
    await fetchTideCardData(LOC, T0, noaa.fetch);
    assert.ok(JSON.parse(store.get(cachePath("8558690", "h"))).noData);
    noaa.down = true;
    const data = await fetchTideCardData(LOC, new Date(+T0 + DAY), noaa.fetch);
    assert.ok(data.tideExtrema.length >= 2 && data.tideCurve.length > 1);
  });

  await test("broken storage never breaks a working request", async () => {
    setNoaaCacheBucket(() => { throw new Error("storage down"); });
    const rows = await fetchNoaaPredictions("8558690", T0, new Date(+T0 + DAY), "hilo", TZ, fakeNoaa().fetch);
    assert.ok(rows.length >= 4);
  });

  await test("both proxies return 200 from saved predictions while NOAA sends 504 HTML", async () => {
    useBucket();
    const noaa = fakeNoaa(), original = global.fetch;
    global.fetch = noaa.fetch;
    try {
      for (const handler of [astroProxyHandler, astroTimelineProxyHandler]) {
        noaa.down = false;
        const query = { lat: "38.53921", lon: "-75.0631", stationId: "8558690" };
        await handler({ query }, fakeRes());
        noaa.down = true;
        const res = fakeRes();
        await handler({ query }, res);
        assert.strictEqual(res.statusCode, 200);
        assert.ok(res.body.tideExtrema.length > 0);
      }
    } finally { global.fetch = original; }
  });

  console.log(passed + " passed, " + failed + " failed");
  if (failed > 0) process.exit(1);
})();
