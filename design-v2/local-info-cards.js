// ================= Local Info cards =================
// Shared between design-v2/local-info-gallery.html (draw.html's own
// "Browse Local Info options" entry point) and design-v2/app.js (the
// main Swap gallery's "Local" filter, which shows these cards inline
// instead of sending you to a separate page). This is a deliberate
// exception to this codebase's usual "duplicate everything per file, no
// shared modules" convention -- these two surfaces now show the exact
// same cards, so one source of truth for their visuals/descriptions
// avoids the two drifting apart. Drawing/fetching logic itself still
// stays a hand-copy of the server's own functions/lib/*.js (see each
// section's own comment below) -- only the client-side duplication
// between THESE TWO PAGES is consolidated here.
//
// Every fetch*CardDataClient function takes an already-resolved
// `location` (or null) as a parameter instead of resolving it itself --
// callers resolve it ONCE (via their own resolveTideLocation, or
// app.js's state.location, already resolved at boot()) and pass the
// same value to every card instead of each one re-resolving it.

export const CANVAS_WIDTH = 792;
export const CANVAS_HEIGHT = 272;
export const BANNER_HEIGHT = 48;

export function blankCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  return c;
}

// Same dynamicMeta shape draw.html's own loadLocalInfoLayer builds for
// a "localInfo" layer. x/y/size/fontKey/outline/inverted are vestigial
// for these full-card types -- functions/lib/dynamic.js's
// compositeAndPack only ever reads meta.inverted for them -- kept only
// so every dynamicMeta object has the same shape.
export function buildLocalInfoMeta(subType, location) {
  const hasLocation = location && typeof location.lat === "number" && typeof location.lon === "number";
  return {
    type: subType,
    lat: hasLocation ? location.lat : null,
    lon: hasLocation ? location.lon : null,
    stationId: hasLocation ? (location.stationId || null) : null,
    townName: hasLocation ? (location.name || null) : null,
    srfZone: hasLocation ? (location.srfZone || null) : null,
    srfOffice: hasLocation ? (location.srfOffice || null) : null,
    srfProductPrefix: hasLocation ? (location.srfProductPrefix || null) : null,
    coastFacingDirection: hasLocation ? (location.coastFacingDirection || null) : null,
    x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2, size: 64, fontKey: "serif", outline: false, inverted: false
  };
}

export function drawLoadingCard(ctx, message) {
  const w = CANVAS_WIDTH, h = CANVAS_HEIGHT;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, BANNER_HEIGHT);
  ctx.fillStyle = "#444";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "16px Georgia, serif";
  ctx.fillText(message, w / 2, h / 2 + BANNER_HEIGHT / 2);
}

export function fitBannerFontSize(ctx, text, maxWidth, family, maxSize, minSize) {
  for (let size = maxSize; size > minSize; size--) {
    ctx.font = size + "px " + family;
    if (ctx.measureText(text).width <= maxWidth) return size;
  }
  ctx.font = minSize + "px " + family;
  return minSize;
}

function flagPennantPathClient(ctx, x, y, w, h) {
  const notch = w * 0.24;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w - notch, y + h / 2);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

const LOCAL_INFO_FLAG_PATTERNS = { GREEN: "dots", YELLOW: "lines", RED: "solid", "DOUBLE RED": "solid2", PURPLE: "cross" };

function drawFlagIconClient(ctx, x, y, w, h, pattern) {
  ctx.strokeStyle = "#000";
  ctx.fillStyle = "#000";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y - 6);
  ctx.lineTo(x, y + h + 6);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - 9, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  flagPennantPathClient(ctx, x, y, w, h);
  ctx.clip();
  ctx.fillStyle = "#fff";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#000";
  ctx.strokeStyle = "#000";
  if (pattern === "solid" || pattern === "solid2") {
    ctx.fillRect(x, y, w, h);
  } else if (pattern === "dots") {
    for (let yy = y + 4; yy < y + h; yy += 8) {
      for (let xx = x + 4; xx < x + w; xx += 8) {
        ctx.beginPath();
        ctx.arc(xx, yy, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === "lines") {
    ctx.lineWidth = 2;
    for (let yy = y + 4; yy < y + h; yy += 6) {
      ctx.beginPath();
      ctx.moveTo(x, yy);
      ctx.lineTo(x + w, yy);
      ctx.stroke();
    }
  } else if (pattern === "cross") {
    ctx.lineWidth = 1.6;
    for (let d = -h; d < w + h; d += 7) {
      ctx.beginPath();
      ctx.moveTo(x + d, y);
      ctx.lineTo(x + d - h, y + h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + w - d, y);
      ctx.lineTo(x + w - d + h, y + h);
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.lineWidth = 3;
  ctx.strokeStyle = "#000";
  flagPennantPathClient(ctx, x, y, w, h);
  ctx.stroke();
}

function beachFlagBannerTitleClient(flags) {
  if (!flags.length) return "BEACH FLAGS";
  return flags.map((f) => f.color).join(" + ");
}

// Same shrink-to-fit as fitBannerFontSize, but measures WITH a
// font-weight prefix included -- fitBannerFontSize alone can't do this,
// and a bold face measures wider than the regular weight it'd otherwise
// be sized against, so sizing with one weight and drawing with another
// risks overflowing past maxWidth. Mirrors fitWeightedFontSize in
// functions/lib/beachflag.js exactly.
function fitWeightedBannerFontSize(ctx, text, maxWidth, family, weight, maxSize, minSize) {
  for (let size = maxSize; size > minSize; size--) {
    ctx.font = weight + " " + size + "px " + family;
    if (ctx.measureText(text).width <= maxWidth) return size;
  }
  ctx.font = weight + " " + minSize + "px " + family;
  return minSize;
}

// Shrinking the font only goes so far -- both fit*FontSize helpers stop
// at a floor, so a genuinely long string can still be wider than
// maxWidth even at the smallest allowed size. Call this AFTER settling
// on a final font (ctx.font already set) to clip with an ellipsis
// instead of letting it run off the edge of the card. Mirrors
// truncateToFit in functions/lib/beachflag.js exactly.
function truncateToFitClient(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let truncated = text;
  while (truncated.length > 1 && ctx.measureText(truncated.trim() + "…").width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return truncated.trim() + "…";
}

function drawBeachFlagCardClient(ctx, data) {
  const w = CANVAS_WIDTH, h = CANVAS_HEIGHT;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const bannerTitle = beachFlagBannerTitleClient(data.flags);
  const bannerSize = fitBannerFontSize(ctx, bannerTitle, w - 40, "'Bungee', sans-serif", 30, 20);
  ctx.font = bannerSize + "px 'Bungee', sans-serif";
  ctx.fillText(bannerTitle, w / 2, BANNER_HEIGHT / 2 + Math.round(bannerSize * 0.35));

  // Bigger icons than the first cut (88x64, was 70x50) -- this card reads
  // at a glance from across a room, so both the icon and every label on
  // it (except the small "Updated ..." timestamp, which nobody needs to
  // read from a distance) should be as large as the layout can fit.
  const iconY = BANNER_HEIGHT + 36;
  const iconW = 88, iconH = 64;
  const doubleStackGap = 4;
  const iconMaxWidth = 264;
  let iconX = 56;
  let maxIconBottomY = 0;
  const flags = data.flags.length ? data.flags : [{ color: "GREEN", label: "No current advisory" }];
  flags.forEach((f) => {
    const pattern = LOCAL_INFO_FLAG_PATTERNS[f.color] || "dots";
    let bottomY;
    if (f.color === "DOUBLE RED") {
      // Shorter than a single flag's iconH (64) -- two full-height
      // pennants stacked on one pole would leave no room below for the
      // caption + rip risk line within the card's fixed height, so this
      // pair is drawn a little more compact than a lone flag is.
      const stackH = 52;
      drawFlagIconClient(ctx, iconX, iconY, iconW, stackH, pattern);
      drawFlagIconClient(ctx, iconX, iconY + stackH + doubleStackGap, iconW, stackH, pattern);
      bottomY = iconY + stackH * 2 + doubleStackGap;
    } else {
      drawFlagIconClient(ctx, iconX, iconY, iconW, iconH, pattern);
      bottomY = iconY + iconH;
    }
    ctx.textAlign = "center";
    ctx.fillStyle = "#000";
    ctx.font = "600 18px Georgia, serif";
    ctx.fillText(f.color, iconX + iconW / 2, bottomY + 24);
    maxIconBottomY = Math.max(maxIconBottomY, bottomY);
    iconX += 150;
  });

  // Rip current risk sits under the flags themselves, not buried in the
  // stats line with surf height/water temp -- it's a hazard reading, not
  // a nice-to-have stat, so it gets equal billing with the flag icons it
  // describes.
  if (data.ripRisk) {
    const ripText = "RIP RISK: " + data.ripRisk;
    ctx.textAlign = "left";
    ctx.fillStyle = "#000";
    fitWeightedBannerFontSize(ctx, ripText, iconMaxWidth, "Georgia, serif", "700", 24, 18);
    ctx.fillText(ripText, 56, maxIconBottomY + 58);
  }

  const textX = 340;
  const textMaxWidth = w - textX - 32;
  let y = BANNER_HEIGHT + 46;
  ctx.textAlign = "left";
  ctx.fillStyle = "#000";

  // Town name, when the device has a saved location. A device's town
  // nickname is normally short, but shrink-to-fit (and, in the rare
  // case that's still not enough, truncateToFitClient) anyway rather
  // than trust it never runs long -- it's the customer's own free
  // text, unlike every other label on this card.
  if (data.townName) {
    let townText = data.townName.toUpperCase();
    const townSize = fitWeightedBannerFontSize(ctx, townText, textMaxWidth, "Georgia, serif", "600", 28, 20);
    townText = truncateToFitClient(ctx, townText, textMaxWidth);
    ctx.fillStyle = "#444";
    ctx.fillText(townText, textX, y);
    ctx.fillStyle = "#000";
    y += townSize + 22;
  }

  // primaryLabel/secondary labels come from 30a.com's scraped page, not
  // this app's own fixed strings -- shrink-to-fit like townName above,
  // and same truncateToFitClient safety net for the rare label too long
  // to fit even at the smallest allowed size.
  let primaryLabel = flags[0].label.toUpperCase();
  const labelSize = fitBannerFontSize(ctx, primaryLabel, textMaxWidth, "'Bungee', sans-serif", 34, 22);
  ctx.font = labelSize + "px 'Bungee', sans-serif";
  primaryLabel = truncateToFitClient(ctx, primaryLabel, textMaxWidth);
  ctx.fillText(primaryLabel, textX, y);
  y += labelSize + 20;

  // Secondary flag labels and the surf/water stat line both aim for
  // roughly the same size as the primary hazard label above (the "nice
  // size" this card is built around) -- just not drawn with the heavy
  // Bungee display weight, so the primary label still reads as the one
  // headline.
  ctx.font = "30px Georgia, serif";
  for (const f of flags.slice(1)) {
    ctx.fillText(truncateToFitClient(ctx, f.label, textMaxWidth), textX, y);
    y += 36;
  }

  const statParts = [];
  if (data.swellHeightFt != null) statParts.push("Surf " + data.swellHeightFt + " ft");
  if (data.waterTempF != null) statParts.push("Water " + data.waterTempF + "°F");
  if (statParts.length) {
    const statText = statParts.join("   ·   ");
    fitWeightedBannerFontSize(ctx, statText, textMaxWidth, "Georgia, serif", "600", 28, 20);
    ctx.fillText(statText, textX, h - 24);
  }

  if (data.lastRefreshedText) {
    ctx.textAlign = "right";
    ctx.font = "11px Georgia, serif";
    ctx.fillStyle = "#444";
    ctx.fillText("Updated " + data.lastRefreshedText, w - 24, h - 10);
  }
}

const BEACH_FLAG_PROXY_BASE = "https://us-central1-waveclock.cloudfunctions.net/beachFlagProxy";

async function fetchBeachFlagCardDataClient(location) {
  const hasLocation = location && typeof location.lat === "number" && typeof location.lon === "number" && location.stationId;
  const query = new URLSearchParams();
  if (hasLocation) {
    query.set("lat", String(location.lat));
    query.set("lon", String(location.lon));
    query.set("stationId", String(location.stationId));
    if (location.name) query.set("townName", location.name);
  }
  const qs = query.toString();
  const resp = await fetch(BEACH_FLAG_PROXY_BASE + (qs ? "?" + qs : ""));
  const data = await resp.json();
  if (!resp.ok) throw new Error((data && data.error) || ("Beach flag fetch failed: " + resp.status));
  return data;
}

// Mirrors drawMusicCard/fetchMusicEventsCardData in
// functions/lib/liveMusic.js exactly -- see that file's own header
// comment for the customer-provided Beach API this pulls from. If one
// changes, the other must too.
// Row geometry mirrors liveMusic.js's MAX_ROWS/ROW_START_Y/ROW_LAST_Y/
// ROW_STEP/FOOTER_Y exactly -- see that file's own comment for why the
// last row ends at h-24 (the same baseline Beach Flags' stat line uses
// right above the "Updated ..." timestamp) and why overflow shares the
// bottom footer row with the timestamp instead of costing a 7th row.
const MUSIC_MAX_ROWS = 6;
const MUSIC_ROW_START_Y = BANNER_HEIGHT + 28;

function drawMusicCardClient(ctx, data) {
  const page = data.page === 1 ? 1 : 0;
  const w = CANVAS_WIDTH, h = CANVAS_HEIGHT;
  const rowLastY = h - 24;
  const rowStep = Math.round((rowLastY - MUSIC_ROW_START_Y) / (MUSIC_MAX_ROWS - 1));
  const footerY = h - 10;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const bannerTitle = page === 1 ? "MORE LIVE MUSIC TODAY" : "LIVE MUSIC TODAY";
  const bannerSize = fitBannerFontSize(ctx, bannerTitle, w - 40, "'Bungee', sans-serif", 30, 20);
  ctx.font = bannerSize + "px 'Bungee', sans-serif";
  // Nudged up from the plain vertical center (0.35 -> 0.30) -- tucks
  // the banner text toward the top of its bar rather than dead center.
  ctx.fillText(bannerTitle, w / 2, BANNER_HEIGHT / 2 + Math.round(bannerSize * 0.30));

  if (!data.events.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#000";
    ctx.font = "26px Georgia, serif";
    const message = page === 1 ? "No more shows scheduled today" : "No live music scheduled today";
    ctx.fillText(message, w / 2, BANNER_HEIGHT + (h - BANNER_HEIGHT) / 2 + 8);
    return;
  }

  const leftX = 40;
  const timeColWidth = 168;
  const detailX = leftX + timeColWidth;
  const detailMaxWidth = w - detailX - 32;

  const shown = data.events.slice(0, MUSIC_MAX_ROWS);
  // page*MUSIC_MAX_ROWS events were already accounted for on earlier
  // pages -- moreCount is what's left beyond THIS page's own shown rows.
  const moreCount = Math.max(0, data.totalToday - (page * MUSIC_MAX_ROWS + shown.length));

  let y = MUSIC_ROW_START_Y;
  shown.forEach((event) => {
    ctx.textAlign = "left";
    ctx.fillStyle = "#000";
    ctx.font = "600 22px Georgia, serif";
    if (event.range) ctx.fillText(event.range, leftX, y);

    const detailParts = [];
    if (event.venue) detailParts.push(event.venue.toUpperCase());
    if (event.act) detailParts.push(event.act);
    const detailText = detailParts.join(" — ");
    if (detailText) {
      ctx.font = "22px Georgia, serif";
      ctx.fillText(truncateToFitClient(ctx, detailText, detailMaxWidth), detailX, y);
    }
    y += rowStep;
  });

  if (moreCount > 0) {
    ctx.textAlign = "left";
    ctx.fillStyle = "#444";
    ctx.font = "14px Georgia, serif";
    ctx.fillText("+ " + moreCount + " more today", leftX, footerY);
  }

  if (data.generatedAtLabel) {
    ctx.textAlign = "right";
    ctx.font = "11px Georgia, serif";
    ctx.fillStyle = "#444";
    const label = "Updated " + data.generatedAtLabel + (data.stale ? " (may be delayed)" : "");
    ctx.fillText(label, w - 24, footerY);
  }
}

const LIVE_MUSIC_PROXY_BASE = "https://us-central1-waveclock.cloudfunctions.net/liveMusicProxy";

async function fetchMusicEventsCardDataClient(page) {
  const qs = page === 1 ? "?page=1" : "";
  const resp = await fetch(LIVE_MUSIC_PROXY_BASE + qs);
  const data = await resp.json();
  if (!resp.ok) throw new Error((data && data.error) || ("Live music fetch failed: " + resp.status));
  return data;
}

// ================= Hurricane Tracker =================
// Mirrors functions/lib/hurricaneTracker.js's drawHurricaneTrackerCard
// exactly -- see that file's own header comment for the NHC data source
// and the coastline-approximation caveat.
const HURRICANE_TRACKER_PROXY_BASE = "https://us-central1-waveclock.cloudfunctions.net/hurricaneTrackerProxy";
const HURRICANE_PANEL_GAP = 8;
const HURRICANE_PANEL_RADIUS = 18;
const HURRICANE_BANNER_HEIGHT = 40;

// No device-specific location at all in the common case (this card is
// reached without a device location just as often as with one) --
// falls back to a real 30A, FL coordinate so the preview still shows a
// real nearby-or-not storm check instead of an empty, useless state.
// This is only a PREVIEW fallback -- the card itself works for a
// device's location anywhere, it's not geo-locked to 30A.
const HURRICANE_FALLBACK_LOCATION = { lat: 30.28, lon: -86.0, name: "30A, FL" };

async function fetchHurricaneTrackerCardDataClient(location) {
  const hasLocation = location && typeof location.lat === "number" && typeof location.lon === "number";
  const useLocation = hasLocation ? location : HURRICANE_FALLBACK_LOCATION;
  const url = HURRICANE_TRACKER_PROXY_BASE + "?lat=" + encodeURIComponent(useLocation.lat) + "&lon=" + encodeURIComponent(useLocation.lon)
    + (useLocation.name ? "&townName=" + encodeURIComponent(useLocation.name) : "");
  const resp = await fetch(url);
  const raw = await resp.json();
  if (!resp.ok) throw new Error((raw && raw.error) || ("Hurricane tracker fetch failed: " + resp.status));
  return Object.assign({ townLat: useLocation.lat, townLon: useLocation.lon }, raw);
}

// ================= Street Water =================
// Direct port of drawStreetWaterCard in functions/lib/streetWater.js.
// Uses the self-hosted "WC Beach Day FreeSans" font Beach Day also
// loads (see each page's own @font-face) -- the server renders with
// that exact family too, so no separate font asset is needed here.
const STREET_WATER_PROXY_BASE = "https://us-central1-waveclock.cloudfunctions.net/streetWaterProxy";
// Ocean City, NJ is this feature's flagship town (the most-represented
// one in functions/lib/streetWater.js's STREET_WATER_TOWNS) -- used as
// the no-saved-location PREVIEW fallback so the preview shows a real
// card instead of an empty one, same idea as Hurricane Tracker's 30A,
// FL fallback above. The card itself isn't geo-locked to this town.
const STREET_WATER_FALLBACK_LOCATION = { lat: 39.2776, lon: -74.5746 };

async function fetchStreetWaterCardDataClient(location) {
  const hasLocation = location && typeof location.lat === "number" && typeof location.lon === "number";
  const useLocation = hasLocation ? location : STREET_WATER_FALLBACK_LOCATION;
  const url = STREET_WATER_PROXY_BASE + "?lat=" + encodeURIComponent(useLocation.lat) + "&lon=" + encodeURIComponent(useLocation.lon);
  const resp = await fetch(url);
  const raw = await resp.json();
  if (!resp.ok) throw new Error((raw && raw.error) || ("Street Water fetch failed: " + resp.status));
  return raw; // null ("not available here") is itself a valid, expected response -- not an error.
}

const SW_FONT_FAMILY = "WC Beach Day FreeSans";
const SW_CHART_X0 = 293, SW_CHART_X1 = 776;

function swFont(ctx, px) { ctx.font = px + 'px "' + SW_FONT_FAMILY + '"'; }
function swText(ctx, text, x, y, px, align) {
  swFont(ctx, px);
  ctx.textAlign = align || "left";
  ctx.fillText(text, x, y);
}
function swKnockout(ctx, centerX, baselineY, text, px) {
  swFont(ctx, px);
  const w = ctx.measureText(text).width;
  ctx.fillStyle = "#fff";
  ctx.fillRect(centerX - w / 2 - 3, baselineY - px * 0.8 - 3, w + 6, px * 0.8 + px * 0.25 + 6);
  ctx.fillStyle = "#000";
}
function swChartX(h) { return SW_CHART_X0 + h * 20.125; }
function swChartY(ft, ymin, ymax) {
  const y = 215 - ((ft - ymin) / (ymax - ymin)) * 167;
  return Math.max(48, Math.min(215, y));
}
function swDashedHLine(ctx, x0, x1, y, lineWidth, onPx, offPx) {
  ctx.strokeStyle = "#000";
  ctx.lineWidth = lineWidth;
  for (let x = x0; x < x1; x += onPx + offPx) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(Math.min(x + onPx, x1), y);
    ctx.stroke();
  }
}
function swSeriesAt(seriesFt, h) {
  const idx = h / 0.25;
  const i0 = Math.max(0, Math.min(seriesFt.length - 1, Math.floor(idx)));
  const i1 = Math.min(seriesFt.length - 1, i0 + 1);
  const a = seriesFt[i0], b = seriesFt[i1];
  if (!Number.isFinite(a)) return b;
  if (!Number.isFinite(b)) return a;
  const frac = idx - i0;
  return a + (b - a) * frac;
}
function swDrawWindIcon(ctx, x, y, size) {
  ctx.save();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = size * 0.08;
  ctx.lineCap = "round";
  const lines = [[0.27, [0.65, 1]], [0.5, [0.85, 1]], [0.73, [0.45, 1]]];
  for (const [fy, fx] of lines) {
    ctx.beginPath();
    ctx.moveTo(x + fx[0] * size, y + fy * size);
    ctx.lineTo(x + fx[1] * size, y + fy * size);
    ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(x + 0.73 * size, y + 0.22 * size, size * 0.12, Math.PI * 0.2, Math.PI * 1.9); ctx.stroke();
  ctx.beginPath(); ctx.arc(x + 0.93 * size, y + 0.58 * size, size * 0.12, Math.PI * 0.2, Math.PI * 1.9); ctx.stroke();
  ctx.restore();
}
function swDrawRainIcon(ctx, x, y, size) {
  ctx.save();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = size * 0.08;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(x + 0.35 * size, y + 0.42 * size, size * 0.22, Math.PI * 0.5, Math.PI * 1.55);
  ctx.arc(x + 0.58 * size, y + 0.3 * size, size * 0.26, Math.PI * 1.05, Math.PI * 1.95);
  ctx.lineTo(x + 0.82 * size, y + 0.42 * size);
  ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + 0.3 * size, y + 0.62 * size); ctx.lineTo(x + 0.22 * size, y + 0.88 * size); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + 0.5 * size, y + 0.62 * size); ctx.lineTo(x + 0.42 * size, y + 0.88 * size); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + 0.7 * size, y + 0.62 * size); ctx.lineTo(x + 0.62 * size, y + 0.88 * size); ctx.stroke();
  ctx.restore();
}
function swDrawAlertIcon(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2 + size * 0.08);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = size * 0.11;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.42); ctx.lineTo(size * 0.46, size * 0.38); ctx.lineTo(-size * 0.46, size * 0.38); ctx.closePath();
  ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -size * 0.1); ctx.lineTo(0, size * 0.12); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, size * 0.26, size * 0.045, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill();
  ctx.restore();
}
function swDrawHeader(ctx, data) {
  if (data.alert && data.alert.active) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CANVAS_WIDTH, 34);
    swDrawAlertIcon(ctx, 12, 6, 22);
    ctx.fillStyle = "#fff";
    swText(ctx, data.alert.header, 42, 24, 20, "left");
    if (data.alert.ends_label) swText(ctx, data.alert.ends_label, 780, 23, 16, "right");
  } else {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, CANVAS_WIDTH, 34);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 32, CANVAS_WIDTH, 2);
    swText(ctx, "STREET WATER · NEXT 24 H", 12, 24, 20, "left");
    swText(ctx, "No flood alerts", 780, 23, 16, "right");
  }
}
function swDrawFooter(ctx, data, now) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 246, CANVAS_WIDTH, 2);

  const staleMinutes = (now.getTime() - new Date(data.generated_utc).getTime()) / 60000;
  const stale = staleMinutes > data.stale_after_min;
  const staleLabel = stale ? "DATA " + Math.round(staleMinutes / 60) + " H OLD" : null;

  swFont(ctx, 14);
  const rightTextWidth = ctx.measureText(stale ? staleLabel : "Updated " + data.updated_label).width;

  // Only append the gauge's datum ("MLLW") if it fits without
  // crowding the right-side text/badge -- never resize/rearrange the
  // footer to make room for it.
  let leftText = (data.now && data.now.label) || "";
  if (leftText && data.displayDatum) {
    const withNote = leftText + " (" + data.displayDatum + ")";
    const available = 780 - rightTextWidth - 24 - 12;
    if (ctx.measureText(withNote).width <= available) leftText = withNote;
  }
  if (leftText) swText(ctx, leftText, 12, 265, 14, "left");

  if (stale) {
    const w = ctx.measureText(staleLabel).width;
    ctx.fillStyle = "#000";
    ctx.fillRect(780 - w - 10, 250, w + 10, 19);
    ctx.fillStyle = "#fff";
    swText(ctx, staleLabel, 775, 265, 14, "right");
  } else {
    ctx.fillStyle = "#000";
    swText(ctx, "Updated " + data.updated_label, 780, 265, 14, "right");
  }
}
function swDrawLeftPanel(ctx, data) {
  ctx.fillStyle = "#000";
  ctx.fillRect(248, 34, 2, 211);
  const headline = (data.peaks || [])[data.headline_peak_index];
  if (headline) {
    swText(ctx, headline.label, 12, 57, 14, "left");
    swFont(ctx, 58);
    const ftStr = headline.ft.toFixed(1);
    ctx.textAlign = "left";
    ctx.fillStyle = "#000";
    ctx.fillText(ftStr, 12, 110);
    const ftStrWidth = ctx.measureText(ftStr).width;
    swText(ctx, "ft", 12 + ftStrWidth, 113, 20, "left");
    swFont(ctx, 20);
    const unitWidth = ctx.measureText("ft").width;
    const badgeLeft = 12 + ftStrWidth + unitWidth + 8;
    const byCategory = { major: "MAJOR", moderate: "MOD", minor: "MINOR" };
    const badgeText = byCategory[headline.category] || "OK";
    swFont(ctx, 20);
    const textW = ctx.measureText(badgeText).width;
    const boxW = textW + 14;
    ctx.fillStyle = headline.category === "none" ? "#fff" : "#000";
    ctx.fillRect(badgeLeft, 79, boxW, 29);
    if (headline.category === "none") {
      ctx.strokeStyle = "#000"; ctx.lineWidth = 2; ctx.strokeRect(badgeLeft + 1, 80, boxW - 2, 27);
    }
    ctx.fillStyle = headline.category === "none" ? "#000" : "#fff";
    swText(ctx, badgeText, badgeLeft + boxW / 2, 101, 20, "center");
  }
  ctx.fillStyle = "#000";
  ctx.fillRect(12, 136, 223, 2);
  swDrawWindIcon(ctx, 12, 152, 30);
  swText(ctx, "GUSTS", 50, 158, 14, "left");
  if (data.weather && data.weather.gust_mph != null) swText(ctx, data.weather.gust_mph + " mph", 50, 183, 28, "left");
  swDrawRainIcon(ctx, 12, 203, 30);
  if (data.weather) {
    swText(ctx, data.weather.rain_label, 50, 209, 14, "left");
    swText(ctx, data.weather.rain_value, 50, 234, 28, "left");
  }
}
function swDrawChart(ctx, data) {
  const [ymin, ymax] = data.y_range_ft;
  const seriesFt = data.series.ft;
  const thresholds = data.thresholds_ft;
  for (let x = SW_CHART_X0; x <= SW_CHART_X1; x++) {
    const h = (x - SW_CHART_X0) / 20.125;
    const ft = swSeriesAt(seriesFt, h);
    if (!Number.isFinite(ft) || ft <= thresholds.minor) continue;
    const yTop = Math.ceil(swChartY(ft, ymin, ymax));
    const yBottom = Math.floor(swChartY(thresholds.minor, ymin, ymax));
    ctx.fillStyle = "#000";
    for (let y = yTop; y <= yBottom; y++) if ((x + y) % 6 < 3) ctx.fillRect(x, y, 1, 1);
  }
  const thresholdEntries = [["MINOR", thresholds.minor], ["MOD", thresholds.moderate], ["MAJOR", thresholds.major]];
  const ys = {};
  for (const entry of thresholdEntries) ys[entry[1]] = swChartY(entry[1], ymin, ymax);
  for (const entry of thresholdEntries) {
    const label = entry[0], v = entry[1];
    if (v < ymin || v > ymax) continue;
    const y = swChartY(v, ymin, ymax);
    swDashedHLine(ctx, SW_CHART_X0, SW_CHART_X1, y, 2, 5, 4);
    if (label === "MOD") {
      const nearMinor = Math.abs(ys[thresholds.minor] - y) < 15;
      const nearMajor = Math.abs(ys[thresholds.major] - y) < 15;
      if (nearMinor || nearMajor) continue;
    }
    ctx.fillStyle = "#000";
    swText(ctx, label, 299, y - 4, 12, "left");
  }
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 4;
  ctx.lineJoin = "round";
  ctx.beginPath();
  seriesFt.forEach((ft, i) => {
    if (!Number.isFinite(ft)) return;
    const x = swChartX(i * 0.25), y = swChartY(ft, ymin, ymax);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.fillStyle = "#000";
  ctx.fillRect(292, 46, 3, 215 - 46);
  ctx.fillRect(SW_CHART_X0, 215, SW_CHART_X1 - SW_CHART_X0, 2);
  swText(ctx, "ft", 287, 47, 12, "right");
  for (const ft of data.y_ticks_ft) {
    const y = swChartY(ft, ymin, ymax);
    if (Math.abs(y - 47) < 12) continue;
    swText(ctx, String(ft), 287, y + 4, 12, "right");
  }
  for (const peak of data.peaks) {
    if (peak.category === "none") continue;
    const x = swChartX(peak.h);
    const y = Math.max(54, swChartY(peak.ft, ymin, ymax) - 10);
    const text = peak.ft.toFixed(1);
    swKnockout(ctx, x, y, text, 17);
    swText(ctx, text, x, y, 17, "center");
  }
  const windows = data.wet_windows || [];
  const kept = [];
  for (const w of windows) {
    const prev = kept[kept.length - 1];
    if (prev && swChartX(w.start_h) - swChartX(prev.end_h) < 60) kept.pop();
    kept.push(w);
  }
  for (const w of kept) {
    const x0 = swChartX(w.start_h), x1 = swChartX(w.end_h);
    ctx.fillStyle = "#000";
    ctx.fillRect(x0, 193, x1 - x0, 2);
    ctx.fillRect(x0 - 1, 189, 2, 10);
    ctx.fillRect(x1 - 1, 189, 2, 10);
    const mid = (x0 + x1) / 2;
    swKnockout(ctx, mid, 210, w.label, 12);
    swText(ctx, w.label, mid, 210, 12, "center");
  }
  for (const xl of data.x_labels) {
    if (xl.h === 0) swText(ctx, xl.t, 297, 236, 14, "left");
    else if (xl.h === 24) swText(ctx, xl.t, 776, 236, 14, "right");
    else swText(ctx, xl.t, swChartX(xl.h), 236, 14, "center");
  }
}
function drawStreetWaterCardClient(ctx, data) {
  const now = new Date();
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  if (!data) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 32, CANVAS_WIDTH, 2);
    swText(ctx, "STREET WATER · NEXT 24 H", 12, 24, 20, "left");
    swText(ctx, "Not available here yet", 780, 23, 16, "right");
    swText(ctx, "Not available for your area yet", CANVAS_WIDTH / 2, 145, 20, "center");
    return;
  }
  swDrawHeader(ctx, data);
  swDrawLeftPanel(ctx, data);
  if (data.seriesUnavailable) {
    ctx.fillStyle = "#000";
    swText(ctx, "Forecast unavailable", (252 + 785) / 2, 145, 14, "center");
    swDrawFooter(ctx, data, now);
    return;
  }
  swDrawChart(ctx, data);
  swDrawFooter(ctx, data, now);
}

// ================= Beach Day =================
// Direct port of drawBeachDayCard in functions/lib/dynamic.js. Uses the
// real icon PNGs and the real FreeSansBold font (self-hosted at
// ../assets/beach-day/, copied from the same files functions/icons/
// and functions/fonts/ bundle server-side) rather than an approximate
// substitute -- Beach Day's whole point is to look like the device's
// own screen, so an approximate font would defeat that even in preview.
const BEACHDAY_FONT = "WC Beach Day FreeSans";
const BEACHDAY_ICON_BASE = "../assets/beach-day/";
const BEACHDAY_ICON_NAMES = [
  "icon_wave", "icon_wave_small", "icon_water", "icon_wind", "icon_air", "icon_air_small",
  "icon_uv", "icon_humidity", "icon_fly",
  "skyIconLarge_sunny", "skyIconLarge_clear", "skyIconLarge_partly_cloudy", "skyIconLarge_cloudy",
  "skyIconLarge_rainy", "skyIconLarge_snowy", "skyIconLarge_thunderstorm"
];
let beachDayIconsPromise = null;
function loadBeachDayIconsClient() {
  if (beachDayIconsPromise) return beachDayIconsPromise;
  beachDayIconsPromise = Promise.all(BEACHDAY_ICON_NAMES.map((name) => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve([name, img]);
    img.onerror = () => resolve([name, null]); // a missing icon degrades to "just don't draw it", not a broken preview
    img.src = BEACHDAY_ICON_BASE + name + ".png";
  }))).then((pairs) => Object.fromEntries(pairs));
  return beachDayIconsPromise;
}
const BEACHDAY_PT_TO_PX = 141 / 72;
const BEACHDAY_F9 = 9 * BEACHDAY_PT_TO_PX, BEACHDAY_F12 = 12 * BEACHDAY_PT_TO_PX, BEACHDAY_F18 = 18 * BEACHDAY_PT_TO_PX, BEACHDAY_F24 = 24 * BEACHDAY_PT_TO_PX;
function beachDaySetFont(ctx, px) { ctx.font = px + 'px "' + BEACHDAY_FONT + '"'; }
function beachDayInkBBox(ctx, s, px) {
  beachDaySetFont(ctx, px);
  const m = ctx.measureText(s);
  return { x0: -m.actualBoundingBoxLeft, y0: -m.actualBoundingBoxAscent, x1: m.actualBoundingBoxRight, y1: m.actualBoundingBoxDescent };
}
function beachDayInkWidth(ctx, s, px) { const b = beachDayInkBBox(ctx, s, px); return b.x1 - b.x0; }
function beachDayPut(ctx, s, x, y, px) { beachDaySetFont(ctx, px); ctx.textAlign = "left"; ctx.fillText(s, x, y); }
function beachDayPutC(ctx, s, cx, y, px) {
  const b = beachDayInkBBox(ctx, s, px);
  const x = cx - Math.floor((b.x1 - b.x0) / 2) - b.x0;
  ctx.textAlign = "left";
  ctx.fillText(s, x, y);
}
function beachDayDegreeRing(ctx, x, y, r) {
  ctx.lineWidth = 1; ctx.strokeStyle = "#000";
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r - 1, 0, Math.PI * 2); ctx.stroke();
}
function beachDayFillTriangle(ctx, a, b, c) {
  ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.closePath(); ctx.fill();
}
const BEACHDAY_COMPASS_DEG = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };
function beachDayDrawWindArrow(ctx, cx, cy, r, compass) {
  const deg = BEACHDAY_COMPASS_DEG[compass] != null ? BEACHDAY_COMPASS_DEG[compass] : 0;
  const rad = (deg * Math.PI) / 180;
  const dx = -Math.sin(rad), dy = Math.cos(rad);
  const px = -dy, py = dx;
  const tip = [cx + Math.trunc(r * dx), cy + Math.trunc(r * dy)];
  const tail = [cx - Math.trunc(r * dx), cy - Math.trunc(r * dy)];
  const hw = r * 0.182;
  const ah = Math.trunc(r * 0.5);
  const shaftEnd = [tip[0] - Math.trunc(ah * 0.6 * dx), tip[1] - Math.trunc(ah * 0.6 * dy)];
  const rnd = (v) => Math.floor(v + 0.5);
  const s1 = [rnd(tail[0] + px * hw), rnd(tail[1] + py * hw)];
  const s2 = [rnd(tail[0] - px * hw), rnd(tail[1] - py * hw)];
  const s3 = [rnd(shaftEnd[0] + px * hw), rnd(shaftEnd[1] + py * hw)];
  const s4 = [rnd(shaftEnd[0] - px * hw), rnd(shaftEnd[1] - py * hw)];
  ctx.fillStyle = "#000";
  beachDayFillTriangle(ctx, s1, s2, s3);
  beachDayFillTriangle(ctx, s2, s3, s4);
  const base = [tip[0] - Math.trunc(ah * dx), tip[1] - Math.trunc(ah * dy)];
  const hh = r * 0.545;
  const h1 = [rnd(base[0] + px * hh), rnd(base[1] + py * hh)];
  const h2 = [rnd(base[0] - px * hh), rnd(base[1] - py * hh)];
  beachDayFillTriangle(ctx, tip, h1, h2);
}
const BEACHDAY_SKY_ICON_BY_WORD = {
  Sunny: "skyIconLarge_sunny", Clear: "skyIconLarge_clear", "Partly Cloudy": "skyIconLarge_partly_cloudy",
  Cloudy: "skyIconLarge_cloudy", Rainy: "skyIconLarge_rainy", Snowy: "skyIconLarge_snowy", Thunderstorm: "skyIconLarge_thunderstorm"
};
function drawBeachDayCardClient(ctx, data) {
  const icons = data.icons || {};
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.fillStyle = "#000"; ctx.textBaseline = "alphabetic";

  beachDayPut(ctx, data.town, 20, 20, BEACHDAY_F12);
  const dayLabel = "BEACH DAY - " + data.weekday.toUpperCase();
  beachDayPut(ctx, dayLabel, 746 - beachDayInkWidth(ctx, dayLabel, BEACHDAY_F12), 20, BEACHDAY_F12);
  if (data.subtitle) {
    const townW = beachDayInkWidth(ctx, data.town, BEACHDAY_F12);
    beachDayPut(ctx, data.subtitle, 20 + townW + 12, 20, BEACHDAY_F9);
  }

  const cond = data.sky_condition;
  const iconName = BEACHDAY_SKY_ICON_BY_WORD[cond] || "skyIconLarge_cloudy";
  if (icons[iconName]) ctx.drawImage(icons[iconName], 396 - 50, 52 - 50);
  let condPx = BEACHDAY_F18;
  if (beachDayInkWidth(ctx, cond, BEACHDAY_F18) > 260) condPx = BEACHDAY_F12;
  const condBBox = beachDayInkBBox(ctx, cond, condPx);
  const condBase = 52 - Math.floor((condBBox.y0 + condBBox.y1) / 2);
  beachDayPut(ctx, cond, 461, condBase, condPx);
  if (data.rain_note) beachDayPut(ctx, data.rain_note, 461, condBase + 18, BEACHDAY_F9);

  beachDayPutC(ctx, "Rip Risk", 90, 50, BEACHDAY_F12);
  beachDayPutC(ctx, data.rip_risk || "--", 90, 90, BEACHDAY_F24);
  if (data.tide_label) {
    beachDayPutC(ctx, data.tide_label, 250, 50, BEACHDAY_F12);
    beachDayPutC(ctx, data.tide_time, 250, 90, BEACHDAY_F24);
    if (data.tide_then) beachDayPutC(ctx, data.tide_then, 250, 108, BEACHDAY_F9);
  }

  const labels = ["WAVE", "WATER", "WIND", "AIR", "UV", "HUMIDITY", "FLY RISK"];
  const values = [data.wave, data.water, data.wind, data.air, data.uv, data.humidity, data.fly_risk];
  const bigIcon = ["icon_wave", "icon_water", null, "icon_air", "icon_uv", "icon_humidity", "icon_fly"];
  const iconSize = [70, 100, null, 70, 100, 100, 100];
  const slotW = Math.floor(752 / 7);
  for (let i = 0; i < 7; i++) {
    const cx = 20 + slotW * i + Math.floor(slotW / 2);
    const val = values[i];
    const tempSlot = (i === 1 || i === 3) && val !== "--";

    let px = BEACHDAY_F24;
    let ringAllow = tempSlot ? 14 : 0;
    if (i !== 6 && beachDayInkWidth(ctx, val, px) + ringAllow > slotW - 10) {
      px = BEACHDAY_F18; ringAllow = tempSlot ? 12 : 0;
      if (beachDayInkWidth(ctx, val, px) + ringAllow > slotW - 10) { px = BEACHDAY_F12; ringAllow = tempSlot ? 10 : 0; }
    }
    const bb = beachDayInkBBox(ctx, val, px);
    const tw = bb.x1 - bb.x0;
    const x = cx - Math.floor((tw + ringAllow) / 2) - bb.x0;
    beachDayPut(ctx, val, x, 145, px);
    if (tempSlot) beachDayDegreeRing(ctx, x + bb.x1 + 7, 145 + bb.y0 + 5, 5);

    if (i === 0) {
      beachDayPutC(ctx, data.wave_quality || "--", cx, 163, BEACHDAY_F9);
      if (icons.icon_wave_small) ctx.drawImage(icons.icon_wave_small, cx - 35, 170);
    } else if (i === 2) {
      beachDayDrawWindArrow(ctx, cx, 154 + 50, 46, data.wind_dir);
    } else if (i === 3) {
      if (data.air_high != null && data.air_low != null) {
        const hi = String(data.air_high), lo = String(data.air_low);
        const ring = 9;
        const hiW = beachDayInkWidth(ctx, hi, BEACHDAY_F9);
        const barW = beachDayInkWidth(ctx, "|", BEACHDAY_F9);
        const loW = beachDayInkWidth(ctx, lo, BEACHDAY_F9);
        const total = hiW + ring + barW + loW + ring;
        let sx = cx - Math.floor(total / 2);
        beachDayPut(ctx, hi, sx, 163, BEACHDAY_F9); sx += hiW;
        beachDayDegreeRing(ctx, sx + 4, 163 - 10, 3); sx += ring;
        beachDayPut(ctx, "|", sx, 163, BEACHDAY_F9); sx += barW;
        beachDayPut(ctx, lo, sx, 163, BEACHDAY_F9); sx += loW;
        beachDayDegreeRing(ctx, sx + 4, 163 - 10, 3);
      }
      if (icons.icon_air_small) ctx.drawImage(icons.icon_air_small, cx - 35, 170);
    } else if (icons[bigIcon[i]]) {
      const s = iconSize[i];
      ctx.drawImage(icons[bigIcon[i]], cx - s / 2, 154, s, s);
    }
    beachDayPutC(ctx, labels[i], cx, 270, BEACHDAY_F9);
    if (i > 0) {
      ctx.strokeStyle = "#000"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(20 + slotW * i, 126); ctx.lineTo(20 + slotW * i, 270); ctx.stroke();
    }
  }
}

// No device-specific location at all in the common case, same reasoning
// as HURRICANE_FALLBACK_LOCATION above -- a real NJ shore town with a
// real tide station and surf zone, so the preview always shows a full,
// meaningful card instead of an empty one. Unlike Hurricane Tracker,
// Beach Day genuinely needs a tide station to do anything at all (see
// lib/beachDay.js's own header comment), so there's no useful
// partial/no-location render to fall back to the way Beach Flag has.
// This is only a PREVIEW fallback -- the card itself isn't geo-locked.
const BEACHDAY_FALLBACK_LOCATION = { lat: 39.2776, lon: -74.5746, stationId: "8534720", name: "Ocean City, NJ", srfZone: "NJZ024", coastFacingDirection: "E" };
const BEACHDAY_PROXY_BASE = "https://us-central1-waveclock.cloudfunctions.net/beachDayProxy";

async function fetchBeachDayCardDataClient(location) {
  const hasLocation = location && typeof location.lat === "number" && typeof location.lon === "number" && location.stationId;
  const useLocation = hasLocation ? location : BEACHDAY_FALLBACK_LOCATION;
  const query = new URLSearchParams({ lat: String(useLocation.lat), lon: String(useLocation.lon), stationId: String(useLocation.stationId), townName: useLocation.name || "" });
  if (useLocation.srfZone) query.set("srfZone", useLocation.srfZone);
  if (useLocation.srfOffice) query.set("srfOffice", useLocation.srfOffice);
  if (useLocation.srfProductPrefix) query.set("srfProductPrefix", useLocation.srfProductPrefix);
  if (useLocation.coastFacingDirection) query.set("coastFacingDirection", useLocation.coastFacingDirection);
  const [resp, icons] = await Promise.all([fetch(BEACHDAY_PROXY_BASE + "?" + query.toString()), loadBeachDayIconsClient()]);
  const data = await resp.json();
  if (!resp.ok) throw new Error((data && data.error) || ("Beach Day fetch failed: " + resp.status));
  data.icons = icons;
  return data;
}

function hurricaneDrawStar(ctx, cx, cy, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + rad * Math.cos(ang), y = cy + rad * Math.sin(ang);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

function hurricanePanel(ctx, x, y, w, h) {
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, HURRICANE_PANEL_RADIUS);
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#000";
  ctx.stroke();
}

function hurricaneEvenlySpacedRows(ctx, panelBox, rows) {
  const cx = panelBox.x + panelBox.w / 2;
  ctx.textAlign = "center";
  const metrics = rows.map((row) => {
    ctx.font = row.font;
    const m = ctx.measureText(row.text);
    return { ascent: m.actualBoundingBoxAscent, h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent };
  });
  const totalTextH = metrics.reduce((s, m) => s + m.h, 0);
  const gap = Math.max(4, (panelBox.h - totalTextH) / (rows.length + 1));
  let y = panelBox.y + gap;
  rows.forEach((row, i) => {
    ctx.font = row.font;
    ctx.fillStyle = row.color || "#000";
    ctx.fillText(row.text, cx, y + metrics[i].ascent);
    y += metrics[i].h + gap;
  });
}

// Mirrors the server's drawHeroStats -- see that function's own
// comment for why. Miles-away and current wind speed as two equally
// big numbers side by side, each with its own small label underneath.
// topText is a single status line (e.g. "NOW · CAT 1") kept on one
// row so it adds only one line of height above the numbers. Mirrors the
// server's drawTwoBigStats.
function hurricaneDrawTwoBigStats(ctx, panelBox, topText, leftValue, leftLabel, rightValue, rightLabel) {
  const topFont = "bold 20px Georgia, serif";
  const bigFont = "52px 'Bungee', sans-serif";
  const labelFont = "bold 18px Georgia, serif";

  ctx.font = topFont;
  const topM = ctx.measureText(topText);
  const topTotalH = topM.actualBoundingBoxAscent + topM.actualBoundingBoxDescent;

  ctx.font = bigFont;
  const leftBigM = ctx.measureText(leftValue);
  const rightBigM = ctx.measureText(rightValue);
  const bigAscent = Math.max(leftBigM.actualBoundingBoxAscent, rightBigM.actualBoundingBoxAscent);
  const bigH = bigAscent + Math.max(leftBigM.actualBoundingBoxDescent, rightBigM.actualBoundingBoxDescent);

  ctx.font = labelFont;
  const labelM = ctx.measureText(leftLabel.length >= rightLabel.length ? leftLabel : rightLabel);
  const labelH = labelM.actualBoundingBoxAscent + labelM.actualBoundingBoxDescent;

  const totalTextH = topTotalH + bigH + labelH;
  const gap = Math.max(4, (panelBox.h - totalTextH) / 4);
  const leftX = panelBox.x + panelBox.w * 0.27, rightX = panelBox.x + panelBox.w * 0.73;

  ctx.textAlign = "center";
  ctx.fillStyle = "#000";

  let y = panelBox.y + gap;
  ctx.font = topFont;
  ctx.fillText(topText, panelBox.x + panelBox.w / 2, y + topM.actualBoundingBoxAscent);
  y += topTotalH + gap;

  ctx.font = bigFont;
  ctx.fillText(leftValue, leftX, y + bigAscent);
  ctx.fillText(rightValue, rightX, y + bigAscent);
  y += bigH + gap;

  ctx.font = labelFont;
  ctx.fillText(leftLabel, leftX, y + labelM.actualBoundingBoxAscent);
  ctx.fillText(rightLabel, rightX, y + labelM.actualBoundingBoxAscent);
}

// Mirrors the server's drawClosestApproachStats -- see that function's
// own comment for why this panel has its own layout (middle block
// between the numbers, no top status line) instead of reusing
// hurricaneDrawTwoBigStats.
function hurricaneDrawClosestApproachStats(ctx, panelBox, leftValue, leftLabel, rightValue, rightLabel, midTop, midBottom) {
  const bigFont = "52px 'Bungee', sans-serif";
  const labelFont = "bold 18px Georgia, serif";

  ctx.font = bigFont;
  const leftBigM = ctx.measureText(leftValue);
  const rightBigM = ctx.measureText(rightValue);
  const bigAscent = Math.max(leftBigM.actualBoundingBoxAscent, rightBigM.actualBoundingBoxAscent);
  const bigH = bigAscent + Math.max(leftBigM.actualBoundingBoxDescent, rightBigM.actualBoundingBoxDescent);

  ctx.font = labelFont;
  const labelM = ctx.measureText(leftLabel.length >= rightLabel.length ? leftLabel : rightLabel);
  const labelH = labelM.actualBoundingBoxAscent + labelM.actualBoundingBoxDescent;

  const totalTextH = bigH + labelH;
  const gap = Math.max(4, (panelBox.h - totalTextH) / 3);
  const leftX = panelBox.x + panelBox.w * 0.2, rightX = panelBox.x + panelBox.w * 0.8;

  ctx.textAlign = "center";
  ctx.fillStyle = "#000";

  let y = panelBox.y + gap;
  ctx.font = bigFont;
  ctx.fillText(leftValue, leftX, y + bigAscent);
  ctx.fillText(rightValue, rightX, y + bigAscent);
  y += bigH + gap;

  ctx.font = labelFont;
  ctx.fillText(leftLabel, leftX, y + labelM.actualBoundingBoxAscent);
  ctx.fillText(rightLabel, rightX, y + labelM.actualBoundingBoxAscent);

  // Long classifications ("TROP. STORM") can easily be wider than
  // the gap actually left between the two number columns at a fixed
  // size -- shrinks both lines together (one size for both) to
  // whatever fits the real available width, down to a legible floor,
  // rather than overlapping the numbers. Mirrors the server's own fix.
  const midX = panelBox.x + panelBox.w * 0.5;
  const midMaxWidth = Math.max(40, (rightX - rightBigM.width / 2) - (leftX + leftBigM.width / 2) - 16);
  function fitMidSize(text) {
    for (let size = 22; size > 11; size--) {
      ctx.font = "bold " + size + "px Georgia, serif";
      if (ctx.measureText(text).width <= midMaxWidth) return size;
    }
    return 11;
  }
  const midSize = Math.min(fitMidSize(midTop), fitMidSize(midBottom));
  const midFont = "bold " + midSize + "px Georgia, serif";

  ctx.font = midFont;
  const midTopM = ctx.measureText(midTop);
  const midTopH = midTopM.actualBoundingBoxAscent + midTopM.actualBoundingBoxDescent;
  const midBottomM = ctx.measureText(midBottom);
  const midBottomH = midBottomM.actualBoundingBoxAscent + midBottomM.actualBoundingBoxDescent;
  const midGap = 6;
  let midY = panelBox.y + (panelBox.h - (midTopH + midGap + midBottomH)) / 2;
  ctx.fillText(midTop, midX, midY + midTopM.actualBoundingBoxAscent);
  midY += midTopH + midGap;
  ctx.fillText(midBottom, midX, midY + midBottomM.actualBoundingBoxAscent);
}

function hurricaneDrawBanner(ctx, w, text) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, HURRICANE_BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  const size = fitBannerFontSize(ctx, text, w - 30, "'Bungee', sans-serif", 30, 16);
  ctx.font = size + "px 'Bungee', sans-serif";
  const m = ctx.measureText(text);
  const textH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  const baseline = (HURRICANE_BANNER_HEIGHT - textH) / 2 + m.actualBoundingBoxAscent;
  ctx.fillText(text, w / 2, baseline);
}

// Strictly increasing in x on purpose -- see the same comment on the
// server's COASTLINE_TEMPLATES (functions/lib/hurricaneTracker.js) for
// why: hurricaneDrawMapPanel fills down to the panel's bottom edge as a
// solid landmass, and a non-monotonic curve makes that fill self-
// intersect into a broken-looking shape.
const HURRICANE_COASTLINE_TEMPLATES = {
  midAtlantic: {
    coast: [[2, -10], [18, 6], [32, 16], [42, 11], [56, 30], [70, 50], [85, 66], [100, 94]],
    town: [32, 16]
  },
  gulf: {
    coast: [[0, 34], [16, 26], [30, 19], [44, 23], [58, 11], [72, 20], [86, 32], [100, 28]],
    delta: [58, 11],
    town: [30, 19]
  }
};

function hurricanePickCoastlineTemplate(lat, lon) {
  if (typeof lon === "number" && lon <= -85 && lat < 31) return HURRICANE_COASTLINE_TEMPLATES.gulf;
  return HURRICANE_COASTLINE_TEMPLATES.midAtlantic;
}

// Filled landmass (land = below/right of the curve, closed to the
// panel's own bottom+right edges), not just a stroked outline -- reads
// as land-vs-water at a glance. Mirrors the server's drawLandmass.
function hurricaneDrawLandmass(ctx, mapPanel, coast) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(mapPanel.x, mapPanel.y, mapPanel.w, mapPanel.h);
  ctx.clip();

  ctx.fillStyle = "#dcdcdc";
  ctx.beginPath();
  ctx.moveTo(coast[0].x, coast[0].y);
  for (let i = 1; i < coast.length - 1; i++) {
    const cur = coast[i], next = coast[i + 1];
    ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + next.x) / 2, (cur.y + next.y) / 2);
  }
  ctx.lineTo(coast[coast.length - 1].x, coast[coast.length - 1].y);
  ctx.lineTo(mapPanel.x + mapPanel.w, mapPanel.y + mapPanel.h);
  ctx.lineTo(mapPanel.x, mapPanel.y + mapPanel.h);
  ctx.closePath();
  ctx.fill("evenodd");

  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#000";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(coast[0].x, coast[0].y);
  for (let i = 1; i < coast.length - 1; i++) {
    const cur = coast[i], next = coast[i + 1];
    ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + next.x) / 2, (cur.y + next.y) / 2);
  }
  ctx.lineTo(coast[coast.length - 1].x, coast[coast.length - 1].y);
  ctx.stroke();
  ctx.restore();
}

// The map panel only has room for ~4 plotted points, but NHC's real
// forecast advisories often carry more than that -- picking the first
// 4 chronologically can leave off the closest-approach point entirely
// if it falls later in the track. This always INCLUDES the closest-
// approach point, and reserves one slot for a point AFTER it when the
// real track has one, so the path visibly turns away rather than
// always ending mid-approach. Mirrors the server's
// selectMapTrackPoints -- see that function's own comment for why.
function hurricaneSelectMapTrackPoints(track, closestApproachIndex) {
  if (!track || track.length === 0) return [];
  const hasClosest = typeof closestApproachIndex === "number" && closestApproachIndex >= 0 && closestApproachIndex < track.length;
  const lastIdx = hasClosest ? closestApproachIndex : track.length - 1;
  const hasTrailingPoint = hasClosest && closestApproachIndex + 1 < track.length;
  const trailingIdx = hasTrailingPoint ? closestApproachIndex + 1 : null;

  const budget = hasTrailingPoint ? 3 : 4;
  const span = lastIdx + 1;
  const leadIndices = span <= budget
    ? Array.from({ length: span }, (_, i) => i)
    : [...new Set(Array.from({ length: budget }, (_, i) => Math.round((i * lastIdx) / (budget - 1))))];

  const indices = trailingIdx !== null ? [...leadIndices, trailingIdx] : leadIndices;
  return indices.map((i) => ({ point: track[i], isClosest: hasClosest && i === closestApproachIndex }));
}

// ================= Real track projection =================
// Mirrors the server's own "Real track projection" block in
// functions/lib/hurricaneTracker.js -- see that comment for the full
// rationale (why the old fixed-offset layout was misleading, and the
// honest limits of plotting real lat/lon onto a hand-approximated
// coastline).
const HURRICANE_MILES_PER_DEG_LAT = 69;
const HURRICANE_TRACK_MAX_PX_PER_MILE = 0.6;

function hurricaneMilesPerDegLon(lat) {
  return HURRICANE_MILES_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
}

function hurricaneComputeTrackScale(anchorPx, anchorLat, anchorLon, points, bounds) {
  const MARGIN = 20;
  const rightRoom = bounds.x + bounds.w - MARGIN - anchorPx.x;
  const leftRoom = anchorPx.x - bounds.x - MARGIN;
  const belowRoom = bounds.y + bounds.h - MARGIN - anchorPx.y;
  const aboveRoom = anchorPx.y - bounds.y - MARGIN;
  const milesPerLon = hurricaneMilesPerDegLon(anchorLat);

  let scale = HURRICANE_TRACK_MAX_PX_PER_MILE;
  points.forEach((p) => {
    const dxMiles = (p.lon - anchorLon) * milesPerLon;
    const dyMilesNorth = (p.lat - anchorLat) * HURRICANE_MILES_PER_DEG_LAT;
    if (dxMiles > 0 && rightRoom > 0) scale = Math.min(scale, rightRoom / dxMiles);
    if (dxMiles < 0 && leftRoom > 0) scale = Math.min(scale, leftRoom / -dxMiles);
    if (dyMilesNorth > 0 && aboveRoom > 0) scale = Math.min(scale, aboveRoom / dyMilesNorth);
    if (dyMilesNorth < 0 && belowRoom > 0) scale = Math.min(scale, belowRoom / -dyMilesNorth);
  });
  return Math.max(scale, 0.02);
}

function hurricaneProjectTrackPoint(anchorPx, anchorLat, anchorLon, lat, lon, scale) {
  const dxMiles = (lon - anchorLon) * hurricaneMilesPerDegLon(anchorLat);
  const dyMilesNorth = (lat - anchorLat) * HURRICANE_MILES_PER_DEG_LAT;
  return { x: anchorPx.x + dxMiles * scale, y: anchorPx.y - dyMilesNorth * scale };
}

function hurricaneEnforceMinRadiusFromAnchor(proj, anchorPx, minRadius) {
  const dx = proj.x - anchorPx.x, dy = proj.y - anchorPx.y;
  const dist = Math.hypot(dx, dy);
  if (dist >= minRadius || dist === 0) return proj;
  const k = minRadius / dist;
  return { x: anchorPx.x + dx * k, y: anchorPx.y + dy * k };
}

function hurricaneRectOverlapArea(a, b) {
  const w = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const h = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  return w * h;
}

function hurricaneLayoutTrackLabels(ctx, positions, mapPanel, extraObstacles) {
  const DOT_R = 13, DOT_PAD = 4, GAP = 7, LABEL_H = 15;
  ctx.font = "bold 13px Georgia, serif";

  const dotBoxes = positions.map((p) => ({
    x1: p.x - DOT_R - DOT_PAD, x2: p.x + DOT_R + DOT_PAD,
    y1: p.y - DOT_R - DOT_PAD, y2: p.y + DOT_R + DOT_PAD
  })).concat(extraObstacles || []);

  function clampBox(box, labelX, labelY) {
    let dx = 0, dy = 0;
    if (box.x1 + dx < mapPanel.x + 4) dx = mapPanel.x + 4 - box.x1;
    if (box.x2 + dx > mapPanel.x + mapPanel.w - 4) dx = mapPanel.x + mapPanel.w - 4 - box.x2;
    if (box.y1 + dy < mapPanel.y + 4) dy = mapPanel.y + 4 - box.y1;
    if (box.y2 + dy > mapPanel.y + mapPanel.h - 4) dy = mapPanel.y + mapPanel.h - 4 - box.y2;
    return {
      box: { x1: box.x1 + dx, x2: box.x2 + dx, y1: box.y1 + dy, y2: box.y2 + dy },
      labelX: labelX + dx, labelY: labelY + dy
    };
  }

  const placedBoxes = [];
  return positions.map((p, i) => {
    const text = p.label.day + " " + p.label.time;
    const halfW = ctx.measureText(text).width / 2 + 3;

    const raw = [
      { align: "center", labelX: p.x, labelY: p.y - 20, box: { x1: p.x - halfW, x2: p.x + halfW, y1: p.y - 20 - LABEL_H, y2: p.y - 20 + 4 } },
      { align: "center", labelX: p.x, labelY: p.y + 30, box: { x1: p.x - halfW, x2: p.x + halfW, y1: p.y + 30 - LABEL_H, y2: p.y + 30 + 4 } },
      { align: "left", labelX: p.x + DOT_R + GAP, labelY: p.y + 4, box: { x1: p.x + DOT_R + GAP, x2: p.x + DOT_R + GAP + halfW * 2, y1: p.y - 9, y2: p.y + 9 } },
      { align: "right", labelX: p.x - DOT_R - GAP, labelY: p.y + 4, box: { x1: p.x - DOT_R - GAP - halfW * 2, x2: p.x - DOT_R - GAP, y1: p.y - 9, y2: p.y + 9 } }
    ];

    let best = null, bestOverlap = Infinity;
    raw.forEach((candidate, ci) => {
      const clamped = clampBox(candidate.box, candidate.labelX, candidate.labelY);
      let overlap = 0;
      dotBoxes.forEach((db, j) => { if (j !== i) overlap += hurricaneRectOverlapArea(clamped.box, db); });
      placedBoxes.forEach((pb) => { overlap += hurricaneRectOverlapArea(clamped.box, pb); });
      const score = overlap + ci * 0.01;
      if (score < bestOverlap) {
        bestOverlap = score;
        best = { align: candidate.align, labelX: clamped.labelX, labelY: clamped.labelY, box: clamped.box };
      }
    });

    placedBoxes.push(best.box);
    return best;
  });
}

function hurricaneDrawMapPanel(ctx, mapPanel, data) {
  const template = hurricanePickCoastlineTemplate(data.townLat, data.townLon);
  const mox = mapPanel.x + 14, moy = mapPanel.y + 16;
  const msx = (mapPanel.w - 70) / 100, msy = (mapPanel.h - 32) / 80;
  const MP = (x, y) => ({ x: mox + x * msx, y: moy + y * msy });

  const coast = template.coast.map(([x, y]) => MP(x, y));
  hurricaneDrawLandmass(ctx, mapPanel, coast);

  const town = MP(template.town[0], template.town[1]);
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(town.x, town.y + 13, 9, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(town.x, town.y + 13, 9, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "#000";
  hurricaneDrawStar(ctx, town.x, town.y + 13, 7.5);

  const points = hurricaneSelectMapTrackPoints(data.track, data.closestApproachIndex);
  if (points.length === 0) return;

  // Real lat/lon projection, anchored at the town marker's own pixel
  // position -- see this file's "Real track projection" comment above.
  const townAnchor = { x: town.x, y: town.y + 13 };
  const scale = hurricaneComputeTrackScale(townAnchor, data.townLat, data.townLon, points.map((e) => e.point), mapPanel);
  const positions = points.map((entry) => {
    const rawProj = hurricaneProjectTrackPoint(townAnchor, data.townLat, data.townLon, entry.point.lat, entry.point.lon, scale);
    const proj = hurricaneEnforceMinRadiusFromAnchor(rawProj, townAnchor, 26);
    return { x: proj.x, y: proj.y, label: entry.point.label, isClosest: entry.isClosest };
  });

  ctx.save();
  ctx.setLineDash([4.5, 4]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  positions.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
  ctx.stroke();
  ctx.restore();

  const townBox = { x1: townAnchor.x - 15, x2: townAnchor.x + 15, y1: townAnchor.y - 15, y2: townAnchor.y + 15 };
  const labelLayout = hurricaneLayoutTrackLabels(ctx, positions, mapPanel, [townBox]);

  positions.forEach((p, i) => {
    ctx.fillStyle = p.isClosest ? "#000" : "#fff";
    ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.stroke();

    const layout = labelLayout[i];
    ctx.fillStyle = "#000";
    ctx.font = "bold 13px Georgia, serif";
    ctx.textAlign = layout.align;
    ctx.fillText(p.label.day + " " + p.label.time, layout.labelX, layout.labelY);
  });
}

// Mirrors the server's stormTypeWord -- see that function's own
// comment for why this derives the word from classificationNow's
// already-computed label instead of a second NHC field.
function hurricaneStormTypeWord(classificationNow) {
  if (!classificationNow) return "";
  if (classificationNow.indexOf("CAT") === 0) return "HURRICANE";
  if (classificationNow === "TROP. STORM") return "TROPICAL STORM";
  if (classificationNow === "TD") return "TROPICAL DEPRESSION";
  return "";
}

function drawHurricaneTrackerCardClient(ctx, data) {
  const w = CANVAS_WIDTH, h = CANVAS_HEIGHT;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  if (data.noActiveStorm) {
    hurricaneDrawBanner(ctx, w, "HURRICANE TRACKER" + (data.townName ? " — " + data.townName.toUpperCase() : ""));
    const body = { x: HURRICANE_PANEL_GAP, y: HURRICANE_BANNER_HEIGHT + HURRICANE_PANEL_GAP, w: w - HURRICANE_PANEL_GAP * 2, h: h - HURRICANE_BANNER_HEIGHT - HURRICANE_PANEL_GAP * 2 };
    hurricanePanel(ctx, body.x, body.y, body.w, body.h);
    hurricaneEvenlySpacedRows(ctx, body, [
      { text: "NO ACTIVE STORMS NEARBY", font: "44px 'Bungee', sans-serif" },
      { text: "Checked again automatically every hour", font: "bold 18px Georgia, serif", color: "#555" }
    ]);
    return;
  }

  const typeWord = hurricaneStormTypeWord(data.classificationNow);
  const bannerText = (typeWord ? typeWord + " " : "") + data.stormName.toUpperCase() + (data.townName ? " — " + data.townName.toUpperCase() : "");
  hurricaneDrawBanner(ctx, w, bannerText);

  const bodyTop = HURRICANE_BANNER_HEIGHT + HURRICANE_PANEL_GAP, bodyBottom = h - HURRICANE_PANEL_GAP;
  const bodyLeft = HURRICANE_PANEL_GAP, bodyRight = w - HURRICANE_PANEL_GAP;
  const mapW = 270;
  const leftW = bodyRight - HURRICANE_PANEL_GAP - mapW - bodyLeft;
  const halfH = (bodyBottom - bodyTop - HURRICANE_PANEL_GAP) / 2;

  const heroPanel = { x: bodyLeft, y: bodyTop, w: leftW, h: halfH };
  const closestPanel = { x: bodyLeft, y: bodyTop + halfH + HURRICANE_PANEL_GAP, w: leftW, h: halfH };
  const mapPanel = { x: bodyRight - mapW, y: bodyTop, w: mapW, h: bodyBottom - bodyTop };

  hurricanePanel(ctx, heroPanel.x, heroPanel.y, heroPanel.w, heroPanel.h);
  hurricanePanel(ctx, closestPanel.x, closestPanel.y, closestPanel.w, closestPanel.h);
  hurricanePanel(ctx, mapPanel.x, mapPanel.y, mapPanel.w, mapPanel.h);

  const hasWind = data.windMphNow != null;
  hurricaneDrawTwoBigStats(
    ctx, heroPanel, "NOW · " + data.classificationNow,
    String(data.miles), "MI " + data.direction,
    hasWind ? String(data.windMphNow) : "N/A", "MPH"
  );

  if (data.closestApproach) {
    const ca = data.closestApproach;
    const caHasWind = ca.windMph != null;
    hurricaneDrawClosestApproachStats(
      ctx, closestPanel,
      String(ca.miles), "MILES",
      caHasWind ? String(ca.windMph) : "N/A", "MPH",
      ca.label.day + " " + ca.label.time, ca.classification
    );
  } else {
    hurricaneEvenlySpacedRows(ctx, closestPanel, [
      { text: "FORECAST TRACK", font: "bold 19px Georgia, serif" },
      { text: "NOT AVAILABLE RIGHT NOW", font: "bold 17px Georgia, serif", color: "#555" }
    ]);
  }

  hurricaneDrawMapPanel(ctx, mapPanel, data);
}

// Each entry is one Local Info option shown on both design-v2's main
// Swap gallery (under its Local filter) and local-info-gallery.html.
// subType must match what functions/lib/dynamic.js expects on the
// layer (meta.subType). badgeExtra, when set, is a hard geographic
// restriction worth calling out boldly:
// - beachFlag/liveMusic/liveMusicMore really only work for a 30A, FL
//   clock, no fallback.
// - streetWater is NOT "works anywhere" despite adapting to the
//   device's saved location the way hurricaneTracker/beachDay do --
//   functions/lib/streetWater.js's own STREET_WATER_TOWNS mapping only
//   covers a fixed handful of NJ/DE shore towns (Ocean City NJ,
//   Margate, Ventnor, Sea Isle City, Avalon, North Wildwood, Bethany
//   Beach DE, South Bethany DE) within a 12-mile radius; anywhere else
//   it explicitly reports "not available for your area yet" rather
//   than a real reading, so this needs the same bold callout.
// - hurricaneTracker (NHC storms within 1200 miles of any lat/lon) and
//   beachDay (Open-Meteo weather/marine + NOAA tide, global) genuinely
//   have no such restriction -- their FL/NJ defaults are preview-only
//   fallbacks when no device location is set -- so they get no badge.
//
// Order here is also the display order: least-restrictive/most
// broadly useful first, the 30A-only trio last (least popular, per
// customer feedback). beachDay is hidden (not exported below) --
// it's too similar to Beach Buddy's own tide/weather character card to
// justify both as separate picks; kept here, not deleted, in case
// that changes.
const ALL_LOCAL_INFO_CARDS = [
  {
    subType: "hurricaneTracker",
    title: "Hurricane Tracker",
    shortDescription: "Nearest active storm, tracked from your location",
    needsLocation: true,
    load: (location) => fetchHurricaneTrackerCardDataClient(location),
    draw: drawHurricaneTrackerCardClient
  },
  {
    subType: "streetWater",
    title: "Street Water",
    shortDescription: "Flood alerts & water levels for your town",
    badgeExtra: "NJ/DE shore towns only",
    needsLocation: true,
    load: (location) => fetchStreetWaterCardDataClient(location),
    draw: drawStreetWaterCardClient
  },
  {
    subType: "beachDay",
    title: "Beach Day",
    shortDescription: "Today's rip risk, tide, waves & weather at the beach",
    needsLocation: true,
    load: (location) => fetchBeachDayCardDataClient(location),
    draw: drawBeachDayCardClient,
    hidden: true
  },
  {
    subType: "beachFlag",
    title: "Beach Flags",
    shortDescription: "Today's beach hazard flag, surf height & rip risk",
    badgeExtra: "30A, FL clocks only",
    needsLocation: true,
    load: (location) => fetchBeachFlagCardDataClient(location),
    draw: drawBeachFlagCardClient
  },
  {
    subType: "liveMusic",
    title: "Live Music",
    shortDescription: "Tonight's live music lineup along 30A",
    badgeExtra: "30A, FL clocks only",
    needsLocation: false,
    load: () => fetchMusicEventsCardDataClient(0),
    draw: drawMusicCardClient
  },
  {
    subType: "liveMusicMore",
    title: "More Live Music",
    shortDescription: "More of today's 30A live music lineup",
    badgeExtra: "30A, FL clocks only",
    needsLocation: false,
    load: () => fetchMusicEventsCardDataClient(1),
    draw: drawMusicCardClient
  }
];

export const LOCAL_INFO_CARDS = ALL_LOCAL_INFO_CARDS.filter((card) => !card.hidden);
