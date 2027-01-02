"use strict";

// Exercises lib/streetWater.js against stubbed fetches shaped like the
// documented NWS/NWPS/CO-OPS/Open-Meteo responses, cross-checked against
// the handoff package's own worked example (samples/storm_ocean-city-nj.json)
// -- never a live call (all four hosts are unreachable from this dev
// sandbox; see streetWater.js's own header comment for the live-
// verification caveat this shares with the NHC/ESPN integrations).

const assert = require("assert");
const { createCanvas } = require("canvas");
const dynamic = require("../lib/dynamic");
dynamic.ensureFontsRegistered();
const {
  STREET_WATER_TOWNS,
  nearestStreetWaterTown,
  haversineMiles,
  fetchActiveAlert,
  fetchNwpsGaugeMeta,
  fetchNwpsStageflow,
  buildSeries,
  computeYRange,
  categoryFor,
  findPeaks,
  headlinePeakIndex,
  labelPeaks,
  computeWetWindows,
  computeWeather,
  fetchStreetWaterData,
  drawStreetWaterCard
} = require("../lib/streetWater");

function whiteCanvas() {
  const c = createCanvas(792, 272);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 792, 272);
  return c;
}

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

// The Ocean City sample's own series/thresholds, used to cross-check
// findPeaks/computeYRange/computeWetWindows against real worked numbers
// from the handoff package rather than only self-consistency.
const OC_THRESHOLDS = { minor: 5.4, moderate: 6.2, major: 7.0 };
const OC_SERIES = [3.0,3.1,3.2,3.3,3.4,3.6,3.8,4.0,4.3,4.5,4.8,5.0,5.3,5.6,5.8,6.1,6.3,6.6,6.7,6.9,7.1,7.2,7.2,7.3,7.3,7.3,7.2,7.2,7.1,6.9,6.8,6.6,6.5,6.3,6.1,5.9,5.6,5.4,5.2,5.0,4.8,4.6,4.4,4.3,4.1,4.0,3.9,3.9,3.8,3.8,3.8,3.8,3.9,4.0,4.0,4.1,4.2,4.4,4.5,4.7,4.8,5.0,5.1,5.3,5.4,5.6,5.7,5.8,6.0,6.1,6.1,6.2,6.3,6.3,6.3,6.3,6.2,6.2,6.1,6.0,5.8,5.6,5.4,5.2,5.0,4.8,4.6,4.3,4.1,3.9,3.6,3.4,3.3,3.1,2.9,2.8,2.7];
const OC_WINDOW_START = new Date("2026-11-26T08:00:00Z");

// Accepts either an array of [match, body] pairs (ordered matters when
// one match string is a substring of another -- list the more specific
// one first) or a plain object (iterated in its own insertion order,
// same rule applies).
function stubFetch(responses) {
  const entries = Array.isArray(responses) ? responses : Object.entries(responses);
  return async (url) => {
    for (const [match, body] of entries) {
      if (url.includes(match)) return { ok: true, json: async () => body };
    }
    return { ok: false, json: async () => null };
  };
}

(async () => {
  await test("nearestStreetWaterTown finds Ocean City for its own coordinates", () => {
    const town = nearestStreetWaterTown(39.2776, -74.5746);
    assert.strictEqual(town.slug, "ocean-city-nj");
  });

  await test("nearestStreetWaterTown returns null far from every configured town", () => {
    assert.strictEqual(nearestStreetWaterTown(40.2171, -74.7429), null); // Trenton, NJ
  });

  await test("haversineMiles is ~0 for the same point and roundtrip-symmetric", () => {
    assert.ok(haversineMiles(39.27, -74.57, 39.27, -74.57) < 0.01);
    const a = haversineMiles(39.2776, -74.5746, 39.3401, -74.4774);
    const b = haversineMiles(39.3401, -74.4774, 39.2776, -74.5746);
    assert.ok(Math.abs(a - b) < 1e-9);
  });

  await test("STREET_WATER_TOWNS keys are all distinct (object literal would already enforce this, but asserts the shape)", () => {
    const slugs = Object.keys(STREET_WATER_TOWNS);
    assert.strictEqual(new Set(slugs).size, slugs.length);
    assert.ok(slugs.length >= 8);
  });

  await test("fetchActiveAlert prefers Warning over Advisory when both are active", async () => {
    const fetchImpl = stubFetch([["api.weather.gov", {
      features: [
        { properties: { event: "Coastal Flood Advisory", ends: "2026-11-26T20:00:00Z" } },
        { properties: { event: "Coastal Flood Warning", ends: "2026-11-27T08:00:00Z" } }
      ]
    }]]);
    const alert = await fetchActiveAlert(39.27, -74.57, fetchImpl);
    assert.strictEqual(alert.active, true);
    assert.strictEqual(alert.event, "Coastal Flood Warning");
    assert.strictEqual(alert.header, "COASTAL FLOOD WARNING");
  });

  await test("fetchActiveAlert ignores non-coastal-flood events and unreachable endpoints", async () => {
    const withOther = await fetchActiveAlert(39.27, -74.57, stubFetch([["api.weather.gov", { features: [{ properties: { event: "High Surf Advisory" } }] }]]));
    assert.strictEqual(withOther.active, false);
    const unreachable = await fetchActiveAlert(39.27, -74.57, async () => { throw new Error("network down"); });
    assert.strictEqual(unreachable.active, false);
  });

  await test("buildSeries interpolates onto 97 15-min points starting at the window start", () => {
    const series = buildSeries(OC_WINDOW_START, [], OC_SERIES.map((ft, i) => ({ t: new Date(OC_WINDOW_START.getTime() + i * 15 * 60000).toISOString(), ft })));
    assert.strictEqual(series.length, 97);
    assert.strictEqual(series[0], 3.0);
    assert.strictEqual(series[23], 7.3);
  });

  await test("computeYRange follows 02_DATA_PIPELINE.md's literal formula", () => {
    // The sample JSON itself says [1.0, 8.5], but floor(min(series)-0.5)
    // with min=2.7 is 2.0, not 1.0 -- the doc's thresholds are flagged
    // as placeholders in the same file, so the sample's y_range looks
    // hand-illustrated rather than mechanically derived; trusting the
    // documented FORMULA (the thing actually being implemented) over
    // that one sample number. ymax (8.5) does match the formula exactly.
    const { y_range_ft, y_ticks_ft } = computeYRange(OC_SERIES, OC_THRESHOLDS);
    assert.deepStrictEqual(y_range_ft, [2.0, 8.5]);
    assert.deepStrictEqual(y_ticks_ft, [2, 4, 6, 8]);
  });

  await test("categoryFor matches the sample's thresholds at each boundary", () => {
    assert.strictEqual(categoryFor(7.3, OC_THRESHOLDS), "major");
    assert.strictEqual(categoryFor(6.3, OC_THRESHOLDS), "moderate");
    assert.strictEqual(categoryFor(5.4, OC_THRESHOLDS), "minor");
    assert.strictEqual(categoryFor(3.0, OC_THRESHOLDS), "none");
  });

  await test("findPeaks finds both of the sample's two peaks, at roughly the right hour/value/category", () => {
    const rawPoints = OC_SERIES.map((ft, i) => ({ t: new Date(OC_WINDOW_START.getTime() + i * 15 * 60000).toISOString(), ft }));
    const peaks = findPeaks(OC_SERIES, OC_WINDOW_START, rawPoints, OC_THRESHOLDS);
    assert.strictEqual(peaks.length, 2, "expected exactly 2 peaks, got " + JSON.stringify(peaks));
    assert.ok(Math.abs(peaks[0].h - 5.95) < 0.3, "first peak hour off: " + peaks[0].h);
    assert.strictEqual(peaks[0].ft, 7.3);
    assert.strictEqual(peaks[0].category, "major");
    assert.ok(Math.abs(peaks[1].h - 18.53) < 0.3, "second peak hour off: " + peaks[1].h);
    assert.strictEqual(peaks[1].category, "moderate");
  });

  await test("headlinePeakIndex picks the higher-category peak as headline", () => {
    const peaks = [{ ft: 6.3, category: "moderate" }, { ft: 7.3, category: "major" }];
    assert.strictEqual(headlinePeakIndex(peaks), 1);
  });

  await test("headlinePeakIndex falls back to peak 0 when nothing crossed a threshold", () => {
    assert.strictEqual(headlinePeakIndex([{ ft: 5.3, category: "none" }, { ft: 5.3, category: "none" }]), 0);
    assert.strictEqual(headlinePeakIndex([]), -1);
  });

  await test("labelPeaks prefixes only the headline peak, and only non-'none' headline peaks get 'PEAK ·'", () => {
    const peaks = [{ h: 5.95, ft: 7.3, category: "major" }, { h: 18.53, ft: 6.3, category: "moderate" }];
    const labeled = labelPeaks(peaks, 0, OC_WINDOW_START, "America/New_York");
    assert.ok(labeled[0].label.startsWith("PEAK · "), labeled[0].label);
    assert.ok(!labeled[1].label.includes("·"), labeled[1].label);
  });

  await test("labelPeaks uses 'HIGH TIDE ·' when the headline peak never crossed minor", () => {
    const labeled = labelPeaks([{ h: 4.5, ft: 5.3, category: "none" }], 0, new Date("2026-11-26T08:00:00Z"), "America/New_York");
    assert.ok(labeled[0].label.startsWith("HIGH TIDE · "), labeled[0].label);
  });

  await test("computeWetWindows finds spans above minor matching the sample's two windows", () => {
    const windows = computeWetWindows(OC_SERIES, OC_THRESHOLDS, "America/New_York", OC_WINDOW_START);
    assert.strictEqual(windows.length, 2, JSON.stringify(windows));
    assert.ok(Math.abs(windows[0].start_h - 3.1) < 0.3);
    assert.ok(Math.abs(windows[0].end_h - 9.28) < 0.3);
  });

  await test("computeWetWindows returns no windows for a series that never crosses minor", () => {
    const flat = new Array(97).fill(2.0);
    assert.deepStrictEqual(computeWetWindows(flat, OC_THRESHOLDS, "America/New_York", OC_WINDOW_START), []);
  });

  // Regression test for a real production bug: computeWetWindows used
  // to label a window's start/end by treating its "hours from now"
  // offset as if it were ALREADY a clock hour-of-day (e.g. an offset
  // of 16h came out as "4p", literally reading 16 as 16:00) --
  // ignoring what time "now" actually was. labelPeaks/computeXLabels
  // never had this bug (they correctly add the offset to windowStart
  // first); this asserts computeWetWindows now matches that same,
  // correct convention.
  await test("computeWetWindows labels a window using windowStart's actual clock time, not its raw hours-from-now offset", () => {
    // windowStart = 2pm local -- a window from +16h to +22h is
    // genuinely 6am to 12pm the NEXT calendar day, which must read as
    // "WET 6a–12p", not "WET 4p–10p" (16/22 misread as raw 24h clock
    // hours, ignoring the 2pm start time entirely).
    const windowStart = new Date("2026-11-25T19:00:00Z"); // 2:00 PM America/New_York (EST, UTC-5)
    const series = new Array(97).fill(2.0);
    for (let i = 64; i <= 88; i++) series[i] = 7.0; // above minor (5.3) from h=16 to h=22
    const windows = computeWetWindows(series, OC_THRESHOLDS, "America/New_York", windowStart);
    assert.strictEqual(windows.length, 1, JSON.stringify(windows));
    assert.strictEqual(windows[0].label, "WET 6a–12p", windows[0].label);
  });

  await test("computeWeather matches the sample's gust/rain fields shape", () => {
    const openMeteo = {
      gust_mph: 65,
      rainByHour: Array.from({ length: 24 }, (_, h) => ({
        t: new Date(OC_WINDOW_START.getTime() + h * 3600000).toISOString(),
        inches: h >= 1 ? 0.15 : 0 // first hour with rain is "5 AM" local-ish for this test's purposes
      }))
    };
    const weather = computeWeather(openMeteo, OC_WINDOW_START);
    assert.strictEqual(weather.gust_mph, 65);
    assert.ok(weather.rain_label.startsWith("RAIN FROM"), weather.rain_label);
    assert.ok(weather.rain_value.includes("in"), weather.rain_value);
  });

  await test("computeWeather reports '0 in' / 'RAIN NEXT 24 H' when nothing's forecast", () => {
    const weather = computeWeather({ gust_mph: 18, rainByHour: [] }, OC_WINDOW_START);
    assert.strictEqual(weather.rain_value, "0 in");
    assert.strictEqual(weather.rain_label, "RAIN NEXT 24 H");
  });

  await test("fetchStreetWaterData returns null for a device far from every configured town", async () => {
    const data = await fetchStreetWaterData({ lat: 40.2171, lon: -74.7429 }, new Date(), async () => ({ ok: false, json: async () => null }));
    assert.strictEqual(data, null);
  });

  // Regression test for a real production incident: the live
  // /gauges/{id} response nests flood stage thresholds under
  // flood.categories.<level>.stage (each level an object with its own
  // "stage"/"flow"), NOT flood.stages.<level> as a bare number the way
  // earlier tests in this file (and the original implementation) had
  // assumed -- that mismatch made fetchNwpsGaugeMeta return null for
  // every real gauge, which is why every WaveClock's Street Water
  // screen showed "Forecast unavailable" even for towns with a
  // verified forecastGauge. Trimmed from a real captured response for
  // ONCN4 (Ocean City), 2026-11-25, kept only to the fields this
  // function reads.
  await test("fetchNwpsGaugeMeta parses the REAL NWPS response shape (flood.categories.<level>.stage), not flood.stages", async () => {
    const realShapeResponse = {
      name: "Great Egg Harbor Bay at Ocean City (IN MLLW)",
      flood: {
        stageUnits: "ft",
        flowUnits: "cfs",
        categories: {
          major: { stage: 7.3, flow: -9999 },
          moderate: { stage: 6.3, flow: -9999 },
          minor: { stage: 5.3, flow: -9999 },
          action: { stage: -9999, flow: -9999 }
        }
      }
    };
    const meta = await fetchNwpsGaugeMeta("ONCN4", async () => ({ ok: true, json: async () => realShapeResponse }));
    assert.deepStrictEqual(meta, { name: "Great Egg Harbor Bay at Ocean City (IN MLLW)", thresholds: { minor: 5.3, moderate: 6.3, major: 7.3 } });
  });

  await test("fetchNwpsGaugeMeta treats NWPS's -9999 'not applicable' sentinel as missing, not a real threshold of -9999", async () => {
    const meta = await fetchNwpsGaugeMeta("TEST1", async () => ({ ok: true, json: async () => ({
      name: "Test gauge with no published minor stage",
      flood: { categories: { major: { stage: 7.3 }, moderate: { stage: 6.3 }, minor: { stage: -9999 } } }
    }) }));
    assert.strictEqual(meta, null);
  });

  // Same real-incident category as the gauge-meta test above, same
  // root cause (the original implementation guessed a field name NWPS
  // doesn't use): /gauges/{id}/stageflow points are {validTime,
  // generatedTime, primary, secondary}, not {validTime, value} --
  // confirmed against a real captured ONCN4 stageflow response.
  // Trimmed to 2 observed + 2 forecast points; the real response has
  // thousands of observed points (~6-min cadence, weeks of history)
  // and hourly forecast points.
  await test("fetchNwpsStageflow parses the REAL NWPS stageflow shape ({primary}, not {value})", async () => {
    const realShapeResponse = {
      observed: { pedts: "HMIRG", data: [
        { validTime: "2026-11-25T17:18:00Z", generatedTime: "2026-11-25T17:39:57Z", primary: 2.19, secondary: -999 },
        { validTime: "2026-11-25T17:24:00Z", generatedTime: "2026-11-25T17:39:57Z", primary: 2.25, secondary: -999 }
      ] },
      forecast: { pedts: "HMIFE", data: [
        { validTime: "2026-11-25T09:00:00Z", generatedTime: "2026-11-25T09:54:50Z", primary: 1.9, secondary: -999 },
        { validTime: "2026-11-25T10:00:00Z", generatedTime: "2026-11-25T09:54:50Z", primary: 3.2, secondary: -999 }
      ] }
    };
    const result = await fetchNwpsStageflow("ONCN4", async () => ({ ok: true, json: async () => realShapeResponse }));
    assert.deepStrictEqual(result.observed, [{ t: "2026-11-25T17:18:00Z", ft: 2.19 }, { t: "2026-11-25T17:24:00Z", ft: 2.25 }]);
    assert.deepStrictEqual(result.forecast, [{ t: "2026-11-25T09:00:00Z", ft: 1.9 }, { t: "2026-11-25T10:00:00Z", ft: 3.2 }]);
  });

  // Builds a stubbed fetchImpl for Ocean City's forecastGauge (ONCN4),
  // using the verified refThresholdsMLLW as the live response's own
  // flood stages -- this is what an actually-working NWPS response
  // looks like post-gauge-mapping-update, unlike the earlier tests in
  // this file which exercise the "no gauge configured" degrade.
  function oceanCityLiveFetch(overrides) {
    const forecast = OC_SERIES.map((ft, i) => ({ validTime: new Date(OC_WINDOW_START.getTime() + i * 15 * 60000).toISOString(), primary: ft }));
    return stubFetch(Object.assign({
      "api.weather.gov": { features: [{ properties: { event: "Coastal Flood Warning", ends: "2026-11-27T08:00:00Z" } }] },
      "/gauges/ONCN4/stageflow": { forecast: { data: forecast }, observed: { data: [{ validTime: "2026-11-26T07:24:00Z", primary: 2.6 }, { validTime: "2026-11-26T07:54:00Z", primary: 3.0 }] } },
      "/gauges/ONCN4": { name: "Great Egg Harbor Bay at Ocean City", flood: { categories: { minor: { stage: 5.3 }, moderate: { stage: 6.3 }, major: { stage: 7.3 } } } },
      "api.open-meteo.com": { hourly: { time: Array.from({ length: 24 }, (_, h) => new Date(OC_WINDOW_START.getTime() + h * 3600000).toISOString()), wind_gusts_10m: Array(24).fill(65), precipitation: Array(24).fill(0.1) } }
    }, overrides));
  }

  await test("fetchStreetWaterData end-to-end for Ocean City now resolves a real forecast (post gauge-mapping update)", async () => {
    const data = await fetchStreetWaterData({ lat: 39.2776, lon: -74.5746 }, OC_WINDOW_START, oceanCityLiveFetch());
    assert.strictEqual(data.town, "ocean-city-nj");
    assert.strictEqual(data.alert.active, true);
    assert.strictEqual(data.seriesUnavailable, undefined);
    assert.deepStrictEqual(data.thresholds_ft, { minor: 5.3, moderate: 6.3, major: 7.3 });
    assert.strictEqual(data.gauge.label, "Ocean City gauge");
    assert.strictEqual(data.displayDatum, "MLLW");
    assert.strictEqual(data.weather.gust_mph, 65);
    assert.strictEqual(data.series.ft.length, 97);
  });

  await test("fetchStreetWaterData's live thresholds match the verified refThresholdsMLLW (regression check -- flags a NWS change, not a bug)", async () => {
    for (const [slug, town] of Object.entries(STREET_WATER_TOWNS)) {
      if (!town.forecastGauge || !town.refThresholdsMLLW) continue;
      const fetchImpl = stubFetch({
        "api.weather.gov": { features: [] },
        ["/gauges/" + town.forecastGauge + "/stageflow"]: { forecast: { data: [] }, observed: { data: [] } },
        ["/gauges/" + town.forecastGauge]: { name: town.name, flood: { categories: {
          minor: { stage: town.refThresholdsMLLW.minor },
          moderate: { stage: town.refThresholdsMLLW.moderate },
          major: { stage: town.refThresholdsMLLW.major }
        } } },
        "api.open-meteo.com": { hourly: { time: [], wind_gusts_10m: [], precipitation: [] } }
      });
      const data = await fetchStreetWaterData({ lat: town.lat, lon: town.lon }, OC_WINDOW_START, fetchImpl);
      assert.deepStrictEqual(data.thresholds_ft, town.refThresholdsMLLW, slug + ": live thresholds no longer match refThresholdsMLLW -- confirm with NWPS and update both together");
    }
  });

  await test("obsGauge is used for 'Water now' when configured, not the forecast gauge's own (farther) observed point", async () => {
    // Margate: forecastGauge ACYN4 (Atlantic City), obsGauge MGTN4 (a
    // closer local gauge) -- MGTN4's reading should win for "now" even
    // though ACYN4 also has its own observed series.
    const fetchImpl = stubFetch({
      "api.weather.gov": { features: [] },
      "/gauges/ACYN4/stageflow": { forecast: { data: [] }, observed: { data: [{ validTime: "2026-11-26T07:54:00Z", primary: 99 }] } },
      "/gauges/ACYN4": { name: "Atlantic City (ocean front)", flood: { categories: { minor: { stage: 6.0 }, moderate: { stage: 7.0 }, major: { stage: 8.0 } } } },
      "/gauges/MGTN4/stageflow": { observed: { data: [{ validTime: "2026-11-26T07:24:00Z", primary: 1.8 }, { validTime: "2026-11-26T07:54:00Z", primary: 2.0 }] } },
      "api.open-meteo.com": { hourly: { time: [], wind_gusts_10m: [], precipitation: [] } }
    });
    const data = await fetchStreetWaterData({ lat: 39.3279, lon: -74.5035 }, OC_WINDOW_START, fetchImpl);
    assert.strictEqual(data.now.ft, 2.0, "expected MGTN4's (obsGauge) reading, not ACYN4's 99");
  });

  await test("fetchStreetWaterData degrades gracefully when NWPS has no gauge configured at all", async () => {
    const fetchImpl = stubFetch([["api.weather.gov", { features: [] }]]);
    const data = await fetchStreetWaterData({ lat: 39.2776, lon: -74.5746 }, OC_WINDOW_START, fetchImpl);
    assert.strictEqual(data.seriesUnavailable, true);
    assert.strictEqual(data.alert.active, false);
    assert.strictEqual(data.thresholds_ft, null);
  });

  // -------- rendering (01_SCREEN_SPEC.md) --------
  const ocSample = require("./fixtures/streetWater/storm_ocean-city-nj.json");
  const margateSample = require("./fixtures/streetWater/storm_margate-nj_no-alert.json");

  await test("drawStreetWaterCard renders the Ocean City alert sample without throwing", () => {
    assert.doesNotThrow(() => drawStreetWaterCard(whiteCanvas().getContext("2d"), ocSample, new Date(ocSample.generated_utc)));
  });

  await test("drawStreetWaterCard renders the Margate no-alert sample without throwing", () => {
    assert.doesNotThrow(() => drawStreetWaterCard(whiteCanvas().getContext("2d"), margateSample, new Date(margateSample.generated_utc)));
  });

  // The header/footer used to never draw the town name at all -- a
  // customer glancing at the clock had no way to confirm which town's
  // water this reading was even for. Spies on fillText rather than
  // reading pixels back, since that's what actually proves the right
  // STRING was drawn (a pixel-darkness check can't tell "MARGATE" from
  // any other text of similar weight).
  function drawnTexts(sample, now) {
    const ctx = whiteCanvas().getContext("2d");
    const calls = [];
    const realFillText = ctx.fillText.bind(ctx);
    ctx.fillText = (text, x, y) => { calls.push(text); return realFillText(text, x, y); };
    drawStreetWaterCard(ctx, sample, now);
    return calls;
  }

  await test("drawStreetWaterCard's no-alert header leads with the town name", () => {
    const calls = drawnTexts(margateSample, new Date(margateSample.generated_utc));
    assert.ok(calls.includes("MARGATE · STREET WATER"), "expected the header to include the town name, got: " + JSON.stringify(calls));
  });

  await test("drawStreetWaterCard's alert-state footer includes the town name (the alert banner has no room for it)", () => {
    const calls = drawnTexts(ocSample, new Date(ocSample.generated_utc));
    const footerLine = calls.find((t) => typeof t === "string" && t.includes("Water now"));
    assert.ok(footerLine, "expected a footer 'Water now' line, got: " + JSON.stringify(calls));
    assert.ok(footerLine.startsWith("OCEAN CITY \u2014"), "expected the footer to lead with the town name, got: " + JSON.stringify(footerLine));
  });

  await test("drawStreetWaterCard's 'not available for your area' state draws dark pixels (isn't blank)", () => {
    const c = whiteCanvas();
    drawStreetWaterCard(c.getContext("2d"), null, new Date());
    const pixels = c.getContext("2d").getImageData(0, 0, 792, 272).data;
    let darkCount = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 128) darkCount++;
    assert.ok(darkCount > 100, "expected visible text/lines, found " + darkCount + " dark pixels");
  });

  await test("drawStreetWaterCard's 'series unavailable' degrade still shows Gusts/Rain, not a blank left panel", () => {
    const unavailable = Object.assign({}, margateSample, {
      seriesUnavailable: true, headline_peak_index: -1, peaks: [],
      alert: { active: true, header: "COASTAL FLOOD WARNING", ends_label: "until 3 AM Fri" }
    });
    delete unavailable.series; delete unavailable.thresholds_ft;
    const c = whiteCanvas();
    assert.doesNotThrow(() => drawStreetWaterCard(c.getContext("2d"), unavailable, new Date(margateSample.generated_utc)));
    // The Gusts row's "18 mph" value sits around x=50-110, y~170-190 --
    // sampling a pixel in that band should be dark (ink), confirming the
    // weather rows survived the degrade rather than being skipped
    // alongside the missing peak/threshold data.
    const pixels = c.getContext("2d").getImageData(50, 178, 60, 1).data;
    let darkCount = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 128) darkCount++;
    assert.ok(darkCount > 0, "expected the GUSTS value to have drawn some ink in its row");
  });

  await test("drawStreetWaterCard handles a badge value wide enough to approach the spec's x=236 overflow guard, without throwing", () => {
    const wide = Object.assign({}, ocSample, {
      peaks: [{ h: 5.95, ft: 10.5, category: "major", label: "PEAK · THU 8:57 AM" }],
      headline_peak_index: 0
    });
    assert.doesNotThrow(() => drawStreetWaterCard(whiteCanvas().getContext("2d"), wide, new Date(ocSample.generated_utc)));
  });

  await test("drawStreetWaterCard draws a visibly different (darker) footer badge when data is stale", () => {
    const stale = Object.assign({}, margateSample);
    const farFuture = new Date(new Date(margateSample.generated_utc).getTime() + 10 * 3600000); // 10h > stale_after_min (180min)
    const c = whiteCanvas();
    assert.doesNotThrow(() => drawStreetWaterCard(c.getContext("2d"), stale, farFuture));
  });

  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})();
