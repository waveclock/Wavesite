// Playwright smoke test for the Live Ocean keychain panel (404.html).
// Not wired into a test runner, same "no test runner for the website
// yet" situation design/tests/flow-check.js already documents. Run
// directly:
//
//   node tests/live-ocean-check.js
//
// Serves a copy of 404.html (with one test-only debug hook spliced in --
// see buildStubbedDir) over plain HTTP, and stubs every external data
// source it talks to on the standalone-keychain path (tideTagProxy, NOAA
// tide predictions, Open-Meteo weather+marine, keychainScreensProxy)
// with synthetic but internally-consistent data, plus aborts the
// Leaflet CDN so the Radar panel fails fast and quietly instead of
// hitting the real network. Then drives the Live Ocean panel: default
// render, dragging to a known hour, a known-dark hour, a known moon
// phase, and a rainy hour (via a second page load with a wetter
// synthetic forecast).
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
let failures = 0;

function assert(cond, message) {
  if (!cond) { failures++; console.error("FAIL: " + message); }
  else console.log("ok: " + message);
}

// Everything the panel needs (oceanState, oceanDraw, the astronomy
// functions) lives inside 404.html's own top-level IIFE, not on
// `window` -- same reason design-v2's own Playwright tests added a
// window.__debugGotoSetup hook to a /tmp COPY of app.js rather than the
// real file (see design/tests/flow-check.js's sibling history): this
// repo's pages are never meant to expose internals, so the hook is
// spliced into a disposable copy at test time, never committed. Placed
// right before the final boot()/completeLinking() call -- every
// function/let it closes over is already declared by then, and since
// arrow functions capture the LIVE binding (not a snapshot), reading
// oceanState through this hook later always sees its current value.
function buildStubbedDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "live-ocean-test-"));
  let src = fs.readFileSync(path.join(ROOT, "404.html"), "utf8");
  // Registering the real /sw.js is its own can of worms for this test:
  // once activated, it claims this page and starts intercepting the
  // SAME NOAA host's fetches itself, from inside the worker -- a
  // context page.route() below doesn't reach -- so a LATER fetchTides
  // call (Live Ocean's own, running after Tide/Waves/Radar/Beach Cam in
  // the SCREENS order) goes out for real instead of hitting this test's
  // mocks, and this sandbox's restricted egress fails it. (Routing the
  // registration fetch itself away doesn't help -- that fetch isn't
  // visible to page.route() either, at least not reliably across
  // Playwright/Chromium versions.) Neutering the one-line registration
  // call sidesteps the whole thing; nothing this test exercises needs
  // the offline-shell behavior sw.js exists for.
  const swLine = "    navigator.serviceWorker.register('/sw.js', { scope: '/t/' }).catch(() => {});";
  if (!src.includes(swLine)) throw new Error("couldn't find the serviceWorker.register() line to neuter -- 404.html's PWA setup may have changed");
  src = src.replace(swLine, "    /* service worker registration disabled for this test -- see buildStubbedDir */");
  const marker = "  if (previewDeviceId) { completeLinking(previewDeviceId); } else { boot(); }";
  if (!src.includes(marker)) throw new Error("couldn't find the boot() marker to splice the test hook before -- 404.html's bottom may have changed");
  const hook = "  window.__oceanTest = { getState: () => oceanState, draw: (T, sec) => oceanDraw(T, sec), moonPhaseName: oceanMoonPhaseName, moonIllumination: oceanMoonIllumination };\n";
  fs.writeFileSync(path.join(dir, "404.html"), src.replace(marker, hook + marker));
  fs.copyFileSync(path.join(ROOT, "logo.png"), path.join(dir, "logo.png")); // /logo.png is an absolute-path reference 404.html itself makes repeatedly
  return dir;
}

// Mirrors GitHub Pages' own fallback: any path with no real file (every
// /t/:tagId URL, since tag IDs aren't known at deploy time -- see
// 404.html's own header comment) serves 404.html's CONTENT at HTTP 200,
// address bar unchanged, which is exactly what tagId's own regex read
// of location.pathname depends on. A plain local 404 here would never
// let the app see the tag ID at all.
function serveDir(dir) {
  const mime = { ".html": "text/html", ".png": "image/png", ".js": "text/javascript" };
  const notFoundHtml = fs.readFileSync(path.join(dir, "404.html"));
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split("?")[0]);
    const filePath = path.join(dir, urlPath === "/" ? "/404.html" : urlPath);
    fs.readFile(filePath, (err, data) => {
      // The html-fallback trick only applies to an actual /t/:tagId path
      // (the only thing real GitHub Pages ever serves this way) -- a
      // missing asset (sw.js not copied into this stub dir, say) should
      // 404 for real, not come back as text/html pretending to be a
      // script and tripping a MIME-type console error that has nothing
      // to do with this test.
      if (err) {
        if (urlPath.startsWith("/t/")) { res.writeHead(200, { "Content-Type": "text/html" }); res.end(notFoundHtml); }
        else { res.writeHead(404); res.end("not found"); }
        return;
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": mime[ext] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port })));
}

function hourlyTimes(startMs, hours) {
  const out = [];
  for (let i = 0; i < hours; i++) out.push(new Date(startMs + i * 3600e3).toISOString().slice(0, 16));
  return out;
}

// A synthetic but internally-consistent forecast: mild onshore wind,
// moderate waves, temperature riding a simple day/night sine. `rainWindowMs`
// (when given) marks a real [start, end) instant range as rainy, expressed
// in real timestamps rather than array index -- the array itself starts
// 36h in the PAST (matching fetchWindWave's own past_hours:36), which
// doesn't line up at all with oceanState's "hours since local midnight"
// axis the test pokes T on, so lining this up on the wall clock is what
// actually makes a chosen T value land inside (or outside) the rain.
function buildWeatherHourly(startMs, hours, rainWindowMs) {
  const time = hourlyTimes(startMs, hours);
  const wind_speed_10m = [], wind_direction_10m = [], precipitation = [], cloud_cover = [], temperature_2m = [];
  for (let i = 0; i < hours; i++) {
    const t = startMs + i * 3600e3;
    const isRainWindow = !!(rainWindowMs && t >= rainWindowMs[0] && t < rainWindowMs[1]);
    wind_speed_10m.push(isRainWindow ? 22 : 12 + 4 * Math.sin(i / 5));
    wind_direction_10m.push(135); // onshore for an east-facing beach
    precipitation.push(isRainWindow ? 0.12 : 0);
    cloud_cover.push(isRainWindow ? 92 : 20 + 15 * Math.sin(i / 7));
    temperature_2m.push(58 + 8 * Math.sin((i % 24) / 24 * 2 * Math.PI - Math.PI / 2));
  }
  return { time, wind_speed_10m, wind_direction_10m, precipitation, cloud_cover, temperature_2m };
}
function buildMarineHourly(startMs, hours) {
  const time = hourlyTimes(startMs, hours);
  const wave_height = [], wave_period = [], sea_surface_temperature = [];
  for (let i = 0; i < hours; i++) {
    wave_height.push(2.2 + 0.8 * Math.sin(i / 6));
    wave_period.push(7 + Math.round(Math.sin(i / 9)));
    sea_surface_temperature.push(61);
  }
  return { time, wave_height, wave_period, sea_surface_temperature };
}
// Twice-daily hi/lo tide events (~12.42h period, 4ft amplitude) spanning
// well past NOAA fetchTides' own begin_date-36h..+96h window.
function buildTidePredictions(centerMs) {
  const predictions = [];
  const periodMs = 12.42 * 3600e3;
  let t = centerMs - 4 * 24 * 3600e3;
  let hi = true;
  while (t < centerMs + 4 * 24 * 3600e3) {
    const d = new Date(t);
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()) + " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
    predictions.push({ t: stamp, v: String(hi ? 4.2 : 0.3), type: hi ? "H" : "L" });
    hi = !hi;
    t += periodMs;
  }
  return predictions;
}

// Same local-midnight reference oceanState's own T axis is built from
// (todayWindow(new Date()).start in the browser) -- the test runs in
// the same timezone/process as the browser it launches, so this lines
// up with whatever T the test later pokes.
function localMidnight(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

async function withStubbedRoutes(page, now, rainy) {
  const base = localMidnight(now);
  // T=32 (8pm tomorrow) in the rainy run below -- comfortably inside
  // [T0, T1] no matter what hour the test happens to run at.
  const rainWindowMs = rainy ? [base + 30 * 3600e3, base + 34 * 3600e3] : null;
  await page.route("**/tideTagProxy**", (route) => route.fulfill({
    json: {
      // Deliberately NOT Ocean City, NJ's own coordinates -- those are
      // BEACH_CAM_COORD (404.html's one hardcoded live-cam beach), and
      // this test has no interest in that unrelated feature turning on
      // and trying to reach the real youtube.com over the sandbox's
      // restricted egress. Avalon, NJ is a real shore town ~10 miles
      // south, safely outside BEACH_CAM_RADIUS_MI (5mi).
      registered: true, stationId: "TEST8534914", stationName: "Avalon, NJ",
      townName: "Avalon, NJ", lat: 39.1012, lon: -74.7183,
      coastFacingDirection: "E", srfZone: null, linkedDeviceId: null
    }
  }));
  await page.route("**/keychainScreensProxy**", (route) => route.fulfill({ json: { screens: [] } }));
  await page.route("**/api.tidesandcurrents.noaa.gov/**", (route) => route.fulfill({ json: { predictions: buildTidePredictions(now) } }));
  await page.route("**/api.open-meteo.com/**", (route) => route.fulfill({ json: { hourly: buildWeatherHourly(now - 36 * 3600e3, 36 + 72, rainWindowMs) } }));
  await page.route("**/marine-api.open-meteo.com/**", (route) => route.fulfill({ json: { hourly: buildMarineHourly(now - 36 * 3600e3, 36 + 72) } }));
  await page.route("**/unpkg.com/**", (route) => route.abort());
  await page.route("**/api.weather.gov/**", (route) => route.abort());
  await page.route("**/coastlineProxy**", (route) => route.abort());
  // Beach Day's own cache read -- gated on srfZone being on file (ours
  // is null, so renderBeachDayPanel should already skip it), but mocked
  // anyway as a clean, fast 404 so a gating bug degrades quietly instead
  // of this test reaching real Firebase Storage through the sandbox's
  // restricted egress.
  await page.route("**/firebasestorage.googleapis.com/**", (route) => route.fulfill({ status: 404, body: "not found" }));
}

async function run() {
  const stubbedDir = buildStubbedDir();
  const { server, port } = await serveDir(stubbedDir);
  const browser = await chromium.launch();
  const screenshotDir = fs.mkdtempSync(path.join(os.tmpdir(), "live-ocean-shots-"));
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 1400 } });
    const consoleErrors = [];
    page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
    page.on("pageerror", (err) => { failures++; console.error("FAIL: page error: " + err.message); });

    const now = Date.now();
    await withStubbedRoutes(page, now, false);
    await page.goto("http://127.0.0.1:" + port + "/t/A7K2WQ9MLPX3RT6YHZC2", { waitUntil: "load", timeout: 30000 });

    await page.waitForSelector("#oceanBody:not(.hidden)", { timeout: 20000 });
    assert(true, "Live Ocean panel renders with real (stubbed) data and no page error");

    const whenNow = await page.locator("#oceanWhen").textContent();
    assert(whenNow === "NOW", "when-label starts at NOW, got: \"" + whenNow + "\"");

    // The panel is one of several full-screen scroll-snap sections --
    // off-screen (below the viewport) until scrolled to, same as a real
    // visitor swiping down to it, and Playwright's mouse coordinates are
    // real viewport coordinates, so the drag below needs this first.
    await page.locator("#liveOceanPanel").scrollIntoViewIfNeeded();
    const heightBefore = await page.locator("#liveOceanPanel").evaluate((el) => el.getBoundingClientRect().height);

    // ---- drag to a known daytime hour (tomorrow noon-ish) ----
    const stripBox = await page.locator("#oceanStrip").boundingBox();
    await page.mouse.move(stripBox.x + stripBox.width * 0.5, stripBox.y + stripBox.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(stripBox.x + stripBox.width * 0.9, stripBox.y + stripBox.height * 0.5, { steps: 5 });
    await page.mouse.up();
    const whenAfterDrag = await page.locator("#oceanWhen").textContent();
    assert(/TOMORROW/.test(whenAfterDrag), "dragging the strip toward the right edge reaches a TOMORROW hour, got: \"" + whenAfterDrag + "\"");
    const heightAfterDrag = await page.locator("#liveOceanPanel").evaluate((el) => el.getBoundingClientRect().height);
    assert(heightAfterDrag === heightBefore, "card height is unchanged after scrubbing (no layout shift)");

    // ---- a known dark hour (local midnight, 12 ArrowRight taps from
    // NOW is unreliable across test run times, so jump via the test
    // hook's state reference instead -- still exercises the exact same
    // draw() path keyboard/drag use, just without depending on
    // wall-clock timing). ----
    await page.evaluate(() => {
      const st = window.__oceanTest.getState();
      st.T = 2; // 2am today -- reliably dark for this test's lat/lon
      window.__oceanTest.draw(st.T, 0);
    });
    const whenFill = await page.locator("#oceanWhen").getAttribute("fill");
    const surferOpacity = await page.locator("#oceanSurfer").evaluate((el) => el.style.opacity);
    assert(whenFill === "#FFFFFF", "at a night hour the when-label is white, got: " + whenFill);
    assert(surferOpacity === "0", "the surfer is hidden at night, got opacity " + surferOpacity);

    // ---- moon phase sanity: a fixed date/location should match the
    // real `suncalc` npm package (already a functions/ dependency --
    // see functions/lib/astro.js) run independently in Node for the
    // same instant: getMoonIllumination (suncalc doesn't take lat/lon
    // for illumination, only position/rise-set) gives fraction=0.4479,
    // phase=0.7666 for 2026-12-01T18:00:00Z, which astro.js's own
    // moonPhaseName buckets (reused verbatim as OCEAN_MOON_PHASE_NAMES)
    // call "Last Quarter". ----
    const phaseInfo = await page.evaluate(() => {
      const d = new Date('2026-12-01T18:00:00Z');
      const illum = window.__oceanTest.moonIllumination(d, 39.2776, -74.5746);
      return { name: window.__oceanTest.moonPhaseName(illum.phase), pct: Math.round(illum.fraction * 100) };
    });
    assert(phaseInfo.name === "Last Quarter", "moon phase name for 2026-12-01 matches the real suncalc package, got: " + phaseInfo.name);
    assert(Math.abs(phaseInfo.pct - 45) <= 6, "moon illumination % for 2026-12-01 is close to suncalc's 45%, got: " + phaseInfo.pct);

    await page.screenshot({ path: path.join(screenshotDir, "now.png") });

    // ---- rainy hour, via a fresh page load with a wetter forecast ----
    const page2 = await browser.newPage({ viewport: { width: 390, height: 1400 } });
    page2.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
    page2.on("pageerror", (err) => { failures++; console.error("FAIL: page2 error: " + err.message); });
    await withStubbedRoutes(page2, now, true);
    await page2.goto("http://127.0.0.1:" + port + "/t/A7K2WQ9MLPX3RT6YHZC2", { waitUntil: "load", timeout: 30000 });
    await page2.waitForSelector("#oceanBody:not(.hidden)", { timeout: 20000 });
    await page2.locator("#liveOceanPanel").scrollIntoViewIfNeeded();
    await page2.evaluate(() => { const st = window.__oceanTest.getState(); st.T = 32; window.__oceanTest.draw(st.T, 0); }); // inside the rainy window (see rainWindowMs)
    const cond = await page2.locator("#oceanCond").textContent();
    assert(/RAIN/.test(cond), "a rainy hour shows a rain condition, got: \"" + cond + "\"");
    await page2.screenshot({ path: path.join(screenshotDir, "rainy-hour.png") });
    await page2.evaluate(() => { const st = window.__oceanTest.getState(); st.T = 36; window.__oceanTest.draw(st.T, 0); }); // tomorrow ~noon
    await page2.screenshot({ path: path.join(screenshotDir, "tomorrow-noon.png") });
    await page2.evaluate(() => { const st = window.__oceanTest.getState(); st.T = 2; window.__oceanTest.draw(st.T, 0); });
    await page2.screenshot({ path: path.join(screenshotDir, "tonight.png") });
    await page2.close();

    // Two kinds of console error are EXPECTED here, not bugs: ERR_FAILED
    // (this test deliberately aborts the Leaflet CDN, see
    // withStubbedRoutes, so the Radar panel's map fails fast instead of
    // reaching the real network) and a 404 on firebasestorage.googleapis.com
    // (the deliberately-missing Beach Day cache entry, same route). Any
    // OTHER console error is a real problem.
    const realErrors = consoleErrors.filter((t) => !/ERR_FAILED/.test(t) && !/responded with a status of 404/.test(t));
    assert(realErrors.length === 0, "no unexpected console errors" + (realErrors.length ? (": " + realErrors.join(" | ")) : ""));

    console.log("\nScreenshots saved to " + screenshotDir);
    console.log(failures === 0 ? "All checks passed." : failures + " check(s) FAILED.");
  } finally {
    await browser.close();
    server.close();
  }
  return screenshotDir;
}

run().then((dir) => { if (failures === 0) console.log(dir); process.exit(failures === 0 ? 0 : 1); }).catch((err) => {
  console.error(err);
  process.exit(1);
});
