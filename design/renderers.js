// Hand-copied verbatim from the original editor (2026-11-29), now
// archived at ../design-v1-archive/index.html -- not imported, since
// this codebase has no shared build step between static HTML pages
// (local-info-gallery.html duplicates renderer code the same way rather
// than sharing one). If the archived original is ever consulted for
// reference, check whether anything here needs to match it.

export const STORAGE_BUCKET = "waveclock.firebasestorage.app";

export const CANVAS_WIDTH = 792;
export const CANVAS_HEIGHT = 272;

export const ESPN_PROXY_BASE = "https://us-central1-waveclock.cloudfunctions.net/espnProxy";
export const IMAGEN_PROXY_BASE = "https://us-central1-waveclock.cloudfunctions.net/imagenProxy";
export const INKBLOT_PROXY_BASE = "https://us-central1-waveclock.cloudfunctions.net/inkBlotProxy";
export const ASTRO_PROXY_BASE = "https://us-central1-waveclock.cloudfunctions.net/astroProxy";
export const ASTRO_TIMELINE_PROXY_BASE = "https://us-central1-waveclock.cloudfunctions.net/astroTimelineProxy";
export const OCNJ_EVENTS_PROXY_BASE = "https://us-central1-waveclock.cloudfunctions.net/ocnjEventsProxy";

export const MAX_WORKING_DIMENSION = 500; // caps processing cost; plenty of detail for any placement size on a 792x272 panel

export const BANNER_HEIGHT = 48;
export const LOGO_SIZE = 175;
export const LOGO_MARGIN = 28;
export const LEAGUE_DISPLAY_NAME = {
  "football/nfl": "NFL",
  "football/college-football": "COLLEGE FOOTBALL",
  "basketball/nba": "NBA",
  "baseball/mlb": "MLB",
  "hockey/nhl": "NHL"
};

export const VENUE_SIZE_BOOST = 6;
export const MIN_DATE_SIZE = 13;

export const RECORD_OVER_LOGO_MAX_SIZE = 22;
export const RECORD_OVER_LOGO_MIN_SIZE = 13;
export const RECORD_OVER_LOGO_CLEARANCE = 8;
export const RECORD_PAD_MAX = 4;
export const RECORD_PAD_MIN = 1;

export const OCNJ_MAX_ROWS = 6;
export const OCNJ_ROW_START_Y = BANNER_HEIGHT + 28;

export const TIMELINE_TIME_FONT_SIZE = 30;
export const TIMELINE_AMPM_RATIO = 0.55;
export const TIMELINE_WORD_FONT_SIZE = 22;
export const TIMELINE_AXIS_Y = 165;
export const TIMELINE_MOON_ICON_R = 17;
export const TIMELINE_HIGH_LINE_LEN = 36;
export const TIMELINE_LOW_LINE_LEN = 18;
export const TIMELINE_SUN_ICON_R = 11;
export const TIMELINE_HL_LETTER_SIZE = 28;
export const TIMELINE_HL_VALUE_SIZE = 18;
export const TIMELINE_MOON_WORD = { rise: "RISE", set: "SET", overhead: "OVER", underfoot: "UNDER" };

export const BUDDY_INK = "#000";

export const STICK_HEAD_R = 0.42;
export const STICK_TORSO = 1.5;
export const STICK_UPPER = 0.75;
export const STICK_LOWER = 0.7;
export const STICK_THIGH = 0.85;
export const STICK_SHIN = 0.85;

export const STICK_POSES = {
  standing: { armL: [-12, 0], armR: [12, 0], legL: [-10, 0], legR: [10, 0] },
  pointing: { armL: [-12, 0], armR: [80, 0], legL: [-10, 0], legR: [10, 0] },
  lounging: { armL: [65, -55], armR: [-65, 55], legL: [-18, 0], legR: [30, -12] },
  umbrella: { armL: [-14, 0], armR: [145, 0], legL: [-14, 0], legR: [14, 0] },
  windy: { armL: [-42, 24], armR: [102, -14], legL: [-34, 0], legR: [12, 0], rotate: -16 },
  surfing: { armL: [-100, 18], armR: [100, -18], legL: [-46, 0], legR: [46, 0], rotate: -8 },
  paddleboard: { armL: [-15, 0], armR: [50, 24], legL: [-8, 0], legR: [10, 0] },
  stargazing: { armL: [65, -55], armR: [-65, 55], legL: [-18, 0], legR: [30, -12] },
  fishing: { armL: [-15, 0], armR: [35, 10], legL: [-10, 0], legR: [10, 0] },
  biking: { armL: [20, -20], armR: [20, 20], legL: [-25, 15], legR: [25, -15] },
  coffee: { armL: [-15, 0], armR: [130, -60], legL: [-10, 0], legR: [10, 0] },
  sunrise: { armL: [65, -55], armR: [-65, 55], legL: [-18, 0], legR: [30, -12] },
  sunset: { armL: [65, -55], armR: [-65, 55], legL: [-18, 0], legR: [30, -12] },
  turkey: { armL: [-15, 0], armR: [130, -60], legL: [-10, 0], legR: [10, 0] }
};

export const BUDDY_PROP_OFFSET = {
  umbrella: { dx: 1.15, dy: -2.95 },
  wave: { dx: 0, dy: 1.9 },
  moon: { dx: 1.7, dy: -2.1 },
  star: { dx: -1.7, dy: -2.3 },
  windLines: { dx: -1.7, dy: -0.7 },
  surfboard: { dx: 0, dy: 1.75 },
  paddleboard: { dx: 0, dy: 1.75 },
  sun: { dx: -1.9, dy: -2.6 },
  kite: { dx: 1.3, dy: -3.4 },
  fishingRod: { dx: 1.3, dy: -0.6 },
  bike: { dx: 0, dy: 1.6 },
  coffeeCup: { dx: 1.1, dy: -1.7 },
  donut: { dx: -1.4, dy: -0.3 },
  turkey: { dx: 1.1, dy: -1.7 },
  rainDrops: { dx: 0, dy: -2.6 }
};

export const ICONS = {
  sun: (ctx, cx, cy, s) => {
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.32, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const x1 = cx + Math.cos(a) * s * 0.42, y1 = cy + Math.sin(a) * s * 0.42;
      const x2 = cx + Math.cos(a) * s * 0.55, y2 = cy + Math.sin(a) * s * 0.55;
      ctx.lineWidth = s * 0.06;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  },
  wave: (ctx, cx, cy, s) => {
    ctx.lineWidth = s * 0.12;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.5, cy);
    ctx.bezierCurveTo(cx - s * 0.25, cy - s * 0.4, cx, cy + s * 0.4, cx + s * 0.25, cy);
    ctx.bezierCurveTo(cx + s * 0.35, cy - s * 0.15, cx + s * 0.45, cy - s * 0.15, cx + s * 0.5, cy);
    ctx.stroke();
  },
  star: (ctx, cx, cy, s) => {
    const spikes = 5, outerR = s * 0.5, innerR = s * 0.22;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = (i % 2 === 0) ? outerR : innerR;
      const a = (i * Math.PI) / spikes - Math.PI / 2;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  },
  heart: (ctx, cx, cy, s) => {
    const r = s * 0.28;
    ctx.beginPath();
    ctx.arc(cx - r * 0.55, cy - r * 0.35, r * 0.7, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.55, cy - r * 0.35, r * 0.7, 0, Math.PI * 2);
    ctx.moveTo(cx - r * 1.15, cy - r * 0.05);
    ctx.lineTo(cx, cy + r * 1.15);
    ctx.lineTo(cx + r * 1.15, cy - r * 0.05);
    ctx.closePath();
    ctx.fill();
  },
  surfboard: (ctx, cx, cy, s) => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, s * 0.14, s * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  },
  anchor: (ctx, cx, cy, s) => {
    ctx.lineWidth = s * 0.09;
    ctx.beginPath();
    ctx.arc(cx, cy - s * 0.32, s * 0.12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - s * 0.2);
    ctx.lineTo(cx, cy + s * 0.42);
    ctx.moveTo(cx - s * 0.22, cy - s * 0.02);
    ctx.lineTo(cx + s * 0.22, cy - s * 0.02);
    ctx.moveTo(cx - s * 0.4, cy + s * 0.18);
    ctx.quadraticCurveTo(cx - s * 0.4, cy + s * 0.48, cx - s * 0.05, cy + s * 0.46);
    ctx.moveTo(cx + s * 0.4, cy + s * 0.18);
    ctx.quadraticCurveTo(cx + s * 0.4, cy + s * 0.48, cx + s * 0.05, cy + s * 0.46);
    ctx.stroke();
  }
};

export function svgPreview(name) {
  const map = {
    sun: '<circle cx="12" cy="12" r="4" fill="#1F3347"/><g stroke="#1F3347" stroke-width="1.6"><line x1="12" y1="1" x2="12" y2="4"/><line x1="12" y1="20" x2="12" y2="23"/><line x1="1" y1="12" x2="4" y2="12"/><line x1="20" y1="12" x2="23" y2="12"/><line x1="4" y1="4" x2="6" y2="6"/><line x1="18" y1="18" x2="20" y2="20"/><line x1="4" y1="20" x2="6" y2="18"/><line x1="18" y1="6" x2="20" y2="4"/></g>',
    wave: '<path d="M2 14 C6 6 10 20 13 12 C15 8 18 8 22 12" stroke="#1F3347" stroke-width="2.4" fill="none"/>',
    star: '<polygon points="12,2 14.7,9.2 22,9.5 16.2,14.2 18.2,21.3 12,17.1 5.8,21.3 7.8,14.2 2,9.5 9.3,9.2" fill="#1F3347"/>',
    heart: '<path d="M12 21s-8-5.2-8-11.2C4 6 6.5 4 9 4c1.6 0 3 1 3 1s1.4-1 3-1c2.5 0 5 2 5 5.8C20 15.8 12 21 12 21z" fill="#1F3347"/>',
    surfboard: '<ellipse cx="12" cy="12" rx="3.2" ry="10.5" fill="#1F3347"/>',
    anchor: '<g stroke="#1F3347" stroke-width="1.8" fill="none"><circle cx="12" cy="4.5" r="1.8"/><line x1="12" y1="6.2" x2="12" y2="19"/><line x1="8" y1="9.5" x2="16" y2="9.5"/><path d="M4 13c0 4 3.5 6.5 8 6.5s8-2.5 8-6.5"/></g>'
  };
  return map[name] || "";
}

export function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), ms))
  ]);
}

export async function fetchJsonFromStorage(path, timeoutMs) {
  // Cache-busted -- a fetch right after this same path was just
  // overwritten (e.g. re-reading a slot right after saving it) can
  // otherwise return a stale cached copy from the browser or Google's own
  // CDN in front of Storage's public download URLs, showing the old
  // content as if the save hadn't taken effect.
  const url = "https://firebasestorage.googleapis.com/v0/b/" + STORAGE_BUCKET + "/o/" + encodeURIComponent(path) + "?alt=media&_cb=" + Date.now();
  const resp = await withTimeout(fetch(url), timeoutMs);
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error("fetch failed: " + resp.status);
  return resp.json();
}

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function formatShortDateClient(now) {
  const at = now || new Date();
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" })
    .format(at)
    .toUpperCase();
}

// A second, independent location just for this card -- most people's
// favorite fishing spot isn't where the clock itself sits. Saved
// separately (locations/{id}-fishing.json) so it never touches the
// device's actual location settings (used by Wave/Weather Forecast,
// Sunset, etc.). When absent, the tide card just uses the device's main
// location, same as Phase 1-3 always did.
const FISHING_SPOT_SUFFIX = "-fishing.json";

export async function resolveTideLocation(deviceId) {
  if (!deviceId) return null;
  try {
    const fishing = await fetchJsonFromStorage("locations/" + deviceId + FISHING_SPOT_SUFFIX, 8000);
    if (fishing && typeof fishing.lat === "number" && typeof fishing.lon === "number" && fishing.stationId) {
      return fishing;
    }
  } catch (err) {
    console.error("Couldn't check for a custom fishing spot (falling back to device location):", err);
  }
  // device-status/{id}.json is written by the device itself and reflects
  // what's actually applied right now -- preferred over locations/{id}.json,
  // which is only ever what the website last submitted and may not have
  // been picked up by the device yet (same precedence as
  // location/index.html's loadExistingSettings). This is also what makes
  // a location set locally on the device's own wheel visible here at
  // all: that path never writes locations/{id}.json, only device-status.
  try {
    const deviceStatus = await fetchJsonFromStorage("device-status/" + deviceId + ".json", 8000);
    if (deviceStatus && deviceStatus.location && typeof deviceStatus.location.lat === "number" && typeof deviceStatus.location.lon === "number" && deviceStatus.location.stationId) {
      return deviceStatus.location;
    }
  } catch (err) {
    console.error("Couldn't check device-status (falling back to submitted location):", err);
  }
  return fetchJsonFromStorage("locations/" + deviceId + ".json", 12000);
}

// ================= Countdown/Team text: NOTE this exact formatting/
// day-math/next-game logic is duplicated (deliberately kept simple/
// dependency-free so it's easy to hand-port) in functions/lib/dynamic.js,
// which redraws this same text server-side once a day after publish. If
// either changes, the other must be updated to match or the daily-
// refreshed board will read differently than what was shown/previewed
// here at publish time. =====
export function daysUntil(targetDateStr) {
  const [ty, tm, td] = targetDateStr.split("-").map(Number);
  const target = Date.UTC(ty, tm - 1, td);
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((target - today) / 86400000);
}

export function formatCountdownText(daysLeft, label) {
  const lbl = (label || "").trim().toUpperCase();
  if (daysLeft <= 0) return lbl ? (lbl + " TODAY!") : "TODAY!";
  const unit = daysLeft === 1 ? "DAY" : "DAYS";
  return lbl ? (daysLeft + " " + unit + " TO " + lbl) : (daysLeft + " " + unit);
}

// ================= Team schedule (ESPN, via espnProxy) =================
// Uses ESPN's unofficial "site API" -- no key, same URL shape across
// every league. Not officially documented/supported; see
// functions/lib/dynamic.js for the full shape notes.
//
// Confirmed live: ESPN does NOT send CORS headers permitting a browser
// to fetch() this directly from waveclock.net (the same URL loads fine
// when opened as a plain page, which isn't subject to CORS -- only a
// script-initiated cross-origin request is). So this goes through
// espnProxy, a small Cloud Function that makes the same request
// server-to-server (never subject to CORS) and hands the result back
// with its own permissive CORS headers. See functions/index.js for that
// side. This requires the Cloud Function to actually be deployed --
// until then, the Team tool can't load a team list or schedule at all.
export async function fetchLeagueTeams(sport, league) {
  const resp = await fetch(ESPN_PROXY_BASE + "?kind=teams&sport=" + encodeURIComponent(sport) + "&league=" + encodeURIComponent(league));
  if (!resp.ok) throw new Error("ESPN teams fetch failed: " + resp.status);
  const data = await resp.json();
  const entries = (data.sports && data.sports[0] && data.sports[0].leagues && data.sports[0].leagues[0] && data.sports[0].leagues[0].teams) || [];
  return entries
    .map((e) => e.team)
    .filter(Boolean)
    .map((t) => ({ id: String(t.id), name: t.displayName || t.shortDisplayName || t.name, abbrev: t.abbreviation || t.shortDisplayName || "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Unverified field names (mirrors functions/lib/dynamic.js's comment):
// tries the shapes seen in ESPN's teams-list responses (a "logos" array
// of {href}) and a simpler possible "logo" string, falls back to null
// (no logo shown) rather than guessing wrong and breaking image loading.
export function extractLogoUrl(team) {
  if (!team) return null;
  if (typeof team.logo === "string" && team.logo) return team.logo;
  if (Array.isArray(team.logos) && team.logos[0] && team.logos[0].href) return team.logos[0].href;
  return null;
}

export function extractVenueName(comp) {
  const v = comp && comp.venue;
  if (!v) return null;
  return v.fullName || v.name || null;
}

// Returns an integer "day index" for d's calendar date in America/New_York
// -- Date.UTC here is just a convenient way to get a single comparable
// integer per Eastern calendar day, NOT a real UTC instant. Mirrors
// functions/lib/dynamic.js's easternDayIndex exactly -- see that file's
// own comment for the day-count bug this fixes (a night game's UTC
// timestamp lands on the next UTC calendar day, which used to disagree
// with the Eastern date shown right below it on the card). Also fixes a
// second bug this client-only copy had on its own: the old code used
// the VISITOR's own local timezone for "today," not even UTC -- a
// visitor west of Eastern time could see a different daysLeft than the
// card that actually gets published.
export function easternDayIndex(d) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(d);
  const get = (type) => Number((parts.find((p) => p.type === type) || {}).value);
  return Date.UTC(get("year"), get("month") - 1, get("day"));
}

// Returns { nextGame: {homeAway,opponentAbbrev,opponentLogo,venue,
// gameDateISO,daysLeft} | null, myAbbrev, myLogo }. myAbbrev/myLogo are
// captured from ANY event including this team -- even a past one -- so
// a genuinely-empty upcoming schedule can still be labeled with the
// team's own name instead of a bare, unattributed message. Only used
// here to build the illustrative Game Day preview box below the League/
// Team pickers -- the canvas itself (and what actually gets published on
// day one) still just draws the plain formatTeamText line; the daily
// Cloud Function is what draws the real bordered card with dithered
// logos, starting from its first run after publish.
export function findNextGame(events, teamId) {
  const now = new Date();
  const todayIndex = easternDayIndex(now);
  let best = null;
  let myAbbrev = null;
  let myLogo = null;
  for (const ev of events || []) {
    if (!ev) continue;
    const comp = ev.competitions && ev.competitions[0];
    const competitors = comp && comp.competitors;
    if (!competitors) continue;
    const me = competitors.find((c) => c && c.team && String(c.team.id) === String(teamId));
    if (!me) continue;
    if (!myAbbrev) {
      // shortDisplayName ("Marshall") first, NOT abbreviation ("MRSH")
      // -- mirrors functions/lib/dynamic.js's findNextGame; see the
      // comment there for why.
      myAbbrev = (me.team.shortDisplayName || me.team.abbreviation || me.team.displayName || "").toUpperCase() || null;
    }
    if (!myLogo) myLogo = extractLogoUrl(me.team);

    if (!ev.date) continue;
    const evDate = new Date(ev.date);
    if (isNaN(evDate.getTime())) continue;
    const evDayIndex = easternDayIndex(evDate);
    if (evDayIndex < todayIndex) continue;
    const opp = competitors.find((c) => c && c.team && String(c.team.id) !== String(teamId));
    if (!opp) continue;
    if (!best || evDayIndex < best.dayIndex) {
      best = {
        dayIndex: evDayIndex,
        homeAway: me.homeAway,
        opponentAbbrev: (opp.team.shortDisplayName || opp.team.abbreviation || opp.team.displayName || "TBD").toUpperCase(),
        opponentLogo: extractLogoUrl(opp.team),
        opponentTeamId: opp.team.id != null ? String(opp.team.id) : null,
        venue: extractVenueName(comp),
        gameDateISO: ev.date,
        eventId: ev.id != null ? String(ev.id) : null
      };
    }
  }
  const nextGame = best ? {
    homeAway: best.homeAway,
    opponentAbbrev: best.opponentAbbrev,
    opponentLogo: best.opponentLogo,
    opponentTeamId: best.opponentTeamId,
    venue: best.venue,
    gameDateISO: best.gameDateISO,
    eventId: best.eventId,
    daysLeft: Math.round((best.dayIndex - todayIndex) / 86400000)
  } : null;
  return { nextGame, myAbbrev, myLogo };
}

// Mirrors functions/lib/dynamic.js's fetchNextSeasonGame exactly -- see
// that function's own comment for why a game found here (ESPN's
// just-published next season, or an earlier preseason/Spring Training
// slate) is still real, not fabricated. Never throws.
export async function fetchNextSeasonGame(sport, league, teamId) {
  const thisYear = new Date().getUTCFullYear();
  let best = null;
  for (const year of [thisYear, thisYear + 1]) {
    for (const seasonType of [1, 2]) {
      try {
        const resp = await fetch(ESPN_PROXY_BASE + "?kind=schedule&seasonType=" + seasonType + "&season=" + year + "&sport=" + encodeURIComponent(sport) + "&league=" + encodeURIComponent(league) + "&teamId=" + encodeURIComponent(teamId));
        if (!resp.ok) continue;
        const data = await resp.json();
        const found = findNextGame(data.events, teamId);
        // Compares daysLeft, not dayIndex -- unlike the server's
        // findNextGame, this client copy's nextGame object only ever
        // carries daysLeft (see its own comment above), not the raw
        // dayIndex it was computed from.
        if (found.nextGame && (!best || found.nextGame.daysLeft < best.nextGame.daysLeft)) {
          best = Object.assign({}, found, { isPreseason: seasonType === 1 });
        }
      } catch (err) {
        // keep trying the remaining year/seasonType combinations
      }
    }
  }
  return best;
}

// Mirrors functions/lib/dynamic.js's fetchNextGame exactly, including
// the regular-season-then-postseason-then-next-season fallback -- see
// espnScheduleUrl's comment there for why. A failure on the postseason
// or next-season fallback calls degrades to the next step (or, if both
// come up empty, the real off-season result) rather than throwing; a
// failure on the regular-season call itself still throws, same as
// before.
export async function fetchNextGame(sport, league, teamId) {
  const resp = await fetch(ESPN_PROXY_BASE + "?kind=schedule&sport=" + encodeURIComponent(sport) + "&league=" + encodeURIComponent(league) + "&teamId=" + encodeURIComponent(teamId));
  if (!resp.ok) throw new Error("ESPN schedule fetch failed: " + resp.status);
  const data = await resp.json();
  const regularSeason = findNextGame(data.events, teamId);
  if (regularSeason.nextGame) return regularSeason;

  let myAbbrev = regularSeason.myAbbrev;
  let myLogo = regularSeason.myLogo;

  try {
    const postResp = await fetch(ESPN_PROXY_BASE + "?kind=schedule&seasonType=3&sport=" + encodeURIComponent(sport) + "&league=" + encodeURIComponent(league) + "&teamId=" + encodeURIComponent(teamId));
    if (postResp.ok) {
      const postData = await postResp.json();
      const postseason = findNextGame(postData.events, teamId);
      myAbbrev = myAbbrev || postseason.myAbbrev;
      myLogo = myLogo || postseason.myLogo;
      if (postseason.nextGame) return { nextGame: postseason.nextGame, myAbbrev, myLogo };
    }
  } catch (err) {
    // nice-to-have -- falls through to the next-season check.
  }

  try {
    const nextSeason = await fetchNextSeasonGame(sport, league, teamId);
    if (nextSeason && nextSeason.nextGame) {
      return {
        nextGame: nextSeason.nextGame,
        myAbbrev: myAbbrev || nextSeason.myAbbrev,
        myLogo: myLogo || nextSeason.myLogo,
        isPreseason: nextSeason.isPreseason
      };
    }
  } catch (err) {
    // same nice-to-have contract.
  }

  return { nextGame: null, myAbbrev, myLogo };
}

// Mirrors functions/lib/dynamic.js's extractRecordSummary/fetchTeamRecord
// exactly -- see the comments there. Degrades to null on ANY failure
// (missing teamId, network error, bad status, unexpected shape) since a
// record is a nice-to-have, not load-bearing -- never throws, so one
// team's record fetch failing can't take down the live preview.
export function extractRecordSummary(team) {
  const items = team && team.record && team.record.items;
  if (!Array.isArray(items) || items.length === 0) return null;
  const total = items.find((it) => it && it.type === "total");
  const chosen = total || items[0];
  return (chosen && typeof chosen.summary === "string" && chosen.summary) || null;
}

export async function fetchTeamRecord(sport, league, teamId) {
  if (!teamId) return null;
  try {
    const resp = await fetch(ESPN_PROXY_BASE + "?kind=record&sport=" + encodeURIComponent(sport) + "&league=" + encodeURIComponent(league) + "&teamId=" + encodeURIComponent(teamId));
    if (!resp.ok) return null;
    const data = await resp.json();
    return extractRecordSummary(data && data.team);
  } catch (err) {
    return null;
  }
}

// Mirrors extractWinProbabilityPct in functions/lib/dynamic.js exactly
// -- see that file's own comment for the predictor field shape this
// leans on (confirmed live).
export function extractWinProbabilityPct(predictor, homeAway) {
  const side = predictor && (homeAway === "home" ? predictor.homeTeam : predictor.awayTeam);
  const raw = side && side.gameProjection;
  if (raw == null) return null;
  const pct = parseFloat(raw);
  return isNaN(pct) ? null : Math.round(pct);
}

// A pregame win probability is a nice-to-have, not load-bearing -- same
// degrade-to-null contract as fetchTeamRecord above, never throws.
export async function fetchWinProbability(sport, league, eventId, homeAway) {
  if (!eventId) return null;
  try {
    const resp = await fetch(ESPN_PROXY_BASE + "?kind=predictor&sport=" + encodeURIComponent(sport) + "&league=" + encodeURIComponent(league) + "&eventId=" + encodeURIComponent(eventId));
    if (!resp.ok) return null;
    const data = await resp.json();
    return extractWinProbabilityPct(data && data.predictor, homeAway);
  } catch (err) {
    return null;
  }
}

// Splits the weekday+date and kickoff time into two separate strings
// so the card's bottom line can draw the venue at a larger font size
// IN BETWEEN them. Mirrors functions/lib/dynamic.js's
// formatGameDateTimeParts exactly. Always Eastern time, matching US
// sports broadcast convention, regardless of the visitor's own
// timezone.
export function formatGameDateTimeParts(isoString) {
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true
  }).formatToParts(d);
  const get = (type) => (parts.find((p) => p.type === type) || {}).value || "";
  const weekday = get("weekday").toUpperCase();
  const month = get("month").toUpperCase();
  const day = get("day");
  const hour = get("hour");
  const minute = get("minute");
  const dayPeriod = get("dayPeriod").toUpperCase();
  if (!weekday || !month || !day || !hour || !minute) return null;
  return {
    dateLabel: weekday + " " + month + " " + day,
    timeLabel: hour + ":" + minute + " " + dayPeriod + " ET"
  };
}

// Mirrors functions/lib/dynamic.js's gameDayBannerTitle exactly --
// isPreseason distinguishes a real matchup from an exhibition game
// found via the next-season fallback (MLB's own preseason IS Spring
// Training).
export function gameDayBannerTitle(sport, league, isPreseason) {
  if (isPreseason && sport === "baseball" && league === "mlb") return "SPRING TRAINING";
  const name = LEAGUE_DISPLAY_NAME[sport + "/" + league];
  if (isPreseason) return name ? name + " PRESEASON" : "PRESEASON";
  return name ? name + " GAME DAY" : "GAME DAY";
}

export function fitBannerFontSize(ctx, text, maxWidth, family, maxSize, minSize) {
  for (let size = maxSize; size > minSize; size--) {
    ctx.font = size + "px " + family;
    if (ctx.measureText(text).width <= maxWidth) return size;
  }
  ctx.font = minSize + "px " + family;
  return minSize;
}

// ================= Photo pipeline helpers (dither + line-art), used by
// ditheredLogoCanvasOpaque/ditheredArtCoverCanvasClient below too. =====
export function toGrayscale(imgData, width, height) {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = imgData[i * 4], g = imgData[i * 4 + 1], b = imgData[i * 4 + 2];
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return gray;
}

// Separable 5-tap binomial blur (approximates a Gaussian, sigma ~1) --
// smooths away skin/fabric/JPEG texture before it can register as edges.
export function gaussianBlur(gray, width, height) {
  const kernel = [1, 4, 6, 4, 1];
  const kernelSum = 16;
  const clamp = (v, max) => v < 0 ? 0 : (v >= max ? max - 1 : v);
  const horizontal = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) {
        sum += gray[y * width + clamp(x + k, width)] * kernel[k + 2];
      }
      horizontal[y * width + x] = sum / kernelSum;
    }
  }
  const blurred = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) {
        sum += horizontal[clamp(y + k, height) * width + x] * kernel[k + 2];
      }
      blurred[y * width + x] = sum / kernelSum;
    }
  }
  return blurred;
}

// Sobel gradient magnitude plus direction, quantized to the 4 angles
// non-maximum suppression needs (0°, 45°, 90°, 135°).
export function sobelGradients(gray, width, height) {
  const magnitude = new Float32Array(width * height);
  const direction = new Uint8Array(width * height);
  const gx = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
  const gy = [-1, -2, -1, 0, 0, 0, 1, 2, 1];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let sx = 0, sy = 0, k = 0;
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const v = gray[(y + ky) * width + (x + kx)];
          sx += v * gx[k];
          sy += v * gy[k];
          k++;
        }
      }
      const i = y * width + x;
      magnitude[i] = Math.sqrt(sx * sx + sy * sy);
      let angle = Math.atan2(sy, sx) * (180 / Math.PI);
      if (angle < 0) angle += 180;
      direction[i] = (angle < 22.5 || angle >= 157.5) ? 0 // horizontal
        : (angle < 67.5) ? 1 // 45°
        : (angle < 112.5) ? 2 // vertical
        : 3; // 135°
    }
  }
  return { magnitude, direction };
}

// Thins fat gradient blobs down to 1px-wide ridge lines by keeping only
// pixels that are a local maximum along their own gradient direction.
export function nonMaxSuppression(magnitude, direction, width, height) {
  const out = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const m = magnitude[i];
      if (m === 0) continue;
      let n1, n2;
      switch (direction[i]) {
        case 0: n1 = magnitude[i - 1]; n2 = magnitude[i + 1]; break;
        case 1: n1 = magnitude[i - width + 1]; n2 = magnitude[i + width - 1]; break;
        case 2: n1 = magnitude[i - width]; n2 = magnitude[i + width]; break;
        default: n1 = magnitude[i - width - 1]; n2 = magnitude[i + width + 1]; break;
      }
      out[i] = (m >= n1 && m >= n2) ? m : 0;
    }
  }
  return out;
}

// Sorts this photo's own edge strengths once so thresholds can be picked
// as a percentile of ITS distribution, not one fixed number that only
// works for some photos' contrast.
export function sortedEdgeStrengths(suppressed) {
  const values = [];
  for (let i = 0; i < suppressed.length; i++) {
    if (suppressed[i] > 0) values.push(suppressed[i]);
  }
  values.sort((a, b) => a - b);
  return values;
}

// Maps the Line Detail slider (10-150, default 50) to a percentile of
// this photo's edge strengths -- bounded 30th-75th percentile, biased
// toward keeping a lot of edges (a fuller, denser sketch) rather than a
// sparse clean outline, while hysteresis still drops isolated noise.
export function thresholdsForSensitivity(sortedValues, sensitivity) {
  if (!sortedValues.length) return { high: 1, low: 1 };
  const percentile = 30 + (sensitivity - 10) * (75 - 30) / (150 - 10);
  const idx = Math.min(sortedValues.length - 1, Math.floor(sortedValues.length * percentile / 100));
  const high = sortedValues[idx];
  return { high, low: high * 0.4 };
}

// Thickens the thinned 1px edge lines back into bolder pencil-like
// strokes -- NMS/hysteresis alone leave hairline edges that read as too
// sparse/technical for a hand-drawn sketch look.
export function dilateEdges(edges, width, height) {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (edges[i]) { out[i] = 1; continue; }
      for (let dy = -1; dy <= 1 && !out[i]; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          if (edges[ny * width + nx]) { out[i] = 1; break; }
        }
      }
    }
  }
  return out;
}

// Hysteresis: keeps every "strong" edge, plus any "weak" edge connected
// to a strong one -- this is what drops isolated noise specks while
// preserving faint-but-real contour lines that touch a strong edge.
export function hysteresis(suppressed, width, height, highThreshold, lowThreshold) {
  const edges = new Uint8Array(width * height);
  const stack = [];
  for (let i = 0; i < suppressed.length; i++) {
    if (suppressed[i] >= highThreshold) {
      edges[i] = 1;
      stack.push(i);
    }
  }
  while (stack.length) {
    const i = stack.pop();
    const x = i % width, y = (i / width) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const ni = ny * width + nx;
        if (!edges[ni] && suppressed[ni] >= lowThreshold) {
          edges[ni] = 1;
          stack.push(ni);
        }
      }
    }
  }
  return edges;
}

export function edgesToCanvas(edges, width, height) {
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const outCtx = out.getContext("2d");
  const imgOut = outCtx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const isEdge = !!edges[i];
    // Black edge line, fully opaque; everywhere else transparent instead
    // of opaque white, so the photo's "background" doesn't paint over
    // whatever else is stamped underneath it.
    imgOut.data[i * 4] = 0;
    imgOut.data[i * 4 + 1] = 0;
    imgOut.data[i * 4 + 2] = 0;
    imgOut.data[i * 4 + 3] = isEdge ? 255 : 0;
  }
  outCtx.putImageData(imgOut, 0, 0);
  return out;
}

// ================= Dithering: the "Normal" photo style. Where Sketch
// traces edges/outlines, this converts the WHOLE photo into a 1-bit
// pattern of black/white pixels whose local density stands in for
// brightness -- closer to how the original photo actually looked,
// instead of a line drawing of it. =================

// Atkinson (classic Mac look): only diffuses 6/8 of the error and
// drops the rest, which biases the result lighter/higher-contrast with
// sparser, punchier dots than a straight Floyd-Steinberg dither would.
export function ditherAtkinson(gray, width, height) {
  const buf = Float32Array.from(gray);
  const bits = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const oldVal = buf[i];
      const newVal = oldVal < 128 ? 0 : 255;
      bits[i] = newVal === 0 ? 1 : 0;
      const err = (oldVal - newVal) / 8;
      if (x + 1 < width) buf[i + 1] += err;
      if (x + 2 < width) buf[i + 2] += err;
      if (y + 1 < height) {
        if (x > 0) buf[i + width - 1] += err;
        buf[i + width] += err;
        if (x + 1 < width) buf[i + width + 1] += err;
      }
      if (y + 2 < height) buf[i + 2 * width] += err;
    }
  }
  return bits;
}

export function ditherToCanvas(bits, width, height) {
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const outCtx = out.getContext("2d");
  const imgOut = outCtx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const isInk = !!bits[i];
    // Dither dot, fully opaque; everywhere else transparent instead of
    // opaque white, so the photo's "background" doesn't paint over
    // whatever else is stamped underneath it.
    imgOut.data[i * 4] = 0;
    imgOut.data[i * 4 + 1] = 0;
    imgOut.data[i * 4 + 2] = 0;
    imgOut.data[i * 4 + 3] = isInk ? 255 : 0;
  }
  outCtx.putImageData(imgOut, 0, 0);
  return out;
}

// Pads sourceImage onto a white size x size square (preserving aspect
// ratio) and dithers it, same as the server's ditheredLogoCanvas --
// opaque output (no transparency needed, drawn directly onto the card's
// white background), reusing the same toGrayscale/ditherAtkinson the
// Photo tool's "Normal Photo" style already uses below.
export function ditheredLogoCanvasOpaque(sourceImage, size) {
  const padded = document.createElement("canvas");
  padded.width = size;
  padded.height = size;
  const pctx = padded.getContext("2d");
  pctx.fillStyle = "#fff";
  pctx.fillRect(0, 0, size, size);
  const pad = size * 0.08;
  const scale = Math.min((size - pad * 2) / sourceImage.width, (size - pad * 2) / sourceImage.height);
  const w = sourceImage.width * scale, h = sourceImage.height * scale;
  pctx.drawImage(sourceImage, (size - w) / 2, (size - h) / 2, w, h);

  const imgData = pctx.getImageData(0, 0, size, size).data;
  const gray = toGrayscale(imgData, size, size);
  const bits = ditherAtkinson(gray, size, size);

  const out = document.createElement("canvas");
  out.width = size;
  out.height = size;
  const octx = out.getContext("2d");
  const id = octx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = bits[i] ? 0 : 255;
    id.data[i * 4] = v; id.data[i * 4 + 1] = v; id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255;
  }
  octx.putImageData(id, 0, 0);
  return out;
}

// Fills a width x height canvas EDGE TO EDGE with sourceImage --
// cover-fit (scales by the LARGER ratio, cropping whatever overflows,
// never padding with white), mirroring ditheredArtCoverCanvas in
// lib/dynamic.js exactly. Unlike ditheredLogoCanvasOpaque above (a
// contain-fit square, right for a logo that must never be cropped),
// Beach Buddy's full-bleed art card needs the opposite tradeoff -- see
// drawBeachBuddyArtCardClient's own comment for why.
export function ditheredArtCoverCanvasClient(sourceImage, width, height) {
  const padded = document.createElement("canvas");
  padded.width = width;
  padded.height = height;
  const pctx = padded.getContext("2d");
  pctx.fillStyle = "#fff";
  pctx.fillRect(0, 0, width, height);
  const scale = Math.max(width / sourceImage.width, height / sourceImage.height);
  const w = sourceImage.width * scale, h = sourceImage.height * scale;
  pctx.drawImage(sourceImage, (width - w) / 2, (height - h) / 2, w, h);

  const imgData = pctx.getImageData(0, 0, width, height).data;
  const gray = toGrayscale(imgData, width, height);
  const bits = ditherAtkinson(gray, width, height);

  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const octx = out.getContext("2d");
  const id = octx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const v = bits[i] ? 0 : 255;
    id.data[i * 4] = v; id.data[i * 4 + 1] = v; id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255;
  }
  octx.putImageData(id, 0, 0);
  return out;
}

// Fetches a team logo through espnProxy's "logo" kind (needed for
// CORS-clean pixel access -- see the comment above ESPN_PROXY_BASE) and
// dithers it. A fetch()-then-blob-URL image never taints the canvas
// regardless of the ORIGINAL image's own CORS headers, since the blob
// URL itself is same-origin as far as the canvas is concerned -- that's
// what makes this safe to read pixels from at all. Returns null on ANY
// failure (missing URL, network error, bad status, decode error) rather
// than breaking the whole card over one missing logo.
export async function fetchDitheredLogoClient(url, size) {
  if (!url) return null;
  let objectUrl = null;
  try {
    const resp = await fetch(ESPN_PROXY_BASE + "?kind=logo&url=" + encodeURIComponent(url));
    if (!resp.ok) return null;
    const blob = await resp.blob();
    objectUrl = URL.createObjectURL(blob);
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error("logo image failed to decode"));
      im.src = objectUrl;
    });
    return ditheredLogoCanvasOpaque(img, size);
  } catch (err) {
    return null;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

// Draws one edge-to-edge line -- dateLabel, then venue (if given) at a
// LARGER size than the rest, then timeLabel -- all sharing one
// baseline. Mirrors functions/lib/dynamic.js's drawGameLine exactly;
// see the comment there for why fitBannerFontSize (single string,
// single size) can't do this and how the lockstep shrink works.
export function drawGameLine(ctx, w, dateLabel, venue, timeLabel, maxWidth, y) {
  const family = "Georgia, serif";
  const sep = "  ·  ";
  let dateSize = 20;
  let venueSize, totalWidth, sepWidth, dateWidth, venueWidth, timeWidth;
  for (;;) {
    venueSize = dateSize + VENUE_SIZE_BOOST;
    ctx.font = "bold " + dateSize + "px " + family;
    sepWidth = ctx.measureText(sep).width;
    dateWidth = ctx.measureText(dateLabel).width;
    timeWidth = ctx.measureText(timeLabel).width;
    venueWidth = 0;
    if (venue) {
      ctx.font = "bold " + venueSize + "px " + family;
      venueWidth = ctx.measureText(venue).width;
    }
    const segCount = venue ? 3 : 2;
    totalWidth = dateWidth + timeWidth + venueWidth + sepWidth * (segCount - 1);
    if (totalWidth <= maxWidth || dateSize <= MIN_DATE_SIZE) break;
    dateSize--;
  }

  const prevAlign = ctx.textAlign;
  ctx.textAlign = "left";
  let x = w / 2 - totalWidth / 2;

  ctx.font = "bold " + dateSize + "px " + family;
  ctx.fillText(dateLabel, x, y);
  x += dateWidth;

  if (venue) {
    ctx.fillText(sep, x, y);
    x += sepWidth;
    ctx.font = "bold " + venueSize + "px " + family;
    ctx.fillText(venue, x, y);
    x += venueWidth;
    ctx.font = "bold " + dateSize + "px " + family;
  }
  ctx.fillText(sep, x, y);
  x += sepWidth;
  ctx.fillText(timeLabel, x, y);

  ctx.textAlign = prevAlign;
}

// Mirrors functions/lib/dynamic.js's record-placement helpers exactly
// -- see the "Game Day card: record placement" comment there for the
// full reasoning (over-the-logo when there's genuine room, else folded
// into the headline with padding that gives way before font size does).
export function fitRecordOverLogoClient(ctx, text, gapAvailable) {
  const usable = gapAvailable - RECORD_OVER_LOGO_CLEARANCE;
  if (usable <= 0) return null;
  for (let size = RECORD_OVER_LOGO_MAX_SIZE; size >= RECORD_OVER_LOGO_MIN_SIZE; size--) {
    ctx.font = "bold " + size + "px Georgia, serif";
    if (ctx.measureText(text).width <= Math.min(usable, LOGO_SIZE)) return size;
  }
  return null;
}

export function buildPaddedRecordHeadlineClient(ctx, base, myRecord, oppRecord, maxWidth) {
  const build = (pad) => {
    const sep = " ".repeat(pad) + "·" + " ".repeat(pad);
    return (myRecord ? myRecord + sep : "") + base + (oppRecord ? sep + oppRecord : "");
  };
  ctx.font = "24px 'Bungee', sans-serif";
  for (let pad = RECORD_PAD_MAX; pad > RECORD_PAD_MIN; pad--) {
    const headline = build(pad);
    if (ctx.measureText(headline).width <= maxWidth) return { headline, size: 24 };
  }
  const headline = build(RECORD_PAD_MIN);
  const size = fitBannerFontSize(ctx, headline, maxWidth, "'Bungee', sans-serif", 24, 16);
  return { headline, size };
}

// Full-screen layout: solid black title banner in white block letters,
// optional logos either side, matchup headline, days-left, and one
// edge-to-edge date/venue/time line -- no drawn border, the board's
// own bezel frames it. Missing optional fields (no logo, unparseable
// date, no venue) are simply skipped, same as the server. Explicitly
// resets textBaseline -- unlike the server (a fresh canvas per
// render), this shares its 2d context with whatever layer drew before
// it in the same pass, and drawText above leaves it set to "middle".
// Mirrors functions/lib/dynamic.js's drawGameDayCard exactly -- see
// the comment there for the reasoning behind each band.
export function drawGameDayCardClient(ctx, card) {
  const w = CANVAS_WIDTH, h = CANVAS_HEIGHT;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  const bannerTitle = card.bannerTitle || "GAME DAY";
  const bannerSize = fitBannerFontSize(ctx, bannerTitle, w - 40, "'Bungee', sans-serif", 24, 14);
  ctx.fillText(bannerTitle, w / 2, BANNER_HEIGHT / 2 + Math.round(bannerSize * 0.35));

  // Logos drawn BEFORE the headline text -- see the comment in
  // functions/lib/dynamic.js's drawGameDayCard: ditheredLogoCanvasOpaque
  // produces a fully opaque square, so whichever of these two draws
  // last wins any pixel they both touch, and a long headline can
  // genuinely reach into a logo's bounding box up here. Drawing the
  // logos first means the headline's ink always wins that overlap
  // instead of the logo silently erasing it.
  const bodyMidY = BANNER_HEIGHT + (h - BANNER_HEIGHT) / 2;
  if (card.myLogo) ctx.drawImage(card.myLogo, LOGO_MARGIN, bodyMidY - LOGO_SIZE / 2, LOGO_SIZE, LOGO_SIZE);
  if (card.oppLogo) ctx.drawImage(card.oppLogo, w - LOGO_MARGIN - LOGO_SIZE, bodyMidY - LOGO_SIZE / 2, LOGO_SIZE, LOGO_SIZE);

  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  const headlineMaxWidth = w - 40;
  const headlineY = (size) => BANNER_HEIGHT + 4 + size;

  if (card.myRecord || card.oppRecord) {
    const headlineSize = fitBannerFontSize(ctx, card.headline, headlineMaxWidth, "'Bungee', sans-serif", 24, 16);
    ctx.font = headlineSize + "px 'Bungee', sans-serif";
    const headlineWidth = ctx.measureText(card.headline).width;
    const headlineLeftEdge = w / 2 - headlineWidth / 2;
    const headlineRightEdge = w / 2 + headlineWidth / 2;
    const leftGap = headlineLeftEdge - (LOGO_MARGIN + LOGO_SIZE);
    const rightGap = (w - LOGO_MARGIN - LOGO_SIZE) - headlineRightEdge;
    const myFit = card.myRecord ? fitRecordOverLogoClient(ctx, card.myRecord, leftGap) : null;
    const oppFit = card.oppRecord ? fitRecordOverLogoClient(ctx, card.oppRecord, rightGap) : null;
    const bothFit = (!card.myRecord || myFit) && (!card.oppRecord || oppFit);

    if (bothFit) {
      ctx.font = headlineSize + "px 'Bungee', sans-serif";
      ctx.fillText(card.headline, w / 2, headlineY(headlineSize));
      const y = headlineY(headlineSize);
      if (myFit) {
        ctx.font = "bold " + myFit + "px Georgia, serif";
        ctx.fillText(card.myRecord, LOGO_MARGIN + LOGO_SIZE / 2, y);
      }
      if (oppFit) {
        ctx.font = "bold " + oppFit + "px Georgia, serif";
        ctx.fillText(card.oppRecord, w - LOGO_MARGIN - LOGO_SIZE / 2, y);
      }
    } else {
      const { headline, size } = buildPaddedRecordHeadlineClient(ctx, card.headline, card.myRecord, card.oppRecord, headlineMaxWidth);
      ctx.font = size + "px 'Bungee', sans-serif";
      ctx.fillText(headline, w / 2, headlineY(size));
    }
  } else {
    const headlineSize = fitBannerFontSize(ctx, card.headline, headlineMaxWidth, "'Bungee', sans-serif", 24, 16);
    ctx.fillText(card.headline, w / 2, headlineY(headlineSize));
  }

  const daysMaxWidth = w - 2 * (LOGO_MARGIN + LOGO_SIZE) - 20;
  if (card.daysLeft <= 0) {
    const size = fitBannerFontSize(ctx, "TODAY!", daysMaxWidth, "'Bungee', sans-serif", 56, 26);
    ctx.font = size + "px 'Bungee', sans-serif";
    const todayMetrics = ctx.measureText("TODAY!");
    const todayBaseline = bodyMidY - 6 + Math.round(size * 0.35);
    ctx.fillText("TODAY!", w / 2, todayBaseline);

    // Same fixed-gap-off-the-actual-glyph-box technique as the "IN"/
    // "DAY(S)" labels below hang off the big number. Mirrors
    // functions/lib/dynamic.js's drawGameDayCard exactly.
    if (card.winProbabilityPct != null) {
      const GAP = 10;
      const todayTop = todayBaseline - todayMetrics.actualBoundingBoxAscent;
      ctx.font = "bold 20px Georgia, serif";
      const wpText = card.winProbabilityPct + "%WP";
      const wpMetrics = ctx.measureText(wpText);
      ctx.fillText(wpText, w / 2, todayTop - GAP - wpMetrics.actualBoundingBoxDescent);
    }
  } else {
    // Mirrors functions/lib/dynamic.js's equal-gap approach exactly:
    // hang "IN"/"DAY(S)" off the number's own actual glyph box (not an
    // approximated cap-height) plus a fixed gap on each side, so the
    // gap stays equal regardless of how big the number's font ends up.
    const GAP = 10;
    const numberText = String(card.daysLeft);
    const numberSize = fitBannerFontSize(ctx, numberText, daysMaxWidth, "'Bungee', sans-serif", 92, 40);
    ctx.font = numberSize + "px 'Bungee', sans-serif";
    const numMetrics = ctx.measureText(numberText);
    const numHeight = numMetrics.actualBoundingBoxAscent + numMetrics.actualBoundingBoxDescent;
    const numTop = bodyMidY - numHeight / 2;
    const numBaseline = numTop + numMetrics.actualBoundingBoxAscent;
    const numBottom = numBaseline + numMetrics.actualBoundingBoxDescent;
    ctx.fillText(numberText, w / 2, numBaseline);

    // Same slot/size "IN" normally occupies -- when a win probability is
    // available, it replaces "IN" outright rather than adding a new
    // line. Mirrors functions/lib/dynamic.js's drawGameDayCard exactly.
    ctx.font = "bold 20px Georgia, serif";
    const topLabel = card.winProbabilityPct != null ? card.winProbabilityPct + "%WP" : "IN";
    const topLabelMetrics = ctx.measureText(topLabel);
    ctx.fillText(topLabel, w / 2, numTop - GAP - topLabelMetrics.actualBoundingBoxDescent);

    const unitText = card.daysUnit || "DAYS";
    const unitMetrics = ctx.measureText(unitText);
    ctx.fillText(unitText, w / 2, numBottom + GAP + unitMetrics.actualBoundingBoxAscent);
  }

  if (card.dateLabel && card.timeLabel) {
    ctx.fillStyle = "#000";
    drawGameLine(ctx, w, card.dateLabel, card.venue, card.timeLabel, w - 48, h - 14);
  }
}

// Mirrors functions/lib/dynamic.js's drawTeamOffSeasonCard exactly --
// the off-season/no-upcoming-games fallback, now with the team's own
// logo instead of the old bare, overflow-prone "PHILLIES: NO UPCOMING
// GAMES" text line.
export function drawTeamOffSeasonCardClient(ctx, card) {
  const w = CANVAS_WIDTH, h = CANVAS_HEIGHT;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  const bannerTitle = card.bannerTitle || "GAME DAY";
  const bannerSize = fitBannerFontSize(ctx, bannerTitle, w - 40, "'Bungee', sans-serif", 24, 14);
  ctx.fillText(bannerTitle, w / 2, BANNER_HEIGHT / 2 + Math.round(bannerSize * 0.35));

  ctx.fillStyle = "#000";
  const bodyTop = BANNER_HEIGHT, bodyH = h - BANNER_HEIGHT;
  const message = card.message || "NO UPCOMING GAMES";

  if (card.myLogo) {
    const logoSize = 140, gap = 18;
    const msgSize = fitBannerFontSize(ctx, message, w - 60, "Georgia, serif", 24, 14);
    ctx.font = "bold " + msgSize + "px Georgia, serif";
    const msgMetrics = ctx.measureText(message);
    const msgH = msgMetrics.actualBoundingBoxAscent + msgMetrics.actualBoundingBoxDescent;

    const totalH = logoSize + gap + msgH;
    const topPad = Math.max(8, (bodyH - totalH) / 2);
    const logoY = bodyTop + topPad;
    ctx.drawImage(card.myLogo, w / 2 - logoSize / 2, logoY, logoSize, logoSize);

    const msgBaseline = logoY + logoSize + gap + msgMetrics.actualBoundingBoxAscent;
    ctx.fillText(message, w / 2, msgBaseline);
  } else {
    ctx.textBaseline = "middle";
    const msgSize = fitBannerFontSize(ctx, message, w - 60, "Georgia, serif", 32, 14);
    ctx.font = "bold " + msgSize + "px Georgia, serif";
    ctx.fillText(message, w / 2, bodyTop + bodyH / 2);
    ctx.textBaseline = "alphabetic";
  }
}

export function formatTeamText(nextGame, myAbbrev) {
  if (!nextGame) return myAbbrev ? myAbbrev + ": NO UPCOMING GAMES" : "NO UPCOMING GAMES";
  const prefix = myAbbrev ? myAbbrev + " " : "";
  const vsOrAt = nextGame.homeAway === "home" ? "VS" : "@";
  if (nextGame.daysLeft <= 0) return prefix + vsOrAt + " " + nextGame.opponentAbbrev + " TODAY!";
  const unit = nextGame.daysLeft === 1 ? "DAY" : "DAYS";
  return prefix + vsOrAt + " " + nextGame.opponentAbbrev + " IN " + nextGame.daysLeft + " " + unit;
}

export function stickLimb(ctx, origin, angle1, len1, angle2, len2, u) {
  const a1 = (angle1 * Math.PI) / 180;
  const p1 = { x: origin.x + Math.sin(a1) * len1 * u, y: origin.y + Math.cos(a1) * len1 * u };
  const a2 = ((angle1 + angle2) * Math.PI) / 180;
  const p2 = { x: p1.x + Math.sin(a2) * len2 * u, y: p1.y + Math.cos(a2) * len2 * u };
  ctx.beginPath();
  ctx.moveTo(origin.x, origin.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();
  return p2;
}

export function drawStickFigure(ctx, hipX, hipY, u, poseName) {
  const pose = STICK_POSES[poseName] || STICK_POSES.standing;
  ctx.strokeStyle = BUDDY_INK;
  ctx.fillStyle = BUDDY_INK;
  ctx.lineWidth = Math.max(2, u * 0.16);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const rotateRad = ((pose.rotate || 0) * Math.PI) / 180;
  ctx.save();
  ctx.translate(hipX, hipY);
  if (rotateRad) ctx.rotate(rotateRad);

  const lean = (pose.lean || 0) * u;
  const shoulder = { x: lean, y: -STICK_TORSO * u };
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(shoulder.x, shoulder.y);
  ctx.stroke();

  const headR = STICK_HEAD_R * u;
  const headCenter = { x: shoulder.x + lean * 0.3, y: shoulder.y - headR * 1.15 };
  ctx.beginPath();
  ctx.arc(headCenter.x, headCenter.y, headR, 0, Math.PI * 2);
  ctx.stroke();

  const eyeR = Math.max(1, headR * 0.13);
  const eyeDX = headR * 0.36, eyeDY = -headR * 0.04;
  ctx.beginPath();
  ctx.arc(headCenter.x - eyeDX, headCenter.y + eyeDY, eyeR, 0, Math.PI * 2);
  ctx.arc(headCenter.x + eyeDX, headCenter.y + eyeDY, eyeR, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.lineWidth = Math.max(1.5, u * 0.07);
  ctx.arc(headCenter.x, headCenter.y + headR * 0.12, headR * 0.42, 0.12 * Math.PI, 0.88 * Math.PI);
  ctx.stroke();
  ctx.lineWidth = Math.max(2, u * 0.16);

  stickLimb(ctx, shoulder, pose.armL[0], STICK_UPPER, pose.armL[1], STICK_LOWER, u);
  stickLimb(ctx, shoulder, pose.armR[0], STICK_UPPER, pose.armR[1], STICK_LOWER, u);
  stickLimb(ctx, { x: 0, y: 0 }, pose.legL[0], STICK_THIGH, pose.legL[1], STICK_SHIN, u);
  stickLimb(ctx, { x: 0, y: 0 }, pose.legR[0], STICK_THIGH, pose.legR[1], STICK_SHIN, u);

  ctx.restore();
}

export function drawBuddyProp(ctx, kind, x, y, s) {
  ctx.strokeStyle = BUDDY_INK;
  ctx.fillStyle = BUDDY_INK;
  ctx.lineWidth = Math.max(2, s * 0.08);
  ctx.lineCap = "round";
  if (kind === "sun") {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.35, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * s * 0.5, y + Math.sin(a) * s * 0.5);
      ctx.lineTo(x + Math.cos(a) * s * 0.72, y + Math.sin(a) * s * 0.72);
      ctx.stroke();
    }
  } else if (kind === "cloud") {
    ctx.beginPath();
    ctx.arc(x - s * 0.3, y, s * 0.28, Math.PI * 0.5, Math.PI * 1.5);
    ctx.arc(x, y - s * 0.15, s * 0.32, Math.PI, Math.PI * 1.9);
    ctx.arc(x + s * 0.32, y, s * 0.26, Math.PI * 1.4, Math.PI * 0.5);
    ctx.lineTo(x - s * 0.3, y + s * 0.28);
    ctx.closePath();
    ctx.stroke();
  } else if (kind === "moon") {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(x + s * 0.18, y, s * 0.36, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "star") {
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
      const px = x + Math.cos(a) * s * 0.5, py = y + Math.sin(a) * s * 0.5;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  } else if (kind === "wave") {
    ctx.beginPath();
    ctx.moveTo(x - s, y);
    for (let i = -s; i < s; i += s / 4) {
      ctx.quadraticCurveTo(x + i + s / 8, y - s * 0.18, x + i + s / 4, y);
    }
    ctx.stroke();
  } else if (kind === "umbrella") {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.42, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.42, y);
    ctx.lineTo(x + s * 0.42, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y - s * 0.05);
    ctx.lineTo(x, y + s * 0.5);
    ctx.stroke();
  } else if (kind === "windLines") {
    for (let i = 0; i < 3; i++) {
      const yy = y + i * s * 0.28 - s * 0.28;
      ctx.beginPath();
      ctx.moveTo(x - s * 0.5, yy);
      ctx.lineTo(x + s * 0.5 - i * s * 0.1, yy);
      ctx.stroke();
    }
  } else if (kind === "surfboard") {
    ctx.beginPath();
    ctx.ellipse(x, y, s * 0.75, s * 0.16, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.65, y);
    ctx.lineTo(x + s * 0.65, y);
    ctx.stroke();
  } else if (kind === "paddleboard") {
    ctx.beginPath();
    ctx.ellipse(x, y, s * 0.95, s * 0.13, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.85, y);
    ctx.lineTo(x + s * 0.85, y);
    ctx.stroke();
  } else if (kind === "kite") {
    ctx.beginPath();
    ctx.moveTo(x, y - s * 0.45);
    ctx.lineTo(x + s * 0.32, y);
    ctx.lineTo(x, y + s * 0.45);
    ctx.lineTo(x - s * 0.32, y);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.32, y);
    ctx.lineTo(x + s * 0.32, y);
    ctx.moveTo(x, y - s * 0.45);
    ctx.lineTo(x, y + s * 0.45);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.45);
    for (let i = 1; i <= 3; i++) {
      ctx.lineTo(x + (i % 2 ? s * 0.12 : -s * 0.12), y + s * 0.45 + i * s * 0.18);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.15, y + s * 0.45);
    ctx.lineTo(x - s * 0.9, y + s * 1.4);
    ctx.stroke();
  } else if (kind === "fishingRod") {
    ctx.beginPath();
    ctx.moveTo(x - s * 0.3, y - s * 0.3);
    ctx.lineTo(x + s * 0.55, y + s * 0.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + s * 0.55, y + s * 0.35);
    ctx.lineTo(x + s * 0.15, y + s * 1.3);
    ctx.stroke();
  } else if (kind === "bike") {
    const wheelR = s * 0.3;
    ctx.beginPath();
    ctx.arc(x - s * 0.5, y, wheelR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + s * 0.5, y, wheelR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.5, y);
    ctx.lineTo(x, y - s * 0.5);
    ctx.lineTo(x + s * 0.5, y);
    ctx.lineTo(x, y - s * 0.5);
    ctx.moveTo(x - s * 0.15, y - s * 0.65);
    ctx.lineTo(x, y - s * 0.5);
    ctx.stroke();
  } else if (kind === "coffeeCup") {
    ctx.beginPath();
    ctx.rect(x - s * 0.28, y - s * 0.05, s * 0.56, s * 0.4);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + s * 0.28, y + s * 0.15, s * 0.16, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.1, y - s * 0.1);
    ctx.quadraticCurveTo(x - s * 0.18, y - s * 0.3, x - s * 0.05, y - s * 0.45);
    ctx.moveTo(x + s * 0.1, y - s * 0.1);
    ctx.quadraticCurveTo(x + s * 0.02, y - s * 0.3, x + s * 0.15, y - s * 0.45);
    ctx.stroke();
  } else if (kind === "donut") {
    ctx.beginPath();
    ctx.arc(x, y, s * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(x, y, s * 0.12, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "turkey") {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI * 0.12);
    ctx.beginPath();
    ctx.ellipse(0, -s * 0.1, s * 0.28, s * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-s * 0.05, s * 0.2);
    ctx.lineTo(-s * 0.05, s * 0.55);
    ctx.moveTo(s * 0.05, s * 0.2);
    ctx.lineTo(s * 0.05, s * 0.55);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.14, s * 0.55);
    ctx.lineTo(s * 0.14, s * 0.55);
    ctx.stroke();
    ctx.restore();
  } else if (kind === "rainDrops") {
    for (let i = 0; i < 5; i++) {
      const dx = (i - 2) * s * 0.16;
      const dy0 = (i % 2) * s * 0.12;
      ctx.beginPath();
      ctx.moveTo(x + dx, y + dy0 - s * 0.15);
      ctx.lineTo(x + dx - s * 0.1, y + dy0 + s * 1.3);
      ctx.stroke();
    }
  }
}

// Mirrors moodForBeachData in functions/lib/dynamic.js exactly --
// including the business-hours (10am-4:30pm local) forecast window it
// judges rain/wind/swell/tide against instead of the literal instant
// `now` happens to be, with tonight's moon as a last-resort fallback.
// See that function's own comment for the full reasoning.
// U.S. Thanksgiving: the fourth Thursday of November, checked
// against the device's own LOCAL calendar date (data.timeZone), not
// raw UTC -- mirrors isThanksgiving in functions/lib/dynamic.js
// exactly.
export function isThanksgivingClient(at, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric", weekday: "short" }).formatToParts(at);
  const get = (type) => parts.find((p) => p.type === type).value;
  if (get("weekday") !== "Thu" || Number(get("month")) !== 11) return false;
  const day = Number(get("day"));
  return day >= 22 && day <= 28;
}

export function moodForBeachDataClient(data, now) {
  const at = now || new Date();
  const nowMs = at.getTime();
  const weather = data.weather || {};

  // One day a year, Buddy's doing one thing: see the matching
  // comment in moodForBeachData (lib/dynamic.js) for why rain always
  // shows here regardless of the real forecast.
  if (isThanksgivingClient(at, data.timeZone || "America/New_York")) {
    return { pose: "turkey", headline: "HAPPY THANKSGIVING", sub: null, props: ["turkey", "rainDrops"] };
  }
  const bhStartMs = data.businessHoursStart ? new Date(data.businessHoursStart.t).getTime() : null;
  const bhEndMs = data.businessHoursEnd ? new Date(data.businessHoursEnd.t).getTime() : null;
  const overlapsBusinessHours = (startMs, endMs) => bhStartMs != null && bhEndMs != null && startMs <= bhEndMs && endMs >= bhStartMs;
  const sunny = weather.businessHoursCloudCoverPct != null && weather.businessHoursCloudCoverPct <= 20;
  // Once business hours have actually elapsed for today, none of the
  // business-hours-forecast branches below should still fire -- see
  // businessHoursOver's own comment in moodForBeachData (lib/dynamic.js)
  // for the live bug this fixes (a stale afternoon tide + a big sun
  // still showing at night).
  const businessHoursOver = bhEndMs != null && nowMs > bhEndMs;

  const rainWindows = weather.rainWindows || [];
  const businessRain = !businessHoursOver && rainWindows.find((w) => overlapsBusinessHours(new Date(w.start).getTime(), new Date(w.end).getTime()));
  if (businessRain) {
    const activeNow = nowMs >= new Date(businessRain.start).getTime() && nowMs <= new Date(businessRain.end).getTime();
    return {
      pose: "umbrella",
      headline: activeNow ? "RAINY DAY" : "RAIN LATER",
      sub: businessRain.label.replace("RAIN LIKELY ", ""),
      props: ["umbrella"]
    };
  }

  const windRamp = !businessHoursOver && weather.windRamp;
  const bhWindMph = weather.businessHoursWind ? weather.businessHoursWind.mph : null;
  if (windRamp || (!businessHoursOver && bhWindMph != null && bhWindMph >= 20)) {
    return {
      pose: "windy",
      headline: "WINDY",
      sub: windRamp ? windRamp.gustMph + " MPH GUSTS" : bhWindMph + " MPH",
      props: ["kite"]
    };
  }

  const bhSwellFt = weather.businessHoursSwell ? weather.businessHoursSwell.heightFt : null;
  if (!businessHoursOver && bhSwellFt != null && bhSwellFt >= 3) {
    return { pose: "surfing", headline: "SURF'S UP", sub: bhSwellFt + " FT SWELL", props: ["surfboard"] };
  }

  if (!businessHoursOver && bhSwellFt != null && bhSwellFt <= 2 && bhWindMph != null && bhWindMph < 12) {
    const props = ["paddleboard"];
    if (sunny) props.push("sun");
    return { pose: "paddleboard", headline: "PADDLE DAY", sub: bhWindMph + " MPH WIND", props };
  }

  const extrema = data.tideExtrema || [];
  const businessTides = !businessHoursOver && bhStartMs != null && bhEndMs != null
    ? extrema.filter((e) => { const t = new Date(e.t).getTime(); return t >= bhStartMs && t <= bhEndMs; })
    : [];
  const headlineTide = businessTides.length ? businessTides[businessTides.length - 1] : null;
  if (headlineTide) {
    const props = ["wave"];
    if (sunny) props.push("sun");
    return {
      pose: headlineTide.isHigh ? "pointing" : "lounging",
      headline: (headlineTide.isHigh ? "HIGH TIDE " : "LOW TIDE ") + headlineTide.label,
      sub: null,
      props
    };
  }

  const SUNRISE_SUNSET_WINDOW_MS = 40 * 60000;
  if (data.sunrise && Math.abs(nowMs - new Date(data.sunrise.t).getTime()) <= SUNRISE_SUNSET_WINDOW_MS) {
    return { pose: "sunrise", headline: "SUNRISE " + data.sunrise.label, sub: null, props: ["sun"] };
  }
  if (data.sunset && Math.abs(nowMs - new Date(data.sunset.t).getTime()) <= SUNRISE_SUNSET_WINDOW_MS) {
    return { pose: "sunset", headline: "SUNSET " + data.sunset.label, sub: null, props: ["sun"] };
  }

  const daytime = !!(data.sunrise && data.sunset && nowMs >= new Date(data.sunrise.t).getTime() && nowMs <= new Date(data.sunset.t).getTime());
  if (!daytime) {
    const upcomingEvents = [
      data.moon.rise && { label: "MOONRISE " + data.moon.rise.label, t: data.moon.rise.t },
      data.moon.set && { label: "MOONSET " + data.moon.set.label, t: data.moon.set.t },
      data.sunrise && { label: "SUNRISE " + data.sunrise.label, t: data.sunrise.t }
    ].filter(Boolean).filter((e) => new Date(e.t).getTime() > nowMs).sort((a, b) => new Date(a.t).getTime() - new Date(b.t).getTime());
    const nextEvent = upcomingEvents.length ? upcomingEvents[0] : null;

    return {
      pose: "stargazing",
      headline: (data.moon.phaseName || "CLEAR NIGHT").toUpperCase(),
      sub: sunny ? "CLEAR SKIES, GREAT FOR STARGAZING" : (nextEvent ? nextEvent.label : null),
      props: ["moon", "star"]
    };
  }

  if (data.fishingScore === "Good" || data.fishingScore === "Excellent") {
    return {
      pose: "fishing",
      headline: (data.fishingScore === "Excellent" ? "EXCELLENT" : "GOOD") + " FISHING",
      sub: null,
      props: ["fishingRod"]
    };
  }

  const CALM_DAY_VARIANTS = [
    { pose: "lounging", headline: "PERFECT DAY", props: [] },
    { pose: "biking", headline: "BIKE RIDE", props: ["bike"] },
    { pose: "coffee", headline: "COFFEE & DONUTS", props: ["coffeeCup", "donut"] }
  ];
  const dayNumber = Math.floor(nowMs / 86400000);
  const variant = CALM_DAY_VARIANTS[dayNumber % CALM_DAY_VARIANTS.length];
  return {
    pose: variant.pose,
    headline: variant.headline,
    sub: weather.waterTempF != null ? "WATER " + weather.waterTempF + "°F" : null,
    props: sunny ? variant.props.concat(["sun"]) : variant.props
  };
}

// Mirrors drawBeachBuddyHeadline in lib/dynamic.js exactly (see the
// comment above drawGameDayCardClient for why textBaseline is reset
// here) -- no black banner, one big headline, an optional subline.
// Shared by both card variants below, same as the server.
export function drawBeachBuddyHeadlineClient(ctx, mood) {
  const w = CANVAS_WIDTH;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = BUDDY_INK;
  ctx.textAlign = "center";
  const headlineSize = fitBannerFontSize(ctx, mood.headline, w - 48, "'Bungee', sans-serif", 52, 30);
  ctx.font = headlineSize + "px 'Bungee', sans-serif";
  ctx.fillText(mood.headline, w / 2, 54);

  if (mood.sub) {
    ctx.font = "bold 20px Georgia, serif";
    ctx.fillText(mood.sub, w / 2, 82);
  }
}

// The procedural vector-line fallback -- used whenever the real
// Imagen art isn't loaded yet (or failed). Mirrors drawBeachBuddyCard
// in lib/dynamic.js exactly.
export function drawBeachBuddyCardClient(ctx, mood) {
  drawBeachBuddyHeadlineClient(ctx, mood);

  const w = CANVAS_WIDTH;
  const hipX = w / 2, hipY = 195, u = 40;
  drawStickFigure(ctx, hipX, hipY, u, mood.pose);

  (mood.props || []).forEach((kind) => {
    const off = BUDDY_PROP_OFFSET[kind] || { dx: 1.5, dy: -1 };
    const size = kind === "sun" ? u * 2.6 : u * 1.7;
    drawBuddyProp(ctx, kind, hipX + off.dx * u, hipY + off.dy * u, size);
  });
}

// The REAL Imagen illustration, fetched live through imagenProxy (see
// fetchBeachBuddyArtClient/loadBeachBuddyLayer below) -- mirrors
// drawBeachBuddyArtCard in lib/dynamic.js's full-bleed banner layout
// exactly, NOT drawBeachBuddyHeadlineClient's banner-less one (see that
// function's own comment for why the art card needs a real banner).
// `artCanvas` is already dithered (once, when fetched -- see
// fetchBeachBuddyArtClient) rather than re-dithered on every redraw,
// same reasoning Team's myLogo/oppLogo canvases already use for
// drawGameDayCardClient.
export function drawBeachBuddyArtCardClient(ctx, mood, artCanvas) {
  const w = CANVAS_WIDTH, h = CANVAS_HEIGHT;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  const headlineText = mood.sub ? mood.headline + "  ·  " + mood.sub : mood.headline;
  const headlineSize = fitBannerFontSize(ctx, headlineText, w - 40, "'Bungee', sans-serif", 24, 14);
  ctx.font = headlineSize + "px 'Bungee', sans-serif";
  ctx.fillText(headlineText, w / 2, BANNER_HEIGHT / 2 + Math.round(headlineSize * 0.35));
  ctx.drawImage(artCanvas, 0, BANNER_HEIGHT);
}

// Fetches the REAL Imagen illustration for `pose` (+ `sunny`, so the
// right cached variant comes back -- see cacheKeyForMood in
// lib/imagen.js) through imagenProxy (same CORS reasoning as
// fetchDitheredLogoClient above -- a script-initiated fetch() straight
// to Vertex AI would need CORS headers it doesn't send) and dithers it
// once, same treatment a team logo already gets. Returns null on ANY
// failure (network error, bad status, decode error, Imagen not set up
// yet on this project) rather than breaking the whole card -- the
// caller falls back to the procedural stick-figure version, same
// degrade-gracefully contract fetchDitheredLogoClient already uses for
// "no logo".
export async function fetchBeachBuddyArtClient(pose, sunny) {
  let objectUrl = null;
  try {
    const resp = await fetch(IMAGEN_PROXY_BASE + "?pose=" + encodeURIComponent(pose) + (sunny ? "&sunny=1" : ""));
    if (!resp.ok) return null;
    const blob = await resp.blob();
    objectUrl = URL.createObjectURL(blob);
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error("Beach Buddy art failed to decode"));
      im.src = objectUrl;
    });
    return ditheredArtCoverCanvasClient(img, CANVAS_WIDTH, CANVAS_HEIGHT - BANNER_HEIGHT);
  } catch (err) {
    return null;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export async function fetchTideCardDataClient(lat, lon, stationId) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon), stationId: String(stationId) });
  const resp = await fetch(ASTRO_PROXY_BASE + "?" + params.toString());
  const data = await resp.json();
  if (!resp.ok) throw new Error((data && data.error) || ("Tide data fetch failed: " + resp.status));
  return data;
}

// astroTimelineProxy is the Timeline card's own lighter proxy (hi/lo
// tides + moon events over a full local midnight-to-midnight window,
// no continuous curve/weather/fishing score -- see the comment above
// fetchTideTimelineData in functions/lib/astro.js for why).
export async function fetchTideTimelineDataClient(lat, lon, stationId) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon), stationId: String(stationId) });
  const resp = await fetch(ASTRO_TIMELINE_PROXY_BASE + "?" + params.toString());
  const data = await resp.json();
  if (!resp.ok) throw new Error((data && data.error) || ("Timeline data fetch failed: " + resp.status));
  return data;
}

// Splits "6:20AM" into "6:20" (mainSize) + "AM" (smaller, ampmSize),
// sharing one baseline -- mirrors drawTimelineTimeSplitAmPm.
export function drawTimelineTimeSplitAmPmClient(ctx, timeStr, x, y, align, mainSize, ampmSize) {
  const m = timeStr.replace(" ", "").match(/^(.*?)(AM|PM)$/);
  if (!m) {
    ctx.font = "bold " + mainSize + "px Georgia, serif";
    ctx.textAlign = align;
    ctx.fillText(timeStr, x, y);
    return;
  }
  const main = m[1], suffix = m[2];
  ctx.font = "bold " + mainSize + "px Georgia, serif";
  const mainWidth = ctx.measureText(main).width;
  ctx.font = "bold " + ampmSize + "px Georgia, serif";
  const suffixWidth = ctx.measureText(suffix).width;
  const totalWidth = mainWidth + suffixWidth;
  let startX;
  if (align === "left") startX = x;
  else if (align === "right") startX = x - totalWidth;
  else startX = x - totalWidth / 2;
  ctx.textAlign = "left";
  ctx.font = "bold " + mainSize + "px Georgia, serif";
  ctx.fillText(main, startX, y);
  ctx.font = "bold " + ampmSize + "px Georgia, serif";
  ctx.fillText(suffix, startX + mainWidth, y);
}

// Mirrors timelineClampAlign/timelineClampX/timelineClampCenterX.
export function timelineClampAlignClient(x) {
  if (x < 90) return "left";
  if (x > CANVAS_WIDTH - 90) return "right";
  return "center";
}
export function timelineClampXClient(x) {
  if (x < 90) return Math.max(x, 4);
  if (x > CANVAS_WIDTH - 90) return Math.min(x, CANVAS_WIDTH - 4);
  return x;
}
export function timelineClampCenterXClient(x, halfWidth) {
  return Math.max(halfWidth + 4, Math.min(x, CANVAS_WIDTH - halfWidth - 4));
}

// Mirrors drawTimelineSunIcon -- deliberately centered exactly on
// sunriseX/sunsetX, never clamped, so the invert pass bisects it.
export function drawTimelineSunIconClient(ctx, cx, cy, r) {
  ctx.save();
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 2;
  const rayCount = 8;
  const rayInner = r + 3;
  const rayOuter = r + 8;
  for (let i = 0; i < rayCount; i++) {
    const angle = (i / rayCount) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * rayInner, cy + Math.sin(angle) * rayInner);
    ctx.lineTo(cx + Math.cos(angle) * rayOuter, cy + Math.sin(angle) * rayOuter);
    ctx.stroke();
  }
  ctx.restore();
}

// Mirrors drawTimelineHLValue -- splits "HIGH 4.7" into "HIGH " (larger,
// bold) + "4.7" (smaller, plain weight) sharing one baseline. Spells out
// HIGH/LOW rather than abbreviating, and drops the "ft" unit -- the card
// only ever shows one unit. Serif, not Bungee -- Bungee's "L" reads
// oddly at this size.
export function drawTimelineHLValueClient(ctx, isHigh, heightFt, x, y, align) {
  const letter = (isHigh ? "HIGH" : "LOW") + " ";
  const value = heightFt.toFixed(1);
  ctx.font = "bold " + TIMELINE_HL_LETTER_SIZE + "px Georgia, serif";
  const letterWidth = ctx.measureText(letter).width;
  ctx.font = TIMELINE_HL_VALUE_SIZE + "px Georgia, serif";
  const valueWidth = ctx.measureText(value).width;
  const totalWidth = letterWidth + valueWidth;
  let startX;
  if (align === "left") startX = x;
  else if (align === "right") startX = x - totalWidth;
  else startX = x - totalWidth / 2;
  ctx.textAlign = "left";
  ctx.font = "bold " + TIMELINE_HL_LETTER_SIZE + "px Georgia, serif";
  ctx.fillText(letter, startX, y);
  ctx.font = TIMELINE_HL_VALUE_SIZE + "px Georgia, serif";
  ctx.fillText(value, startX + letterWidth, y);
}

// Mirrors timelineIsNearMidnightEdge -- reads ex.label ("6:16 AM"/
// "12:23 AM"/"10:15 PM") rather than redoing a timezone lookup.
export function timelineIsNearMidnightEdgeClient(label) {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(label || "");
  if (!m) return false;
  let hour = parseInt(m[1], 10) % 12;
  if (m[3].toUpperCase() === "PM") hour += 12;
  const totalMinutes = hour * 60 + parseInt(m[2], 10);
  return totalMinutes < 3 * 60 + 30 || totalMinutes >= 22 * 60;
}

// Mirrors drawTimelineMoonIcon -- a reversed-fill variant of
// drawMoonIconClient just for this card. See the comment above
// drawTimelineMoonIcon in lib/dynamic.js for why: that function inks the
// dark side and leaves the lit side blank, which reads backwards once
// the night-side invert pass is applied here (a full moon should end up
// white at night, black by day -- the LIT side needs to be what's
// inked). Fills the whole disk black, then paints the same dark-side
// shape drawMoonIconClient would have inked back to OPAQUE white (not
// erased to transparent -- a destination-out erase looks fine live in
// the browser purely because the visible canvas composites against the
// white CSS behind it at display time, but the actual publish path
// (getCompositeCanvas/packTo1Bit) reads the canvas's raw pixel data
// directly, which never sees that CSS compositing. An explicit opaque
// repaint has no such dependency).
export function drawTimelineMoonIconClient(ctx, cx, cy, r, illum, waxing) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#000";
  ctx.fill();

  const k = Math.max(0, Math.min(1, illum));
  const rx = r * Math.abs(1 - 2 * k);
  const gibbous = k > 0.5;
  // See drawMoonIconClient's comment: mirror the waxing construction
  // horizontally for waning instead of flipping the arc-direction
  // boolean by hand.
  ctx.save();
  if (!waxing) {
    ctx.translate(2 * cx, 0);
    ctx.scale(-1, 1);
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, Math.PI / 2, false);
  ctx.ellipse(cx, cy, rx, r, 0, Math.PI / 2, -Math.PI / 2, gibbous);
  ctx.closePath();
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = "#000";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Mirrors TIMELINE_invertNightColumns -- inverts every pixel (RGB, not
// alpha) in the given x-range across the card's full height.
export function timelineInvertNightColumnsClient(ctx, x0, w) {
  if (w <= 0) return;
  const imgData = ctx.getImageData(x0, 0, w, CANVAS_HEIGHT);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 255 - d[i];
    d[i + 1] = 255 - d[i + 1];
    d[i + 2] = 255 - d[i + 2];
  }
  ctx.putImageData(imgData, x0, 0);
}

// Mirrors drawTideTimelineCard exactly.
export function drawTideTimelineCardClient(ctx, card) {
  const w = CANVAS_WIDTH;
  // Unlike the server (compositeAndPack always fills opaque white before
  // calling drawFn), this canvas starts fully transparent -- renderLayers
  // clears it, and the CSS background is what makes it look white on
  // screen. That's fine for every other card here, but this one's
  // invert-the-night-columns step operates on real pixel data (RGB, not
  // alpha) -- inverting a transparent pixel leaves it just as invisible
  // as before, so the night background would never actually turn black.
  // An explicit opaque fill first gives the invert pass real pixels to
  // flip, matching what the server already does.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, CANVAS_HEIGHT);
  const dayStartMs = new Date(card.dayStart).getTime();
  const dayEndMs = new Date(card.dayEnd).getTime();
  function xForTime(iso) {
    const frac = (new Date(iso).getTime() - dayStartMs) / (dayEndMs - dayStartMs);
    return Math.round(frac * w);
  }

  const sunriseX = card.sunrise ? xForTime(card.sunrise.t) : null;
  const sunsetX = card.sunset ? xForTime(card.sunset.t) : null;

  ctx.textBaseline = "alphabetic";

  if (card.sunrise) {
    const align = timelineClampAlignClient(sunriseX);
    const anchorX = timelineClampXClient(sunriseX);
    ctx.fillStyle = "#000";
    drawTimelineTimeSplitAmPmClient(ctx, card.sunrise.label, anchorX, 25, align, TIMELINE_TIME_FONT_SIZE, Math.round(TIMELINE_TIME_FONT_SIZE * TIMELINE_AMPM_RATIO));
    drawTimelineSunIconClient(ctx, sunriseX, 43, TIMELINE_SUN_ICON_R);
  }
  if (card.sunset) {
    const align = timelineClampAlignClient(sunsetX);
    const anchorX = timelineClampXClient(sunsetX);
    ctx.fillStyle = "#000";
    drawTimelineTimeSplitAmPmClient(ctx, card.sunset.label, anchorX, 25, align, TIMELINE_TIME_FONT_SIZE, Math.round(TIMELINE_TIME_FONT_SIZE * TIMELINE_AMPM_RATIO));
    drawTimelineSunIconClient(ctx, sunsetX, 43, TIMELINE_SUN_ICON_R);
  }

  const centerX = (sunriseX != null && sunsetX != null) ? (sunriseX + sunsetX) / 2 : w / 2;
  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  ctx.font = "bold 24px Georgia, serif";
  ctx.fillText(card.townName || "", centerX, 22);
  if (card.dateLabel) {
    ctx.font = "bold 18px Georgia, serif";
    ctx.fillText(card.dateLabel, centerX, 44);
  }

  // Solid opaque black, not translucent -- lets the night-side invert
  // pass turn it genuinely white there instead of a blended gray.
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, TIMELINE_AXIS_Y);
  ctx.lineTo(w, TIMELINE_AXIS_Y);
  ctx.stroke();

  (card.tideExtrema || []).forEach((ex) => {
    const x = xForTime(ex.t);
    const align = timelineClampAlignClient(x);
    const anchorX = timelineClampXClient(x);
    const lineLen = ex.isHigh ? TIMELINE_HIGH_LINE_LEN : TIMELINE_LOW_LINE_LEN;
    const lineTop = TIMELINE_AXIS_Y - lineLen;
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, lineTop);
    ctx.lineTo(x, TIMELINE_AXIS_Y);
    ctx.stroke();

    const timeBaseline = lineTop - 8;
    const valueBaseline = timeBaseline - 30;
    ctx.fillStyle = "#000";
    if (timelineIsNearMidnightEdgeClient(ex.label)) {
      ctx.textAlign = align;
      ctx.font = "bold " + TIMELINE_HL_LETTER_SIZE + "px Georgia, serif";
      ctx.fillText(ex.isHigh ? "H" : "L", anchorX, timeBaseline);
    } else {
      drawTimelineHLValueClient(ctx, ex.isHigh, ex.heightFt, anchorX, valueBaseline, align);
      drawTimelineTimeSplitAmPmClient(ctx, ex.label, anchorX, timeBaseline, align, TIMELINE_TIME_FONT_SIZE, Math.round(TIMELINE_TIME_FONT_SIZE * TIMELINE_AMPM_RATIO));
    }
  });

  (card.moonEvents || []).forEach((ev) => {
    const x = xForTime(ev.t);
    const align = timelineClampAlignClient(x);
    const anchorX = timelineClampXClient(x);

    const lineBottom = TIMELINE_AXIS_Y + 12;
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, TIMELINE_AXIS_Y);
    ctx.lineTo(x, lineBottom);
    ctx.stroke();

    ctx.fillStyle = "#000";
    const timeY = lineBottom + 20;
    drawTimelineTimeSplitAmPmClient(ctx, ev.label, anchorX, timeY, align, TIMELINE_TIME_FONT_SIZE, Math.round(TIMELINE_TIME_FONT_SIZE * TIMELINE_AMPM_RATIO));

    const word = TIMELINE_MOON_WORD[ev.kind] || "";
    ctx.font = "bold " + TIMELINE_WORD_FONT_SIZE + "px Georgia, serif";
    const wordHalfWidth = ctx.measureText(word).width / 2;
    const clusterX = timelineClampCenterXClient(x, wordHalfWidth);

    const iconY = timeY + 9 + TIMELINE_MOON_ICON_R;
    drawTimelineMoonIconClient(ctx, clusterX, iconY, TIMELINE_MOON_ICON_R, card.moonPhase.illumination, card.moonPhase.waxing);

    ctx.textAlign = "center";
    ctx.fillText(word, clusterX, iconY + TIMELINE_MOON_ICON_R + 20);
  });

  if (sunriseX != null && sunsetX != null) {
    timelineInvertNightColumnsClient(ctx, 0, sunriseX);
    timelineInvertNightColumnsClient(ctx, sunsetX, w - sunsetX);
  }
}

// Mirrors formatEventDateLabel in functions/lib/ocnjCard.js exactly --
// see that file's own comment for why this is a plain string split
// rather than a Date/Intl round-trip.
export function formatEventDateLabelClient(dateStr) {
  if (!dateStr) return null;
  const parts = dateStr.split("-");
  if (parts.length !== 3) return null;
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);
  if (!month || !day) return null;
  return month + "/" + day;
}

// Mirrors truncateToFit in functions/lib/beachflag.js exactly -- call
// this AFTER settling on a final font (ctx.font already set) to clip
// with an ellipsis instead of letting it run off the edge of the card.
export function truncateToFitClient(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let truncated = text;
  while (truncated.length > 1 && ctx.measureText(truncated.trim() + "…").width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return truncated.trim() + "…";
}

export function drawOcnjEventsCardClient(ctx, data) {
  const w = CANVAS_WIDTH, h = CANVAS_HEIGHT;
  const rowLastY = h - 24;
  const rowStep = Math.round((rowLastY - OCNJ_ROW_START_Y) / (OCNJ_MAX_ROWS - 1));
  const footerY = h - 10;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const bannerTitle = "EVENTS IN OCEAN CITY, NJ";
  const bannerSize = fitBannerFontSize(ctx, bannerTitle, w - 40, "'Bungee', sans-serif", 30, 20);
  ctx.font = bannerSize + "px 'Bungee', sans-serif";
  ctx.fillText(bannerTitle, w / 2, BANNER_HEIGHT / 2 + Math.round(bannerSize * 0.30));

  if (!data.events.length) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#000";
    ctx.font = "26px Georgia, serif";
    ctx.fillText("No upcoming events found", w / 2, BANNER_HEIGHT + (h - BANNER_HEIGHT) / 2 + 8);
  } else {
    const leftX = 40;
    // Wide enough for "12/25  11:00 AM" (the longest realistic date+time
    // pairing) at this row's font/size without needing its own truncation.
    const timeColWidth = 200;
    const detailX = leftX + timeColWidth;
    const detailMaxWidth = w - detailX - 32;

    let y = OCNJ_ROW_START_Y;
    data.events.forEach((event) => {
      ctx.textAlign = "left";
      ctx.fillStyle = "#000";
      ctx.font = "600 22px Georgia, serif";
      // Date always shows (this card now spans several upcoming days, not
      // just today) -- time joins it when known, e.g. "9/16  6:00 PM".
      const dateTimeParts = [formatEventDateLabelClient(event.date), event.time].filter(Boolean);
      if (dateTimeParts.length) ctx.fillText(dateTimeParts.join("  "), leftX, y);

      const detailParts = [];
      if (event.title) detailParts.push(event.title);
      if (event.location) detailParts.push(event.location);
      const detailText = detailParts.join(" — ");
      if (detailText) {
        ctx.font = "22px Georgia, serif";
        ctx.fillText(truncateToFitClient(ctx, detailText, detailMaxWidth), detailX, y);
      }
      y += rowStep;
    });
  }

  if (data.generatedAtLabel) {
    ctx.textAlign = "right";
    ctx.font = "11px Georgia, serif";
    ctx.fillStyle = "#444";
    const label = "Updated " + data.generatedAtLabel + (data.stale ? " (may be delayed)" : "");
    ctx.fillText(label, w - 24, footerY);
  }
}

export async function fetchOcnjEventsCardDataClient() {
  const resp = await fetch(OCNJ_EVENTS_PROXY_BASE);
  const data = await resp.json();
  if (!resp.ok) throw new Error((data && data.error) || ("OCNJ events fetch failed: " + resp.status));
  return data;
}

// Scales an Image down to a manageable working resolution and draws it
// onto a fresh canvas -- shared by both the initial upload (below) and
// the AI Ink Blot result (runInkBlot), so a large AI-returned image
// gets capped the same way an oversized upload does before it's run
// through gray/dither arrays sized by pixel count.
export function drawToWorkingCanvas(img) {
  const scale = Math.min(1, MAX_WORKING_DIMENSION / Math.max(img.width, img.height));
  const workW = Math.round(img.width * scale);
  const workH = Math.round(img.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = workW;
  canvas.height = workH;
  canvas.getContext("2d").drawImage(img, 0, 0, workW, workH);
  return { canvas, workW, workH };
}

// ================= AI Ink Blot photo style =================
// Sends the uploaded (already downscaled) photo to inkBlotProxy, which
// runs it through Gemini's image-editing path with a single fixed
// prompt ("turn this photo into black and white ink blot style") --
// never anything the browser supplies, same closed-prompt shape as
// Beach Buddy's imagenProxy. The AI result then goes through the exact
// same stageDither() call the "Normal Photo" button already uses --
// this style is "AI first, then the normal process," not a
// replacement for it.
export async function fetchInkBlotArt(dataUrl) {
  const mimeType = dataUrl.slice(5, dataUrl.indexOf(";"));
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const resp = await fetch(INKBLOT_PROXY_BASE, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image: base64, mimeType })
  });
  if (!resp.ok) {
    let message = "Couldn't generate ink blot art right now";
    try {
      const data = await resp.json();
      if (data && data.error) message = data.error;
    } catch (err) { /* use the default message above */ }
    throw new Error(message);
  }
  return resp.blob();
}

export function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Couldn't decode the AI-generated image")); };
    img.src = url;
  });
}

// Adapted from source: the original reads a bare module-scope `inverted`
// variable (the canvas editor's invert-colors toggle) instead of taking
// it as a parameter -- this module has no such global, so it's threaded
// through explicitly here (default false). No other logic changed.
export function packTo1Bit(sourceCanvas, inverted) {
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;
  const sourceCtx = sourceCanvas.getContext("2d");
  const imgData = sourceCtx.getImageData(0, 0, width, height).data;
  const bytesPerRow = Math.ceil(width / 8);
  const packed = new Uint8Array(bytesPerRow * height);
  const threshold = 180;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = imgData[i], g = imgData[i + 1], b = imgData[i + 2];
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      const isBlack = inverted ? luminance > threshold : luminance <= threshold;
      if (isBlack) {
        const byteIndex = y * bytesPerRow + (x >> 3);
        const bitIndex = 7 - (x & 7);
        packed[byteIndex] |= (1 << bitIndex);
      }
    }
  }
  return packed;
}
