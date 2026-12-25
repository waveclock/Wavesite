// Rendering/packing logic for the daily "dynamic layer" regeneration
// job -- kept separate from index.js so it can be unit-tested without a
// live Firebase project (see test/), with every real network call
// (ESPN, NOAA/Open-Meteo, Imagen) injectable so tests never need real
// credentials. Covers every dynamic-layer type published from design:
// "countdown" (a target date), "team" (a sports team's next game,
// rendered as a full "Game Day" card with logos when a game is found),
// "news", "tide", "tideTimeline", "beachBuddy" (see the "Beach Buddy"
// section below -- a single recurring character whose pose is driven by
// real tide/weather data, illustrated by Imagen with a procedural
// vector-line fallback), and the four Local Info subTypes, "beachFlag"
// (lib/beachflag.js), "liveMusic"/"liveMusicMore" (lib/liveMusic.js),
// "ocnjEvents" (lib/ocnjCard.js), and "hurricaneTracker"
// (lib/hurricaneTracker.js).
//
// IMPORTANT: daysUntil(), formatCountdownText(), formatTeamText(),
// findNextGame(), the dithering functions, and drawGameDayCard() are
// deliberately duplicated (not shared via a build step) in
// design/index.html, which is the browser-side code that first
// renders/previews this same content at publish time. If any of these
// change here, they must change there too, or what a customer previewed
// at publish time won't match what the board shows once this job
// redraws it.
"use strict";

const { createCanvas, loadImage, registerFont } = require("canvas");
const path = require("path");
const tzlookup = require("tz-lookup");
const { fetchTideCardData, fetchTideTimelineData, formatLongDate } = require("./astro");
const { OUTBOUND_FETCH_HEADERS } = require("./http");
const { generateBeachBuddyArt } = require("./imagen");
const { fetchBeachFlagCardData, drawBeachFlagCard } = require("./beachflag");
const { fetchBeachDayData, SKY_ICON_BY_WORD } = require("./beachDay");
const { fetchMusicEventsCardData, drawMusicCard } = require("./liveMusic");
const { fetchOcnjEventsCardData, drawOcnjEventsCard } = require("./ocnjCard");
const { fetchHurricaneTrackerCardData, drawHurricaneTrackerCard } = require("./hurricaneTracker");
const { fetchStreetWaterData, drawStreetWaterCard } = require("./streetWater");

const CANVAS_WIDTH = 792;
const CANVAS_HEIGHT = 272;
const BIT_THRESHOLD = 180;
const LOGO_SIZE = 175;
const LOGO_MARGIN = 28;
// Both full-screen cards (Game Day, News) use a solid black title banner
// with white block-letter text instead of a drawn border -- the board's
// own physical bezel already frames the display, so a second drawn
// border was redundant.
const BANNER_HEIGHT = 48;

// fontKey (stored in designs/{id}-dynamic.json, set by the "Serif" /
// "Block" / "Pixel" buttons in design's Countdown tool) -> the family
// name registered below. Kept as a stable short key rather than storing a
// raw CSS font-family string, since browser font-family syntax ("'Bungee',
// sans-serif") isn't what registerFont() needs here. The Game Day card
// (Team tool) doesn't use fontKey at all -- it's a fixed layout, always
// Block for the headline and Serif for everything else, matching the
// approved mockup.
const FONT_FAMILY = {
  serif: "WC Countdown Serif",
  block: "WC Countdown Block",
  pixel: "WC Countdown Pixel",
  // GNU FreeSans Bold -- NOT one of the three display fonts above (those
  // are this app's own card aesthetic). This is the one face Beach Day
  // uses, chosen specifically because it's what the device's own
  // Adafruit GFX FreeSansBold fonts are generated from -- the point of
  // this screen is to read as close as a desktop renderer can get to
  // what the device itself would draw, not to look like the other cards.
  freeSansBold: "WC Beach Day FreeSans"
};

let fontsRegistered = false;
function ensureFontsRegistered() {
  if (fontsRegistered) return;
  const fontsDir = path.join(__dirname, "..", "fonts");
  registerFont(path.join(fontsDir, "PTSerif-Regular.ttf"), { family: FONT_FAMILY.serif, weight: "normal" });
  registerFont(path.join(fontsDir, "PTSerif-Bold.ttf"), { family: FONT_FAMILY.serif, weight: "bold" });
  registerFont(path.join(fontsDir, "Bungee-Regular.ttf"), { family: FONT_FAMILY.block });
  registerFont(path.join(fontsDir, "PressStart2P-Regular.ttf"), { family: FONT_FAMILY.pixel });
  registerFont(path.join(fontsDir, "FreeSansBold.ttf"), { family: FONT_FAMILY.freeSansBold });
  fontsRegistered = true;
}

// ================= Countdown (target-date) type =================

// Calendar-date difference, ignoring time-of-day -- targetDateStr is
// "YYYY-MM-DD". `now` defaults to the function's own current time, in UTC
// (there's no single "local" timezone that makes sense for a server-side
// job covering devices nationwide -- see the design build notes for the
// known tradeoff this introduces: a device very close to its own local
// midnight can be briefly a day ahead/behind of this UTC-dated count).
function daysUntil(targetDateStr, now) {
  const [ty, tm, td] = targetDateStr.split("-").map(Number);
  const target = Date.UTC(ty, tm - 1, td);
  const at = now || new Date();
  const today = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
  return Math.round((target - today) / 86400000);
}

function formatCountdownText(daysLeft, label) {
  const lbl = (label || "").trim().toUpperCase();
  if (daysLeft <= 0) return lbl ? lbl + " TODAY!" : "TODAY!";
  const unit = daysLeft === 1 ? "DAY" : "DAYS";
  return lbl ? daysLeft + " " + unit + " TO " + lbl : daysLeft + " " + unit;
}

// ================= Team (next-game) type =================
//
// Uses ESPN's unofficial "site API" -- not officially documented or
// supported, no key required, same URL shape across every league:
//   GET https://site.api.espn.com/apis/site/v2/sports/{sport}/{league}/teams/{teamId}/schedule
// Response shape (consistent across ESPN's whole site-API surface, widely
// relied on by community tooling; the events/competitors/date/homeAway
// fields below ARE confirmed against live responses -- logo and venue
// field names are NOT, hence extractLogoUrl/extractVenueName trying a
// few plausible shapes and degrading to null rather than guessing wrong):
//   { events: [ { date: "2026-09-14T17:00Z", competitions: [ { venue: {...}, competitors: [
//       { homeAway: "home"|"away", team: { id, abbreviation, shortDisplayName, logo, logos } },
//       { homeAway: "home"|"away", team: { ... } }
//   ] } ] } ] }

const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports";

// Confirmed live: without an explicit seasontype, ESPN's schedule
// endpoint defaults to seasontype=1 (Preseason) -- fine for NFL (which
// has real preseason games), but college football doesn't play a
// preseason at all, so that bucket is just empty (events: []), which
// read as "no upcoming games" even mid-season. seasontype=2 (Regular
// Season) is what a "next game" lookup wants for most of the season.
// seasontype=3 (Postseason) is a separate bucket -- fetchNextGame below
// only asks for it as a fallback once seasontype=2 comes up with no
// upcoming games, confirmed live: a team's regular-season schedule goes
// fully empty once that season concludes, which used to just show "NO
// UPCOMING GAMES" straight through a team's playoff run.
// seasonYear is optional -- only needed to reach a FUTURE season's
// schedule (see fetchNextSeasonGame below), since ESPN's default
// (omitted) season is always "whichever one it currently considers
// current." Appended as a plain &season=YYYY, the same community-
// documented param shape the rest of this file's "unverified but
// widely-documented, degrades gracefully if wrong" ESPN integration
// already leans on elsewhere.
function espnScheduleUrl(sport, league, teamId, seasonType, seasonYear) {
  let url = ESPN_BASE + "/" + sport + "/" + league + "/teams/" + teamId + "/schedule?seasontype=" + (seasonType || 2);
  if (seasonYear) url += "&season=" + seasonYear;
  return url;
}

function espnTeamsUrl(sport, league) {
  return ESPN_BASE + "/" + sport + "/" + league + "/teams?limit=400";
}

// The single-team detail endpoint -- distinct from espnTeamsUrl (the
// whole-league list, used for the picker dropdown) and espnScheduleUrl
// (this team's games, no record on it). This is the one that carries a
// team's current win-loss record, per the same kind of widely-documented
// community knowledge the rest of this ESPN integration is built on --
// NOT itself confirmed against a live response yet (see the Known
// tradeoffs note in the README).
function espnTeamUrl(sport, league, teamId) {
  return ESPN_BASE + "/" + sport + "/" + league + "/teams/" + teamId;
}

// The per-event "summary" endpoint -- distinct from the three above (none
// of which carry a probability). Confirmed live: the community-documented
// predictor.homeTeam/awayTeam.gameProjection fields below DO match a real
// response. ESPN reportedly stops returning a predictor block once a game
// has started/finished (a pregame model has nothing left to project),
// which extractWinProbabilityPct's null-on-missing-field handling already
// covers without any special-casing here.
function espnSummaryUrl(sport, league, eventId) {
  return ESPN_BASE + "/" + sport + "/" + league + "/summary?event=" + eventId;
}

// Same sport/league pairs design's League dropdown offers (and
// ALLOWED_LEAGUES in index.js whitelists) -- used only for the Game Day
// card's banner title ("COLLEGE FOOTBALL GAME DAY" reads as a real
// section header; a bare "NEXT GAME" didn't feel like a hero title). An
// unmapped pair (shouldn't happen, since both sides share this list) just
// falls back to a bare "GAME DAY" rather than showing nothing.
const LEAGUE_DISPLAY_NAME = {
  "football/nfl": "NFL",
  "football/college-football": "COLLEGE FOOTBALL",
  "basketball/nba": "NBA",
  "basketball/womens-college-basketball": "WOMEN'S COLLEGE BASKETBALL",
  "baseball/mlb": "MLB",
  "hockey/nhl": "NHL"
};

// isPreseason distinguishes a real regular/postseason matchup from an
// exhibition game found via fetchNextSeasonGame's preseason bucket --
// MLB's own preseason IS Spring Training, so that case gets its own
// recognizable label instead of implying a real "MLB GAME DAY" contest.
// Every other league just gets "{LEAGUE} PRESEASON" -- still accurate,
// still distinct from a real game day.
function gameDayBannerTitle(sport, league, isPreseason) {
  if (isPreseason && sport === "baseball" && league === "mlb") return "SPRING TRAINING";
  const name = LEAGUE_DISPLAY_NAME[sport + "/" + league];
  if (isPreseason) return name ? name + " PRESEASON" : "PRESEASON";
  return name ? name + " GAME DAY" : "GAME DAY";
}

// Unverified field names (see comment above) -- tries the shapes seen in
// ESPN's teams-list responses (a "logos" array of {href}) and a simpler
// possible "logo" string, falls back to null (no logo drawn) rather than
// guessing wrong and breaking image loading.
function extractLogoUrl(team) {
  if (!team) return null;
  if (typeof team.logo === "string" && team.logo) return team.logo;
  if (Array.isArray(team.logos) && team.logos[0] && team.logos[0].href) return team.logos[0].href;
  return null;
}

function extractVenueName(comp) {
  const v = comp && comp.venue;
  if (!v) return null;
  return v.fullName || v.name || null;
}

// Unverified field name (see espnTeamUrl's comment) -- the single-team
// detail response's team.record.items is documented (community-wide) as
// an array of record breakdowns (overall/home/road/vs. conference, etc),
// each with its own "summary" string like "8-3". Prefers the entry
// explicitly typed "total" (the overall record, what a Game Day card
// actually wants); falls back to the first entry if none is typed that
// way, rather than assuming array order. Returns null on any shape
// mismatch instead of guessing wrong and showing a bogus record.
function extractRecordSummary(team) {
  const items = team && team.record && team.record.items;
  if (!Array.isArray(items) || items.length === 0) return null;
  const total = items.find((it) => it && it.type === "total");
  const chosen = total || items[0];
  return (chosen && typeof chosen.summary === "string" && chosen.summary) || null;
}

// Returns an integer "day index" for d's calendar date in America/New_York
// -- Date.UTC here is just a convenient way to get a single comparable
// integer per Eastern calendar day, NOT a real UTC instant. Exists
// because a night game's raw UTC timestamp routinely lands on the NEXT
// UTC calendar day (8:15 PM EDT Monday is 00:15 UTC Tuesday), which used
// to make daysLeft compare UTC calendar dates while
// formatGameDateTimeParts's date LABEL showed the Eastern one -- the two
// could disagree by a day for any game late enough to cross that UTC
// midnight boundary (confirmed live: an 8:15 PM ET Monday game showed
// "1 DAY" while its own label already read "MON"). Every "how many days
// away" comparison below now goes through this so the countdown can
// never disagree with the label again.
function easternDayIndex(d) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(d);
  const get = (type) => Number((parts.find((p) => p.type === type) || {}).value);
  return Date.UTC(get("year"), get("month") - 1, get("day"));
}

// Finds the earliest event whose calendar date is today-or-later. Returns
// { nextGame: {...} | null, myAbbrev, myLogo }. myAbbrev/myLogo are
// captured from ANY event that includes this team -- even a past one --
// specifically so a genuinely-empty upcoming schedule can still be
// labeled with the team's own name instead of a bare, unattributed
// message. nextGame being null is a real, steady-state off-season case,
// NOT an error -- callers should render it normally, not treat it as a
// failure. Throws only on an actual fetch/parse failure, which callers
// should treat as "try again next run," not "the season is over."
async function findNextGame(events, teamId, now) {
  const at = now || new Date();
  const todayIndex = easternDayIndex(at);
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
      // shortDisplayName ("Marshall", "Eagles") first, NOT abbreviation
      // ("MRSH", "PHI") -- confirmed live: the raw ESPN triCode reads as
      // cryptic on the actual card ("PSU VS MRSH"), where a real team name
      // doesn't need any explanation. abbreviation is still the fallback
      // for a team whose shortDisplayName ESPN doesn't provide.
      myAbbrev = (me.team.shortDisplayName || me.team.abbreviation || me.team.displayName || "").toUpperCase() || null;
    }
    if (!myLogo) myLogo = extractLogoUrl(me.team);

    if (!ev.date) continue;
    const evDate = new Date(ev.date);
    if (isNaN(evDate.getTime())) continue;
    const evDayIndex = easternDayIndex(evDate);
    if (evDayIndex < todayIndex) continue; // already happened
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
  return { nextGame: best, myAbbrev, myLogo };
}

// `fetchImpl` is injectable so tests never make a real network call --
// defaults to the platform global (Node 20's built-in fetch in the actual
// Cloud Function, or a browser's fetch in design).
//
// Deliberately NOT sending OUTBOUND_FETCH_HEADERS here -- this endpoint
// is currently working live without it (headers were tried, then pulled
// off again, then it started working -- see the README timeline), so
// leaving it alone rather than risking a currently-working path while
// fixing a different, still-broken one (the RSS fetch below).
// A game found here is many months out (ESPN's just-published next
// season, or -- for MLB/NFL -- an even earlier preseason/Spring Training
// slate) but still a REAL scheduled game, not a fabricated date -- same
// "duplicate real data, never invent it" rule the rest of this file
// follows. Tries the team's upcoming preseason (seasontype=1, what MLB
// files Spring Training games under -- community-documented, same
// confirmed-live-elsewhere-but-not-here standing as espnTeamUrl) and
// regular season (seasontype=2), across both the current and next
// calendar year (season labeling varies enough by league that trying
// both is simpler and safer than guessing which one a given league
// means), and returns the globally earliest game found across all of
// them. Never throws -- a future season's schedule often genuinely
// isn't published yet, which is a normal steady state (the real
// off-season case fetchNextGame falls back to below), not an error.
async function fetchNextSeasonGame(sport, league, teamId, now, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  const thisYear = (now || new Date()).getUTCFullYear();
  let best = null;
  for (const year of [thisYear, thisYear + 1]) {
    for (const seasonType of [1, 2]) {
      try {
        const resp = await doFetch(espnScheduleUrl(sport, league, teamId, seasonType, year));
        if (!resp.ok) continue;
        const data = await resp.json();
        const found = await findNextGame(data.events, teamId, now);
        if (found.nextGame && (!best || found.nextGame.dayIndex < best.nextGame.dayIndex)) {
          best = Object.assign({}, found, { isPreseason: seasonType === 1 });
        }
      } catch (err) {
        // keep trying the remaining year/seasonType combinations
      }
    }
  }
  return best;
}

async function fetchNextGame(sport, league, teamId, now, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  const resp = await doFetch(espnScheduleUrl(sport, league, teamId));
  if (!resp.ok) throw new Error("ESPN schedule fetch failed: " + resp.status);
  const data = await resp.json();
  const regularSeason = await findNextGame(data.events, teamId, now);
  if (regularSeason.nextGame) return regularSeason;

  let myAbbrev = regularSeason.myAbbrev;
  let myLogo = regularSeason.myLogo;

  // No more regular-season games -- either a real off-season, or the
  // team's in the middle of a postseason run ESPN files under a separate
  // season type (see espnScheduleUrl's comment). One extra request, only
  // when the first one came up empty, keeps the common mid-season case at
  // a single fetch. A failure on THIS request is a nice-to-have layered
  // on top of the real fetch above (which still throws on its own
  // failure same as before) -- it just falls through to the next-season
  // check below, same as an empty postseason result would.
  try {
    const postResp = await doFetch(espnScheduleUrl(sport, league, teamId, 3));
    if (postResp.ok) {
      const postData = await postResp.json();
      const postseason = await findNextGame(postData.events, teamId, now);
      myAbbrev = myAbbrev || postseason.myAbbrev;
      myLogo = myLogo || postseason.myLogo;
      if (postseason.nextGame) return { nextGame: postseason.nextGame, myAbbrev, myLogo };
    }
  } catch (err) {
    // same nice-to-have contract -- fall through to the next-season check.
  }

  // Still nothing in the current season -- look for the earliest game of
  // a FUTURE season ESPN has already published (see fetchNextSeasonGame
  // above). Also a nice-to-have: any failure here degrades to the real
  // off-season result below rather than throwing.
  try {
    const nextSeason = await fetchNextSeasonGame(sport, league, teamId, now, fetchImpl);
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

// A team's win-loss record is a nice-to-have on the Game Day card, not
// load-bearing -- degrades to null on ANY failure (missing teamId,
// network error, bad status, unexpected shape) rather than throwing,
// same contract as fetchDitheredLogo. A missing record just means that
// side's record doesn't render; it should never take down the whole
// card the way a genuine schedule-fetch failure does.
async function fetchTeamRecord(sport, league, teamId, fetchImpl) {
  if (!teamId) return null;
  try {
    const doFetch = fetchImpl || fetch;
    const resp = await doFetch(espnTeamUrl(sport, league, teamId));
    if (!resp.ok) return null;
    const data = await resp.json();
    return extractRecordSummary(data && data.team);
  } catch (err) {
    return null;
  }
}

// Confirmed live (see espnSummaryUrl's comment): the predictor shape is
// { homeTeam: { gameProjection: "62.7" }, awayTeam: { gameProjection:
// "37.3" } }, a percentage as a numeric string. Picks the side matching
// homeAway (the calling team's own side),
// rounds to a whole percent for card display. Returns null on a missing
// predictor block (pregame model not available for this league, or the
// game's already started/finished), a missing side, or a non-numeric
// value -- never a guessed/bogus number.
function extractWinProbabilityPct(predictor, homeAway) {
  const side = predictor && (homeAway === "home" ? predictor.homeTeam : predictor.awayTeam);
  const raw = side && side.gameProjection;
  if (raw == null) return null;
  const pct = parseFloat(raw);
  return isNaN(pct) ? null : Math.round(pct);
}

// A pregame win probability is a nice-to-have, not load-bearing -- same
// degrade-to-null-on-any-failure contract as fetchTeamRecord, never
// throws. No eventId (shouldn't happen once a next game's been found, but
// defensive regardless) just skips the fetch entirely.
async function fetchWinProbability(sport, league, eventId, homeAway, fetchImpl) {
  if (!eventId) return null;
  try {
    const doFetch = fetchImpl || fetch;
    const resp = await doFetch(espnSummaryUrl(sport, league, eventId));
    if (!resp.ok) return null;
    const data = await resp.json();
    return extractWinProbabilityPct(data && data.predictor, homeAway);
  } catch (err) {
    return null;
  }
}

// Plain single-line fallback -- used for the off-season case (no card,
// nothing to show logos/date/venue for) and kept around as the simplest
// possible rendering of a game.
function formatTeamText(nextGame, myAbbrev) {
  if (!nextGame) return myAbbrev ? myAbbrev + ": NO UPCOMING GAMES" : "NO UPCOMING GAMES";
  const prefix = myAbbrev ? myAbbrev + " " : "";
  const vsOrAt = nextGame.homeAway === "home" ? "VS" : "@";
  const daysLeft = nextGame.daysLeft;
  if (daysLeft <= 0) return prefix + vsOrAt + " " + nextGame.opponentAbbrev + " TODAY!";
  const unit = daysLeft === 1 ? "DAY" : "DAYS";
  return prefix + vsOrAt + " " + nextGame.opponentAbbrev + " IN " + daysLeft + " " + unit;
}

// Splits the weekday+date and kickoff time into two separate strings
// (instead of one joined line) so the card's bottom line can draw the
// venue at a larger font size IN BETWEEN them, sharing one baseline --
// see drawGameLine below. Always Eastern time regardless of the device's
// own location, matching how US sports broadcasts/schedules
// conventionally list game times. Returns null on an unparseable date
// rather than showing garbage text.
function formatGameDateTimeParts(isoString) {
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

// ================= News (RSS) type =================
//
// Unlike Countdown/Team, there's no single API that covers "news for any
// US town" -- so rather than maintaining a hand-picked feed per town (or
// even per state, which still wouldn't be genuinely local), the customer
// gives us EITHER a free-text location (we build a Google News RSS search
// URL from it, which works for essentially any place name) OR pastes a
// specific RSS feed URL of their own choosing (their local paper's,
// a Patch.com town feed, whatever) which overrides the location search.
// This is the same "give people the input, don't hardcode a lookup table
// we can't maintain" tradeoff, just resolved differently than ESPN's
// team-id lookup was.
//
// NEITHER of these has been confirmed against a live response the way
// ESPN's schedule shape was (see fetchNextGame's comment) -- this needs
// the same kind of live smoke test ESPN did (paste a real response back)
// before trusting it fully in production.

const GOOGLE_NEWS_RSS_BASE = "https://news.google.com/rss/search";
const MAX_NEWS_HEADLINES = 2; // each gets up to 2 wrapped lines rather than 1 truncated one, see drawNewsCard

// meta.feedUrl is a URL the CUSTOMER types in, then this server fetches
// -- a textbook SSRF shape. The real-world risk that matters here isn't
// "reach some other website" (fetch() only ever speaks http/https, and
// there's nothing sensitive on the open Internet this function has that
// the customer doesn't already have), it's this Cloud Function reaching
// somewhere on Google Cloud's INTERNAL network that trusts requests
// simply for originating from inside it -- most importantly
// 169.254.169.254, the instance metadata endpoint, which can hand back
// this function's own service-account access token to whoever's able to
// make it issue that request. Blocking link-local/private-range IP
// literals closes that off. What this does NOT close off: a hostname
// (not an IP literal) whose DNS only resolves to a private IP at fetch
// time, after this check already passed ("DNS rebinding") -- doing that
// properly means resolving DNS here ourselves and pinning the checked IP
// for the actual request, which isn't implemented yet.
function isPrivateOrLinkLocalHostname(hostname) {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "0.0.0.0" || h === "::1" || h === "[::1]") return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]), b = Number(m[2]);
  if (a === 127) return true; // loopback
  if (a === 10) return true; // RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 169 && b === 254) return true; // link-local, incl. cloud metadata (169.254.169.254)
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT range, sometimes used internally
  return false;
}

function isSafeFetchUrl(urlString) {
  let u;
  try {
    u = new URL(urlString);
  } catch (err) {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  if (isPrivateOrLinkLocalHostname(u.hostname)) return false;
  return true;
}

// Builds the Google News RSS search URL for a free-text location, unless
// the customer pasted a specific feed URL of their own (which always
// wins, but ONLY if it passes isSafeFetchUrl -- an unsafe custom URL is
// treated the same as no custom URL at all, falling back to the location
// search, rather than fetching it anyway or hard-failing the card).
// encodeURIComponent handles the query string; hl/gl/ceid pin the
// results to US English, matching "any US beach town."
function newsFeedUrl(meta) {
  if (meta.feedUrl && isSafeFetchUrl(meta.feedUrl)) return meta.feedUrl;
  const q = encodeURIComponent(meta.location || "");
  return GOOGLE_NEWS_RSS_BASE + "?q=" + q + "&hl=en-US&gl=US&ceid=US:en";
}

// Just enough entity decoding for what actually shows up in real-world
// RSS titles -- not a general XML/HTML entity decoder.
function decodeXmlEntities(text) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

// Google News RSS (and most other news feeds) format every title as
// "Headline text - Source Name" -- on a card this narrow, that trailing
// attribution eats into the one line a headline gets before
// truncateToWidth ellipsizes it, at the expense of the actual headline
// (confirmed live: e.g. "Wildwood Beach Patrol in Wildwood, New
// Jersey,..." was cut off well before the real news, with the source
// name is what got dropped instead). Only strips the LAST " - " split,
// and only if that leaves real text before it, so a hyphen that's
// actually part of the headline (rare, but possible near the end)
// doesn't get mistaken for the separator and eaten too.
function stripFeedSource(title) {
  const idx = title.lastIndexOf(" - ");
  if (idx <= 0) return title;
  return title.slice(0, idx);
}

// Dependency-free RSS 2.0 item/title extractor -- deliberately NOT a
// general XML parser (no dependency for this exists in functions/
// package.json, and RSS's <item>/<title> shape is simple and stable
// enough not to need one). Handles both CDATA-wrapped and plain-encoded
// titles, the two forms real-world feeds actually use. Skips any <item>
// with no title rather than surfacing an empty/garbled headline.
function parseRssHeadlines(xmlText, maxItems) {
  const headlines = [];
  const itemRe = /<item\b[\s\S]*?<\/item>/gi;
  const titleRe = /<title\b[^>]*>([\s\S]*?)<\/title>/i;
  const cdataRe = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/;
  const items = xmlText.match(itemRe) || [];
  for (const item of items) {
    if (headlines.length >= maxItems) break;
    const titleMatch = item.match(titleRe);
    if (!titleMatch) continue;
    const raw = titleMatch[1];
    const cdataMatch = raw.match(cdataRe);
    const decoded = decodeXmlEntities((cdataMatch ? cdataMatch[1] : raw).trim());
    if (decoded) headlines.push(stripFeedSource(decoded));
  }
  return headlines;
}

// `fetchImpl` is injectable so tests never make a real network call, same
// convention as fetchNextGame. Throws on a non-ok response so the caller
// treats it as "try again on the next scheduled run," not "no news" --
// same reasoning as a failed ESPN fetch.
//
// Deliberately NOT sending OUTBOUND_FETCH_HEADERS here, matching
// fetchNextGame/espnProxyHandler's teams/schedule fetch below -- this is
// a deliberate experiment, not a proven fix: confirmed live, Google News
// and NPR both went back to 503/403-blocking this fetch even WITH a
// realistic browser User-Agent, while ESPN's headerless fetch keeps
// working the whole time. This does NOT contradict the earlier fix
// (removing the header once already made things worse, because Node's
// own un-set-header defaults -- "User-Agent: node" -- are a worse bot
// signal than a real one) -- that finding was about Node's defaults
// specifically being bad, not about headers being unnecessary in
// general. Whether removing the header again helps THIS block is
// unconfirmed; it's worth trying because it now matches the one thing
// in this file that's demonstrably still working, not because the
// underlying cause is understood.
async function fetchHeadlines(meta, maxItems, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  const resp = await doFetch(newsFeedUrl(meta));
  if (!resp.ok) throw new Error("RSS feed fetch failed: " + resp.status);
  const xmlText = await resp.text();
  return parseRssHeadlines(xmlText, maxItems);
}

function formatNewsFallbackText(meta) {
  const label = (meta.location || "").trim().toUpperCase();
  return label ? label + ": NO HEADLINES FOUND" : "NO HEADLINES FOUND";
}

// Steps the font size down (never truncating -- a banner title reads
// worse cut off than shrunk) until `text` fits maxWidth at family/weight,
// stopping at minSize even if it still doesn't quite fit. Used for both
// cards' banner titles, which vary a lot in length ("NFL GAME DAY" vs.
// "COLLEGE FOOTBALL GAME DAY", or a customer's own free-text location).
function fitBannerFontSize(ctx, text, maxWidth, family, maxSize, minSize) {
  for (let size = maxSize; size > minSize; size--) {
    ctx.font = size + "px \"" + family + "\"";
    if (ctx.measureText(text).width <= maxWidth) return size;
  }
  ctx.font = minSize + "px \"" + family + "\"";
  return minSize;
}

// Shrinks `text` (appending an ellipsis) until it fits maxWidth at ctx's
// current font -- headlines are free text of unbounded length, unlike
// everything else drawn on this display so far.
function truncateToWidth(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 0 && ctx.measureText(t + "…").width > maxWidth) {
    t = t.slice(0, -1);
  }
  return t + "…";
}

// Wraps `text` into at most maxLines lines that each fit maxWidth at
// ctx's current font, breaking at word boundaries -- unlike
// truncateToWidth, which always cuts to a single line, this is for
// headlines that now get real room to breathe (2 headlines instead of 3,
// see MAX_NEWS_HEADLINES) rather than being squeezed onto one line each.
// If the text still doesn't fit after maxLines lines, the leftover words
// are folded into the last line and THAT line is truncated with an
// ellipsis (via truncateToWidth) -- so a very long headline degrades the
// same familiar way, just after more of it has already been shown.
function wrapToLines(ctx, text, maxWidth, maxLines) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? current + " " + word : word;
    if (current && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);

  if (lines.length <= maxLines) return lines;

  const kept = lines.slice(0, maxLines - 1);
  const rest = lines.slice(maxLines - 1).join(" ");
  kept.push(truncateToWidth(ctx, rest, maxWidth));
  return kept;
}

// Full-screen layout: solid black title banner ("{LOCATION} NEWS" in
// white block letters, or a bare "NEWS" if the customer used a custom
// feed URL with no location text -- no drawn border, the board's own
// bezel frames it), up to 2 bulleted headlines -- each word-wrapped
// across up to 2 lines rather than truncated to 1, so a headline reads
// in full far more often -- and a small "UPDATED {DATE}" footer --
// mirrors drawGameDayCard.
function drawNewsCard(ctx, card) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, CANVAS_WIDTH, BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  const kicker = card.headerLabel ? card.headerLabel.toUpperCase() + " NEWS" : "NEWS";
  const kickerSize = fitBannerFontSize(ctx, kicker, CANVAS_WIDTH - 40, FONT_FAMILY.block, 22, 14);
  ctx.fillText(kicker, CANVAS_WIDTH / 2, BANNER_HEIGHT / 2 + Math.round(kickerSize * 0.35));

  ctx.fillStyle = "#000";
  const leftX = 34;
  const maxTextWidth = CANVAS_WIDTH - 34 - 34;
  let y = BANNER_HEIGHT + 40;
  const lineGap = 32;
  const headlineGap = 16;
  ctx.textAlign = "left";
  card.headlines.forEach((headline) => {
    ctx.font = "bold 26px \"" + FONT_FAMILY.serif + "\"";
    const bullet = "•  ";
    const bulletWidth = ctx.measureText(bullet).width;
    const lines = wrapToLines(ctx, headline, maxTextWidth - bulletWidth, 2);
    lines.forEach((line, i) => {
      if (i === 0) ctx.fillText(bullet, leftX, y);
      ctx.fillText(line, leftX + bulletWidth, y);
      y += lineGap;
    });
    y += headlineGap;
  });

  if (card.updatedLabel) {
    ctx.textAlign = "right";
    ctx.font = "italic 16px \"" + FONT_FAMILY.serif + "\"";
    ctx.fillText(card.updatedLabel, CANVAS_WIDTH - 24, CANVAS_HEIGHT - 14);
  }
}

// "AUG 19" -- short enough for the card's footer corner.
function formatShortDate(now) {
  const at = now || new Date();
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" })
    .format(at)
    .toUpperCase();
}

// ================= Shared rendering/packing =================

// Mirrors design/index.html's packTo1Bit exactly: row-major, MSB-first
// bit packing, threshold 180, with the black/white decision flipped (not
// the pixels themselves) when inverted.
function packTo1Bit(canvas, inverted) {
  const width = canvas.width, height = canvas.height;
  const ctx = canvas.getContext("2d");
  const imgData = ctx.getImageData(0, 0, width, height).data;
  const bytesPerRow = Math.ceil(width / 8);
  const packed = Buffer.alloc(bytesPerRow * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = imgData[i], g = imgData[i + 1], b = imgData[i + 2];
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      const isBlack = inverted ? luminance > BIT_THRESHOLD : luminance <= BIT_THRESHOLD;
      if (isBlack) {
        const byteIndex = y * bytesPerRow + (x >> 3);
        const bitIndex = 7 - (x & 7);
        packed[byteIndex] |= (1 << bitIndex);
      }
    }
  }
  return packed;
}

// Mirrors the browser's `ctx.filter = "invert(1)"` used for the PUBLISHED
// PREVIEW png in design/index.html -- a plain per-channel 255-v, alpha
// untouched. Returns a NEW canvas; doesn't mutate the one passed in, since
// packTo1Bit above needs the original (non-inverted) pixels.
function invertedCopy(canvas) {
  const out = createCanvas(canvas.width, canvas.height);
  const ctx = out.getContext("2d");
  ctx.drawImage(canvas, 0, 0);
  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 255 - d[i];
    d[i + 1] = 255 - d[i + 1];
    d[i + 2] = 255 - d[i + 2];
  }
  ctx.putImageData(imgData, 0, 0);
  return out;
}

// `meta.wrap`/`meta.wrapMaxWidth` are only ever set by design-v2's
// Countdown step (its "Multiple lines" toggle) -- a design made in the
// original editor, or any other dynamic-layer type that reuses this
// same drawer (e.g. the News fallback text), never sets them, so this
// stays byte-for-byte the original single-line behavior for those.
function drawDynamicText(ctx, content, meta) {
  const family = FONT_FAMILY[meta.fontKey] || FONT_FAMILY.serif;
  ctx.font = "bold " + meta.size + "px \"" + family + "\"";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (!meta.wrap) {
    if (meta.outline) {
      ctx.strokeStyle = "#000";
      ctx.lineWidth = Math.max(1, meta.size * 0.07);
      ctx.strokeText(content, meta.x, meta.y);
    } else {
      ctx.fillStyle = "#000";
      ctx.fillText(content, meta.x, meta.y);
    }
    return;
  }

  const maxWidth = meta.wrapMaxWidth || (CANVAS_WIDTH - 80);
  // Reuses the same word-wrap the News card's headlines already use
  // (see wrapToLines's own comment) -- capped at 3 lines, which a
  // countdown's font sizes comfortably fit on this panel; anything
  // left over folds into that last line with an ellipsis, the same
  // graceful degradation wrapToLines already gives News.
  const lines = wrapToLines(ctx, content, maxWidth, 3);
  const lineHeight = meta.size * 1.15;
  let y = meta.y - (lineHeight * (lines.length - 1)) / 2;
  for (const line of lines) {
    if (meta.outline) {
      ctx.strokeStyle = "#000";
      ctx.lineWidth = Math.max(1, meta.size * 0.07);
      ctx.strokeText(line, meta.x, y);
    } else {
      ctx.fillStyle = "#000";
      ctx.fillText(line, meta.x, y);
    }
    y += lineHeight;
  }
}

// ================= Logo dithering =================
// Same Atkinson dither used by design's "Normal Photo" tool (see
// stageDither/ditherAtkinson there) -- team logos are photo-like assets
// (gradients, fine detail, color-only contrast) that don't survive a
// naive black/white threshold, same reasoning as why photos get dithered
// instead of thresholded.

function toGrayscale(imgData, width, height) {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = imgData[i * 4], g = imgData[i * 4 + 1], b = imgData[i * 4 + 2];
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return gray;
}

function ditherAtkinson(gray, width, height) {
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

// Pads sourceImage onto a white size x size square (preserving aspect
// ratio, same as design does for clip art) and dithers it. Returns an
// opaque white/black canvas -- unlike the client's version (which keeps
// ink-only pixels transparent so it can be layered over other content),
// this one doesn't need transparency since it's drawn directly onto the
// Game Day card's already-white background.
function ditheredLogoCanvas(sourceImage, size) {
  const padded = createCanvas(size, size);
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

  const out = createCanvas(size, size);
  const octx = out.getContext("2d");
  const id = octx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const on = !!bits[i];
    const v = on ? 0 : 255;
    id.data[i * 4] = v; id.data[i * 4 + 1] = v; id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255;
  }
  octx.putImageData(id, 0, 0);
  return out;
}

// Fetches + dithers one team logo. Returns null on ANY failure (missing
// URL, network error, bad status, decode error) -- a broken/missing logo
// should never take down the whole card, just leave that side blank
// rather than showing a broken-image glyph or throwing.
async function fetchDitheredLogo(url, size, fetchImpl) {
  if (!url) return null;
  try {
    const doFetch = fetchImpl || fetch;
    const resp = await doFetch(url, { headers: OUTBOUND_FETCH_HEADERS });
    if (!resp.ok) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    const img = await loadImage(buf);
    return ditheredLogoCanvas(img, size);
  } catch (err) {
    return null;
  }
}

// Draws one edge-to-edge line -- dateLabel, then venue (if given) at a
// LARGER size than the rest, then timeLabel -- all sharing one baseline,
// the way a normal typographic mixed-size line works ("10€" with a
// bigger currency mark, still baseline-aligned). fitBannerFontSize can't
// do this: it only ever measures one string at one size. So this shrinks
// dateSize and venueSize together, in lockstep (keeping venue
// VENUE_SIZE_BOOST px larger than the rest), re-measuring the WHOLE
// assembled line each step, until it fits maxWidth or dateSize hits
// MIN_DATE_SIZE -- same "shrink everything together, never truncate"
// contract as fitBannerFontSize, just for 3 segments glued together
// instead of 1. Skips venue (2 segments, not 3) when there isn't one,
// e.g. an ESPN response with no venue field.
const VENUE_SIZE_BOOST = 6;
const MIN_DATE_SIZE = 13;
function drawGameLine(ctx, dateLabel, venue, timeLabel, maxWidth, y) {
  const family = FONT_FAMILY.serif;
  const sep = "  ·  ";
  let dateSize = 20;
  let venueSize, totalWidth, sepWidth, dateWidth, venueWidth, timeWidth;
  for (;;) {
    venueSize = dateSize + VENUE_SIZE_BOOST;
    ctx.font = "bold " + dateSize + "px \"" + family + "\"";
    sepWidth = ctx.measureText(sep).width;
    dateWidth = ctx.measureText(dateLabel).width;
    timeWidth = ctx.measureText(timeLabel).width;
    venueWidth = 0;
    if (venue) {
      ctx.font = "bold " + venueSize + "px \"" + family + "\"";
      venueWidth = ctx.measureText(venue).width;
    }
    const segCount = venue ? 3 : 2;
    totalWidth = dateWidth + timeWidth + venueWidth + sepWidth * (segCount - 1);
    if (totalWidth <= maxWidth || dateSize <= MIN_DATE_SIZE) break;
    dateSize--;
  }

  const prevAlign = ctx.textAlign;
  ctx.textAlign = "left";
  let x = CANVAS_WIDTH / 2 - totalWidth / 2;

  ctx.font = "bold " + dateSize + "px \"" + family + "\"";
  ctx.fillText(dateLabel, x, y);
  x += dateWidth;

  if (venue) {
    ctx.fillText(sep, x, y);
    x += sepWidth;
    ctx.font = "bold " + venueSize + "px \"" + family + "\"";
    ctx.fillText(venue, x, y);
    x += venueWidth;
    ctx.font = "bold " + dateSize + "px \"" + family + "\"";
  }
  ctx.fillText(sep, x, y);
  x += sepWidth;
  ctx.fillText(timeLabel, x, y);

  ctx.textAlign = prevAlign;
}

// ================= Game Day card: record placement =================
// A team's win-loss record is optional (see fetchTeamRecord) and there's
// no space reserved for it anywhere on this already-fully-packed card --
// see the README's "Known tradeoffs" note on this. Two ways to show it,
// tried in order, both leaving every other element exactly where it
// already was (never shrinking the logos, the headline's own max size,
// or anything else):
//
//   1. PREFERRED -- "over the logo": drawn as its own text, centered
//      over each logo, sharing the headline's own baseline. Only used
//      when the plain "TEAM VS TEAM" headline (at ITS normal auto-fit
//      size, totally unchanged) leaves enough real horizontal gap on
//      that side between its own edge and the logo -- i.e. only when
//      the room is actually and already there, not manufactured by
//      shrinking something else. Short team names (most pro leagues)
//      usually have this room; full college names usually don't.
//   2. FALLBACK -- folded into the headline text itself, bookending it
//      ("8-3  ·  PENN STATE VS MARSHALL  ·  2-9") padded with extra
//      spaces around each dot for breathing room. The padding is purely
//      cosmetic, so it's given up first, one space at a time, before
//      the actual font size is ever allowed to shrink below its normal
//      24px ceiling -- losing a little whitespace is free, losing
//      readable text size is not.
const RECORD_OVER_LOGO_MAX_SIZE = 22;
const RECORD_OVER_LOGO_MIN_SIZE = 13;
const RECORD_OVER_LOGO_CLEARANCE = 8; // kept between the record text and the headline's own edge
const RECORD_PAD_MAX = 4; // spaces on each side of the dot separator
const RECORD_PAD_MIN = 1; // the plain, unpadded dot -- last resort before shrinking the font

// Largest size (within the over-logo range) at which `text` fits inside
// `gapAvailable` (already excludes RECORD_OVER_LOGO_CLEARANCE) without
// exceeding the logo's own width -- there's no point centering a record
// over a logo wider than the logo itself. Returns null if even the
// smallest size doesn't fit, meaning this placement isn't viable here.
function fitRecordOverLogo(ctx, text, gapAvailable) {
  const usable = gapAvailable - RECORD_OVER_LOGO_CLEARANCE;
  if (usable <= 0) return null;
  for (let size = RECORD_OVER_LOGO_MAX_SIZE; size >= RECORD_OVER_LOGO_MIN_SIZE; size--) {
    ctx.font = "bold " + size + "px \"" + FONT_FAMILY.serif + "\"";
    if (ctx.measureText(text).width <= Math.min(usable, LOGO_SIZE)) return size;
  }
  return null;
}

// Builds the fallback headline (records folded in, bookending the base
// text) and its font size, per the "give up padding before font size"
// contract above.
function buildPaddedRecordHeadline(ctx, base, myRecord, oppRecord, maxWidth) {
  const build = (pad) => {
    const sep = " ".repeat(pad) + "·" + " ".repeat(pad);
    return (myRecord ? myRecord + sep : "") + base + (oppRecord ? sep + oppRecord : "");
  };
  ctx.font = "24px \"" + FONT_FAMILY.block + "\"";
  for (let pad = RECORD_PAD_MAX; pad > RECORD_PAD_MIN; pad--) {
    const headline = build(pad);
    if (ctx.measureText(headline).width <= maxWidth) return { headline, size: 24 };
  }
  const headline = build(RECORD_PAD_MIN);
  const size = fitBannerFontSize(ctx, headline, maxWidth, FONT_FAMILY.block, 24, 16);
  return { headline, size };
}

// ================= Game Day card =================
// Full-screen layout -- NOT a positioned stamp like drawDynamicText.
// meta.x/y/size/fontKey/outline don't apply here; the card always fills
// the whole canvas at fixed positions. No drawn border -- the board's own
// bezel already frames the display, so the banner alone marks the top
// instead. Four vertical bands, top to bottom:
//   1. banner: solid black, white block-letter league title (unchanged)
//   2. headline: "TEAM VS TEAM", edge-to-edge, auto-shrunk to fit --
//      moved up here (out of the logos' row) specifically so it isn't
//      squeezed into the gap between them and doesn't need abbreviating
//      to fit; long full team names ("PENN STATE VS MARSHALL") are the
//      normal case, not the exception. If card.myRecord/oppRecord are
//      given, see the "record placement" comment above for where they
//      end up.
//   3. logos either side + the days-left count between them, split
//      across 3 lines (IN / {number} / DAY(S)) with the number in a very
//      large font -- this is the card's single most important fact, so
//      it gets the most visual weight, sized to whatever room is left
//      between the logos rather than a fixed width.
//   4. one edge-to-edge bottom line: date, venue (at a larger size than
//      the rest -- see drawGameLine), and kickoff time, all on one line.
// Missing optional fields (no logo found, no dateLabel/timeLabel because
// the date was unparseable, no venue in ESPN's response) are simply
// skipped rather than leaving a gap or showing "undefined".
function drawGameDayCard(ctx, card) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, CANVAS_WIDTH, BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  const bannerTitle = card.bannerTitle || "GAME DAY";
  const bannerSize = fitBannerFontSize(ctx, bannerTitle, CANVAS_WIDTH - 40, FONT_FAMILY.block, 24, 14);
  ctx.fillText(bannerTitle, CANVAS_WIDTH / 2, BANNER_HEIGHT / 2 + Math.round(bannerSize * 0.35));

  // Logos drawn BEFORE the headline text on purpose: ditheredLogoCanvas
  // produces a fully opaque square (even its "white" pixels have alpha
  // 255, see ditheredLogoCanvas), so whichever of these two draws last
  // wins any pixel they both touch. A long headline (long team names,
  // auto-shrunk toward its 16px floor) can genuinely reach into a logo's
  // bounding box up here -- confirmed visually, not hypothetical -- and
  // drawing the logo second used to silently erase the overlapping
  // letters. Drawing logos first means the headline's actual ink always
  // wins that overlap instead of disappearing into it.
  const bodyMidY = BANNER_HEIGHT + (CANVAS_HEIGHT - BANNER_HEIGHT) / 2;
  if (card.myLogo) ctx.drawImage(card.myLogo, LOGO_MARGIN, bodyMidY - LOGO_SIZE / 2, LOGO_SIZE, LOGO_SIZE);
  if (card.oppLogo) ctx.drawImage(card.oppLogo, CANVAS_WIDTH - LOGO_MARGIN - LOGO_SIZE, bodyMidY - LOGO_SIZE / 2, LOGO_SIZE, LOGO_SIZE);

  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  // Tucked in tight under the banner (not vertically centered in its own
  // band, like the banner title is) -- the logos are back to their full
  // 175px size, which leaves very little clearance above them, so this
  // needs to sit as high as it can rather than claiming a fixed-height
  // band of its own.
  const headlineMaxWidth = CANVAS_WIDTH - 40;
  const headlineY = (size) => BANNER_HEIGHT + 4 + size;

  if (card.myRecord || card.oppRecord) {
    // Try the "over the logo" placement first -- see the "Game Day card:
    // record placement" comment above. Checked at the headline's OWN
    // normal size, completely unmodified: only used when that leaves
    // genuine room, never manufactured by shrinking the headline to make
    // room.
    const headlineSize = fitBannerFontSize(ctx, card.headline, headlineMaxWidth, FONT_FAMILY.block, 24, 16);
    ctx.font = headlineSize + "px \"" + FONT_FAMILY.block + "\"";
    const headlineWidth = ctx.measureText(card.headline).width;
    const headlineLeftEdge = CANVAS_WIDTH / 2 - headlineWidth / 2;
    const headlineRightEdge = CANVAS_WIDTH / 2 + headlineWidth / 2;
    const leftGap = headlineLeftEdge - (LOGO_MARGIN + LOGO_SIZE);
    const rightGap = (CANVAS_WIDTH - LOGO_MARGIN - LOGO_SIZE) - headlineRightEdge;
    const myFit = card.myRecord ? fitRecordOverLogo(ctx, card.myRecord, leftGap) : null;
    const oppFit = card.oppRecord ? fitRecordOverLogo(ctx, card.oppRecord, rightGap) : null;
    const bothFit = (!card.myRecord || myFit) && (!card.oppRecord || oppFit);

    if (bothFit) {
      ctx.font = headlineSize + "px \"" + FONT_FAMILY.block + "\"";
      ctx.fillText(card.headline, CANVAS_WIDTH / 2, headlineY(headlineSize));
      const y = headlineY(headlineSize);
      if (myFit) {
        ctx.font = "bold " + myFit + "px \"" + FONT_FAMILY.serif + "\"";
        ctx.fillText(card.myRecord, LOGO_MARGIN + LOGO_SIZE / 2, y);
      }
      if (oppFit) {
        ctx.font = "bold " + oppFit + "px \"" + FONT_FAMILY.serif + "\"";
        ctx.fillText(card.oppRecord, CANVAS_WIDTH - LOGO_MARGIN - LOGO_SIZE / 2, y);
      }
    } else {
      // Not enough room -- fold the records into the headline text
      // itself instead (see buildPaddedRecordHeadline).
      const { headline, size } = buildPaddedRecordHeadline(ctx, card.headline, card.myRecord, card.oppRecord, headlineMaxWidth);
      ctx.font = size + "px \"" + FONT_FAMILY.block + "\"";
      ctx.fillText(headline, CANVAS_WIDTH / 2, headlineY(size));
    }
  } else {
    const headlineSize = fitBannerFontSize(ctx, card.headline, headlineMaxWidth, FONT_FAMILY.block, 24, 16);
    ctx.fillText(card.headline, CANVAS_WIDTH / 2, headlineY(headlineSize));
  }

  // Constrained to the gap BETWEEN the logos, not the full card width --
  // unlike the headline/gameLine bands above/below, this (and the venue
  // line below it) needs to stay clear of the logos on either side.
  const daysMaxWidth = CANVAS_WIDTH - 2 * (LOGO_MARGIN + LOGO_SIZE) - 20;
  if (card.daysLeft <= 0) {
    const size = fitBannerFontSize(ctx, "TODAY!", daysMaxWidth, FONT_FAMILY.block, 56, 26);
    ctx.font = size + "px \"" + FONT_FAMILY.block + "\"";
    const todayMetrics = ctx.measureText("TODAY!");
    const todayBaseline = bodyMidY - 6 + Math.round(size * 0.35);
    ctx.fillText("TODAY!", CANVAS_WIDTH / 2, todayBaseline);

    // Same fixed-gap-off-the-actual-glyph-box technique as the "IN"/
    // "DAY(S)" labels below hang off the big number -- just one label,
    // above "TODAY!" instead of below it (there's no natural "DAY(S)"-
    // equivalent second label to pair it with here).
    if (card.winProbabilityPct != null) {
      const GAP = 10;
      const todayTop = todayBaseline - todayMetrics.actualBoundingBoxAscent;
      ctx.font = "bold 20px \"" + FONT_FAMILY.serif + "\"";
      const wpText = card.winProbabilityPct + "%WP";
      const wpMetrics = ctx.measureText(wpText);
      ctx.fillText(wpText, CANVAS_WIDTH / 2, todayTop - GAP - wpMetrics.actualBoundingBoxDescent);
    }
  } else {
    // "IN" and "DAY(S)" need the SAME gap to the big number on both
    // sides -- a fixed pixel offset from bodyMidY for each (the earlier
    // approach) doesn't give that, since the number's own rendered
    // height varies with its font size, which varies with how many
    // digits fit. Instead, measure the number's actual glyph box
    // (actualBoundingBoxAscent/Descent -- real ink extent, not an
    // approximated cap-height) and hang "IN"/"DAY(S)" off ITS top/bottom
    // edge plus a fixed gap, so the gap is genuinely equal regardless of
    // the number's size.
    const GAP = 10;
    const numberText = String(card.daysLeft);
    const numberSize = fitBannerFontSize(ctx, numberText, daysMaxWidth, FONT_FAMILY.block, 92, 40);
    ctx.font = numberSize + "px \"" + FONT_FAMILY.block + "\"";
    const numMetrics = ctx.measureText(numberText);
    const numHeight = numMetrics.actualBoundingBoxAscent + numMetrics.actualBoundingBoxDescent;
    const numTop = bodyMidY - numHeight / 2;
    const numBaseline = numTop + numMetrics.actualBoundingBoxAscent;
    const numBottom = numBaseline + numMetrics.actualBoundingBoxDescent;
    ctx.fillText(numberText, CANVAS_WIDTH / 2, numBaseline);

    // Same slot/size "IN" normally occupies -- when a win probability is
    // available, it replaces "IN" outright rather than adding a new line,
    // so a card without one (off in the future, an unsupported league, or
    // ESPN just not returning a predictor for this game) renders byte-
    // for-byte identical to before this existed.
    ctx.font = "bold 20px \"" + FONT_FAMILY.serif + "\"";
    const topLabel = card.winProbabilityPct != null ? card.winProbabilityPct + "%WP" : "IN";
    const topLabelMetrics = ctx.measureText(topLabel);
    ctx.fillText(topLabel, CANVAS_WIDTH / 2, numTop - GAP - topLabelMetrics.actualBoundingBoxDescent);

    const unitText = card.daysUnit || "DAYS";
    const unitMetrics = ctx.measureText(unitText);
    ctx.fillText(unitText, CANVAS_WIDTH / 2, numBottom + GAP + unitMetrics.actualBoundingBoxAscent);
  }

  if (card.dateLabel && card.timeLabel) {
    ctx.fillStyle = "#000";
    drawGameLine(ctx, card.dateLabel, card.venue, card.timeLabel, CANVAS_WIDTH - 48, CANVAS_HEIGHT - 14);
  }
}

// The off-season/no-upcoming-games fallback for the Team tool -- used in
// place of drawGameDayCard whenever findNextGame comes up empty (true
// off-season, or ESPN just hasn't posted next season's schedule yet).
// Used to fall back to the generic drawDynamicText with a free-text
// string like "PHILLIES: NO UPCOMING GAMES" at whatever font size the
// Countdown tool's slider happened to be set to -- fine for a short
// countdown string, but with no shrink-to-fit it ran the team's own
// name straight off both edges of the card for any team whose name
// plus the message was wide (confirmed live). This instead reuses the
// Game Day card's own banner + logo treatment: the team's name in the
// banner (falling back to the league title when ESPN never returned a
// name for this team), its real logo centered big below it, and the
// message auto-shrunk to fit -- same "real team art over a bare string"
// upgrade card.myLogo already gets whenever a game IS found.
function drawTeamOffSeasonCard(ctx, card) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, CANVAS_WIDTH, BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  const bannerTitle = card.bannerTitle || "GAME DAY";
  const bannerSize = fitBannerFontSize(ctx, bannerTitle, CANVAS_WIDTH - 40, FONT_FAMILY.block, 24, 14);
  ctx.fillText(bannerTitle, CANVAS_WIDTH / 2, BANNER_HEIGHT / 2 + Math.round(bannerSize * 0.35));

  ctx.fillStyle = "#000";
  const bodyTop = BANNER_HEIGHT, bodyH = CANVAS_HEIGHT - BANNER_HEIGHT;
  const message = card.message || "NO UPCOMING GAMES";

  if (card.myLogo) {
    const logoSize = 140, gap = 18;
    ctx.font = "bold 24px \"" + FONT_FAMILY.serif + "\"";
    const msgSize = fitBannerFontSize(ctx, message, CANVAS_WIDTH - 60, FONT_FAMILY.serif, 24, 14);
    ctx.font = "bold " + msgSize + "px \"" + FONT_FAMILY.serif + "\"";
    const msgMetrics = ctx.measureText(message);
    const msgH = msgMetrics.actualBoundingBoxAscent + msgMetrics.actualBoundingBoxDescent;

    const totalH = logoSize + gap + msgH;
    const topPad = Math.max(8, (bodyH - totalH) / 2);
    const logoY = bodyTop + topPad;
    ctx.drawImage(card.myLogo, CANVAS_WIDTH / 2 - logoSize / 2, logoY, logoSize, logoSize);

    const msgBaseline = logoY + logoSize + gap + msgMetrics.actualBoundingBoxAscent;
    ctx.fillText(message, CANVAS_WIDTH / 2, msgBaseline);
  } else {
    // No logo to anchor on (ESPN gave none, or the fetch failed) -- same
    // centered-text fallback as before, just actually shrunk to fit.
    ctx.textBaseline = "middle";
    const msgSize = fitBannerFontSize(ctx, message, CANVAS_WIDTH - 60, FONT_FAMILY.serif, 32, 14);
    ctx.font = "bold " + msgSize + "px \"" + FONT_FAMILY.serif + "\"";
    ctx.fillText(message, CANVAS_WIDTH / 2, bodyTop + bodyH / 2);
    ctx.textBaseline = "alphabetic";
  }
}

// Silhouette of the moon's lit fraction -- black fill is the UNLIT
// shadow (ink on the page), the blank/white area is what's lit, matching
// this card's black-ink-on-white style everywhere else. Verified against
// a 6-case reference render (new/crescent/quarter/gibbous/full, both
// waxing and waning) before being trusted here -- the two-path
// (semicircle + terminator ellipse) approach is easy to get subtly
// backwards (e.g. which half bulges which direction) without checking
// actual output.
function drawMoonIcon(ctx, cx, cy, r, illum, waxing) {
  const k = Math.max(0, Math.min(1, illum));
  const rx = r * Math.abs(1 - 2 * k);
  const gibbous = k > 0.5;
  ctx.save();
  ctx.save();
  // The waning case is drawn by mirroring the waxing construction
  // horizontally, rather than trying to flip the arc-direction booleans by
  // hand -- an earlier version did that (bulgeAnticlockwise = !gibbous)
  // and it silently produced a shape frozen at exactly half-lit for every
  // illum > 0.5 (never reaching full), since arc-direction sign flips
  // don't mirror the same way this ellipse construction needs. Reusing
  // the proven-correct waxing path under a horizontal flip sidesteps that
  // whole class of bug.
  if (!waxing) {
    ctx.translate(2 * cx, 0);
    ctx.scale(-1, 1);
  }
  ctx.beginPath();
  ctx.fillStyle = "#000";
  ctx.arc(cx, cy, r, -Math.PI / 2, Math.PI / 2, false);
  ctx.ellipse(cx, cy, rx, r, 0, Math.PI / 2, -Math.PI / 2, gibbous);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Small drawn glyphs for the Tide & Fishing card's weather row -- no
// emoji (node-canvas has no color-emoji font, so an emoji character
// renders as tofu/garbage; verified directly while building this).
function drawWindArrow(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 4);
  ctx.beginPath();
  ctx.moveTo(0, -size); ctx.lineTo(0, size);
  ctx.moveTo(-size * 0.5, -size * 0.4); ctx.lineTo(0, -size); ctx.lineTo(size * 0.5, -size * 0.4);
  ctx.strokeStyle = "#000"; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.stroke();
  ctx.restore();
}
function drawWaveGlyph(ctx, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + w * 0.25, y - h, x + w * 0.5, y);
  ctx.quadraticCurveTo(x + w * 0.75, y + h, x + w, y);
  ctx.strokeStyle = "#000"; ctx.lineWidth = 2; ctx.lineCap = "round";
  ctx.stroke();
  ctx.restore();
}
function drawTrendArrow(ctx, x, y, size, direction) {
  ctx.save();
  ctx.translate(x, y);
  if (direction === "down") ctx.rotate(Math.PI);
  ctx.beginPath();
  ctx.moveTo(0, -size); ctx.lineTo(size * 0.8, size * 0.6); ctx.lineTo(-size * 0.8, size * 0.6);
  ctx.closePath();
  ctx.fillStyle = "#000";
  ctx.fill();
  ctx.restore();
}
function drawWarningTriangle(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, -size); ctx.lineTo(size * 0.95, size * 0.75); ctx.lineTo(-size * 0.95, size * 0.75);
  ctx.closePath();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = "#000";
  ctx.stroke();
  ctx.fillStyle = "#000";
  ctx.fillRect(-1.3, -size * 0.35, 2.6, size * 0.7);
  ctx.beginPath();
  ctx.arc(0, size * 0.52, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
function drawRainTick(ctx, x, y, size) {
  ctx.save();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - size * 0.3, y);
  ctx.lineTo(x - size * 0.7, y + size);
  ctx.moveTo(x + size * 0.3, y);
  ctx.lineTo(x - size * 0.1, y + size);
  ctx.stroke();
  ctx.restore();
}
// A diagonal-hatch "highlight" -- deliberately not a gray fill, since a
// semi-transparent wash would just get thresholded away to solid black or
// white once this is packed to 1-bit for the real e-ink display. Denser
// spacing reads as more emphasis (used for solunar "major" periods vs.
// "minor").
function drawHatchBand(ctx, x0, x1, yTop, yBottom, spacing) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, yTop, x1 - x0, yBottom - yTop);
  ctx.clip();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 1;
  for (let x = x0 - (yBottom - yTop); x < x1; x += spacing) {
    ctx.beginPath();
    ctx.moveTo(x, yBottom);
    ctx.lineTo(x + (yBottom - yTop), yTop);
    ctx.stroke();
  }
  ctx.restore();
}

// Phase 2 of the Tide & Fishing card: adds solunar major/minor period
// bands (hatched, clipped to the dawn-dusk window like everything else on
// this card) and a fishing score badge in the banner, on top of Phase 1's
// tide curve + moon phase/rise/set. Weather (wind/pressure/rain/swell)
// is still a later phase.
//
// card is exactly what lib/astro.js's fetchTideCardData returns:
// { dawn, sunrise, sunset, dusk, moon, tideCurve, tideExtrema,
// solunarPeriods, fishingScore }, each of dawn/sunrise/sunset/dusk/
// moon.rise/moon.set being either null or
// { t: <ISO string>, label: <"3:15 PM" or null> }.
function drawTideCard(ctx, card) {
  const dawnMs = new Date(card.dawn.t).getTime();
  const duskMs = new Date(card.dusk.t).getTime();
  function minutesToX(iso) {
    const ms = new Date(iso).getTime();
    const clamped = Math.max(dawnMs, Math.min(duskMs, ms));
    return 46 + ((clamped - dawnMs) / (duskMs - dawnMs)) * (CANVAS_WIDTH - 92);
  }

  // Fixed bands -- each zone owns a Y range that never depends on the
  // day's actual tide/data values, so a high/low label can't drift into
  // the top strip or footer on a day with an unusual tide range. See the
  // mockup iteration that led here: floating a label relative to its
  // dot's data-driven height is what caused repeated overlap bugs.
  //
  // The plot itself is trimmed from its original 64px down to 30px --
  // it's just a simple rise-and-fall shape, and doesn't need much
  // vertical resolution to read clearly -- to make room for larger text
  // everywhere else (bigger fonts need more line height, not just wider
  // glyphs; nothing on this card is smaller than 18px, matching the
  // fishing badge/moon phase, per an explicit "minimum font size" ask).
  // The reclaimed space is split across the hi/lo label zones (both top
  // and bottom, which each grew to fit an 18px time label under the
  // 22px height label) and the footer (now two full 18px lines instead
  // of one row of smaller mixed sizes).
  const TOP_STRIP_END = BANNER_HEIGHT + 24;
  const PLOT_TOP = TOP_STRIP_END + 46;
  const PLOT_BOTTOM = PLOT_TOP + 44;
  const FOOTER_START = PLOT_BOTTOM + 60;

  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, CANVAS_WIDTH, BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  // Left-aligned with a fixed margin, not centered -- this title is long
  // enough to nearly fill the space left of the fishing badge, so a
  // centering offset tuned for the old, much shorter "TODAY'S TIDE"
  // would push it into the badge instead of scaling safely with title
  // length the way a fixed left margin does.
  //
  // maxWidth reserves room for the WIDEST possible badge ("FISHING:
  // EXCELLENT", ~239px including its padding), not today's actual one --
  // sizing against whatever score happens to be showing today would
  // silently overlap the badge on a day the score is longer than
  // whatever this was tuned against.
  ctx.textAlign = "left";
  const bannerTitle = "DAILY FISHING FORECAST: TIDES & SOLUNAR";
  const bannerSize = fitBannerFontSize(ctx, bannerTitle, CANVAS_WIDTH - 24 - 239 - 24 - 16, FONT_FAMILY.block, 28, 16);
  ctx.fillText(bannerTitle, 24, BANNER_HEIGHT / 2 + Math.round(bannerSize * 0.35));

  if (card.fishingScore) {
    ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
    const badgeLabel = "FISHING: " + card.fishingScore.toUpperCase();
    const badgeTextWidth = ctx.measureText(badgeLabel).width;
    const badgeW = badgeTextWidth + 28;
    const badgeH = 32;
    const badgeX = CANVAS_WIDTH - 24 - badgeW;
    const badgeY = (BANNER_HEIGHT - badgeH) / 2;
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeW, badgeH, badgeH / 2);
    ctx.fill();
    ctx.fillStyle = "#000";
    ctx.textAlign = "left";
    ctx.fillText(badgeLabel, badgeX + 14, BANNER_HEIGHT / 2 + 6);
  }

  // The alert strip (rain/wind call-outs) is the single boldest thing on
  // the card besides the banner -- it's what the "conditions that might
  // change your plans" ask was actually about, so it outranks the quiet
  // Sunrise/Sunset line and takes that row over on any day there's
  // something to flag. On an ordinary day with nothing to call out, the
  // row falls back to Sunrise/Sunset as before.
  const weather = card.weather || {};
  const alertParts = [].concat(
    (weather.rainWindows || []).map((w) => w.label),
    weather.windRamp ? [weather.windRamp.label] : []
  );
  if (alertParts.length) {
    drawWarningTriangle(ctx, 32, (BANNER_HEIGHT + TOP_STRIP_END) / 2, 11);
    ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
    ctx.fillStyle = "#000";
    ctx.textAlign = "left";
    ctx.fillText(alertParts.join("   ·   "), 50, (BANNER_HEIGHT + TOP_STRIP_END) / 2 + 6);
  } else {
    ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
    ctx.fillStyle = "#000";
    if (card.sunrise.label) {
      ctx.textAlign = "left";
      ctx.fillText("Sunrise " + card.sunrise.label, 24, TOP_STRIP_END - 7);
    }
    if (card.sunset.label) {
      ctx.textAlign = "right";
      ctx.fillText("Sunset " + card.sunset.label, CANVAS_WIDTH - 24, TOP_STRIP_END - 7);
    }
  }

  // Includes extrema heights, not just the curve's -- normally a no-op
  // (extrema fall within the curve's own range), but load-bearing when
  // tideCurve is empty (a subordinate station with hi/lo-only
  // predictions, no continuous curve -- see astro.js's fetchTideCardData):
  // without this, the scale would fall back to [0,1] and clip real hi/lo
  // values well outside that range instead of scaling to fit them.
  const heights = card.tideCurve.map((p) => p.heightFt).concat((card.tideExtrema || []).map((p) => p.heightFt));
  const minH = (heights.length ? Math.min(...heights) : 0) - 0.4;
  const maxH = (heights.length ? Math.max(...heights) : 1) + 0.4;
  function heightToY(h) {
    return PLOT_BOTTOM - ((h - minH) / (maxH - minH)) * (PLOT_BOTTOM - PLOT_TOP);
  }

  const solunarPeriods = card.solunarPeriods || [];
  solunarPeriods.forEach((p) => {
    const pStartMs = new Date(p.start).getTime(), pEndMs = new Date(p.end).getTime();
    if (pEndMs < dawnMs || pStartMs > duskMs) return;
    const x0 = minutesToX(new Date(Math.max(pStartMs, dawnMs)).toISOString());
    const x1 = minutesToX(new Date(Math.min(pEndMs, duskMs)).toISOString());
    drawHatchBand(ctx, x0, x1, PLOT_TOP, PLOT_BOTTOM, p.kind === "major" ? 7 : 13);
  });

  // Rain ticks along the top of the plot -- visually distinct from the
  // full-height solunar hatch above so the two kinds of "shaded window"
  // are never confused with each other.
  (weather.rainWindows || []).forEach((w) => {
    const wStartMs = new Date(w.start).getTime(), wEndMs = new Date(w.end).getTime();
    if (wEndMs < dawnMs || wStartMs > duskMs) return;
    const rx0 = minutesToX(new Date(Math.max(wStartMs, dawnMs)).toISOString());
    const rx1 = minutesToX(new Date(Math.min(wEndMs, duskMs)).toISOString());
    for (let x = rx0; x <= rx1; x += 14) drawRainTick(ctx, x, PLOT_TOP + 4, 8);
  });

  ctx.strokeStyle = "rgba(0,0,0,0.2)";
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  [card.sunrise, card.sunset].forEach((point) => {
    if (!point) return;
    const x = minutesToX(point.t);
    ctx.beginPath();
    ctx.moveTo(x, PLOT_TOP);
    ctx.lineTo(x, PLOT_BOTTOM);
    ctx.stroke();
  });
  ctx.setLineDash([]);

  if (card.tideCurve.length > 1) {
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    card.tideCurve.forEach((p, i) => {
      const x = minutesToX(p.t);
      const y = heightToY(p.heightFt);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(0,0,0,0.25)";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(46, PLOT_BOTTOM);
  ctx.lineTo(CANVAS_WIDTH - 46, PLOT_BOTTOM);
  ctx.stroke();
  ctx.setLineDash([]);

  // Hourly axis along the plot's bottom edge -- lets the curve's shape
  // be read against time of day directly, without cross-referencing the
  // H/L dot labels for it. Ticks land on round LOCAL-clock hours (using
  // this card's own timeZone, not raw UTC), spaced evenly by
  // AXIS_TICK_INTERVAL_H -- 3h apart reliably gives 5-6 ticks across a
  // typical dawn-dusk span (~14-16h) without crowding. Deliberately a
  // smaller/lighter font than the rest of the card's 18px-minimum
  // content text -- this is axis scaffolding, not content, the same
  // distinction a chart's own axis labels always get.
  const AXIS_TICK_INTERVAL_H = 3;
  const dawnLocalParts = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: card.timeZone }).formatToParts(new Date(dawnMs));
  const dawnLocalHour = Number(dawnLocalParts.find((p) => p.type === "hour").value) % 24;
  const dawnLocalMinute = Number(dawnLocalParts.find((p) => p.type === "minute").value);
  const minutesToFirstTick = ((AXIS_TICK_INTERVAL_H - (dawnLocalHour % AXIS_TICK_INTERVAL_H)) % AXIS_TICK_INTERVAL_H) * 60 - dawnLocalMinute;
  const hourFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: true, timeZone: card.timeZone });
  ctx.textAlign = "center";
  ctx.font = "bold 12px \"" + FONT_FAMILY.serif + "\"";
  ctx.fillStyle = "#000";
  for (let tickMs = dawnMs + Math.max(0, minutesToFirstTick) * 60000; tickMs <= duskMs; tickMs += AXIS_TICK_INTERVAL_H * 3600000) {
    const x = minutesToX(new Date(tickMs).toISOString());
    ctx.strokeStyle = "rgba(0,0,0,0.4)"; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, PLOT_BOTTOM - 3);
    ctx.lineTo(x, PLOT_BOTTOM + 4);
    ctx.stroke();
    ctx.fillText(hourFmt.format(new Date(tickMs)), x, PLOT_BOTTOM + 16);
  }

  ctx.textAlign = "center";
  card.tideExtrema.forEach((e) => {
    const eMs = new Date(e.t).getTime();
    if (eMs < dawnMs || eMs > duskMs) return;
    const x = minutesToX(e.t);
    const y = heightToY(e.heightFt);
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#000";
    ctx.fill();

    const heightLabel = (e.isHigh ? "H " : "L ") + e.heightFt.toFixed(1) + "ft";
    if (e.isHigh) {
      if (y - PLOT_TOP > 14) {
        ctx.strokeStyle = "rgba(0,0,0,0.35)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x, PLOT_TOP + 2); ctx.stroke();
      }
      ctx.font = "bold 22px \"" + FONT_FAMILY.serif + "\"";
      ctx.fillStyle = "#000";
      ctx.fillText(heightLabel, x, TOP_STRIP_END + 24);
      ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
      ctx.fillStyle = "#000";
      ctx.fillText(e.label, x, TOP_STRIP_END + 40);
    } else {
      if (PLOT_BOTTOM - y > 14) {
        ctx.strokeStyle = "rgba(0,0,0,0.35)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, y + 6); ctx.lineTo(x, PLOT_BOTTOM - 2); ctx.stroke();
      }
      ctx.font = "bold 22px \"" + FONT_FAMILY.serif + "\"";
      ctx.fillStyle = "#000";
      ctx.fillText(heightLabel, x, PLOT_BOTTOM + 38);
      ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
      ctx.fillStyle = "#000";
      ctx.fillText(e.label, x, PLOT_BOTTOM + 56);
    }
  });

  // MAJOR/MINOR band labels sit just above the baseline, with a small
  // white halo so the hatch lines behind them don't cut through the text.
  // At 18px the label is often wider than a MINOR band itself (a minor
  // period is only ~50min wide, well under an hour of plot width) -- the
  // white halo box is sized to the text, not the band, so it can extend
  // past the band's own hatched edges into the plain plot on either side
  // without clipping or overlapping the tide curve/dots there.
  solunarPeriods.forEach((p) => {
    const pStartMs = new Date(p.start).getTime(), pEndMs = new Date(p.end).getTime();
    if (pEndMs < dawnMs || pStartMs > duskMs) return;
    const x0 = minutesToX(new Date(Math.max(pStartMs, dawnMs)).toISOString());
    const x1 = minutesToX(new Date(Math.min(pEndMs, duskMs)).toISOString());
    ctx.font = "italic bold 18px \"" + FONT_FAMILY.serif + "\"";
    ctx.textAlign = "center";
    const bandLabel = p.kind.toUpperCase();
    const labelW = ctx.measureText(bandLabel).width;
    const labelCx = (x0 + x1) / 2;
    ctx.fillStyle = "#fff";
    ctx.fillRect(labelCx - labelW / 2 - 4, PLOT_BOTTOM - 25, labelW + 8, 22);
    ctx.fillStyle = "#000";
    ctx.fillText(bandLabel, labelCx, PLOT_BOTTOM - 8);
  });

  // Footer row 1: moon phase + rise/set.
  const footerY1 = FOOTER_START + 22;
  drawMoonIcon(ctx, 60, footerY1 - 10, 13, card.moon.illumination, card.moon.waxing);
  ctx.textAlign = "left";
  ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
  ctx.fillStyle = "#000";
  ctx.fillText(card.moon.phaseName, 82, footerY1 - 3);

  const riseSetParts = [];
  if (card.moon.rise && card.moon.rise.label) riseSetParts.push("Moonrise " + card.moon.rise.label);
  if (card.moon.set && card.moon.set.label) riseSetParts.push("Moonset " + card.moon.set.label);
  if (riseSetParts.length) {
    ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
    ctx.fillStyle = "#000";
    ctx.textAlign = "right";
    ctx.fillText(riseSetParts.join("   ·   "), CANVAS_WIDTH - 24, footerY1 - 3);
  }

  // Footer row 2: wind + pressure (left), swell + water temp (right) --
  // both from Open-Meteo. Omitted entirely if there's nothing at all to
  // show (e.g. the weather fetch came back sparse), rather than drawing
  // an empty row.
  //
  // "Wind"/"Swell"/"water" label words are dropped here (unlike the
  // moonrise/moonset line above, which keeps its words and still fits) --
  // at 18px, a full label-then-value row for both clusters no longer fits
  // in the card's width. Each icon (wind arrow, pressure trend arrow,
  // wave glyph) already identifies what its number means, the same
  // convention "H"/"L" and the pressure trend arrow already used even
  // before this -- so the words were redundant, not essential.
  const footerY2 = CANVAS_HEIGHT - 8;
  let cx = 84;
  if (weather.wind) {
    drawWindArrow(ctx, 58, footerY2 - 8, 8);
    ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
    ctx.fillStyle = "#000";
    ctx.textAlign = "left";
    const windValue = weather.wind.mph + " mph" + (weather.wind.dir ? " " + weather.wind.dir : "");
    ctx.fillText(windValue, cx, footerY2 - 3);
    cx += ctx.measureText(windValue).width;
  }
  if (weather.pressure && weather.pressure.hpa != null) {
    if (cx > 84) {
      ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
      ctx.fillStyle = "#000";
      ctx.textAlign = "left";
      ctx.fillText("   ·   ", cx, footerY2 - 3);
      cx += ctx.measureText("   ·   ").width;
    }
    if (weather.pressure.deltaHpa != null && weather.pressure.trend !== "steady") {
      drawTrendArrow(ctx, cx + 8, footerY2 - 8, 8, weather.pressure.trend === "falling" ? "down" : "up");
      cx += 18;
    }
    const pressureValue = weather.pressure.hpa + " hPa" + (weather.pressure.deltaHpa != null ? " (" + weather.pressure.deltaHpa + ")" : "");
    ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
    ctx.fillStyle = "#000";
    ctx.textAlign = "left";
    ctx.fillText(pressureValue, cx, footerY2 - 3);
  }

  const rightParts = [];
  if (weather.swell) rightParts.push(weather.swell.heightFt.toFixed(1) + " ft" + (weather.swell.periodS != null ? " @ " + weather.swell.periodS + "s" : ""));
  if (weather.waterTempF != null) rightParts.push(weather.waterTempF + "°F");
  if (rightParts.length) {
    const fullPlain = rightParts.join("   ·   ");
    ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
    const fullW = ctx.measureText(fullPlain).width;
    let px = CANVAS_WIDTH - 24 - fullW;
    drawWaveGlyph(ctx, px - 34, footerY2 - 7, 28, 6);
    ctx.fillStyle = "#000";
    ctx.textAlign = "left";
    ctx.fillText(fullPlain, px, footerY2 - 3);
  }
}

// ================= Sun/Moon/Tide Timeline card =================
// Full-screen layout, built from real user feedback across many mockup
// rounds (not redesigned from scratch here -- see the README section
// for the full history). The whole board represents one local calendar
// day, midnight to midnight, left to right. Three bands, top to bottom:
//   1. Top row: a sun icon straddling the sunrise/sunset boundary
//      itself (see TIMELINE_invertNightColumns below for why that
//      works), its time above; town name + full date centered between
//      them, in the daylight span specifically (not the canvas
//      midpoint -- the two rarely coincide).
//   2. Above the time axis (~2/3 down): each tide high/low, as
//      "H"/"L" + feet above its time, with a drop-line down to the
//      axis at that event's actual time position. Highs get a taller
//      drop-line than lows -- a visual echo of a real tide curve's
//      shape, even though this card never draws a continuous curve.
//   3. Below the axis: each moon event (rise, set, overhead,
//      underfoot) as a drop-line up to the axis, then time, moon-phase
//      icon, and a small RISE/SET/OVER/UNDER word underneath.
// The axis itself carries NO hour labels -- every time on the card is
// its own label, deliberately.
//
// Night/day background: rather than picking an ink color per element
// while drawing (which was tried first and kept breaking -- a label
// straddling the boundary would have PART of its own width land on the
// wrong-colored background, invisible white-on-white), everything here
// is drawn in the simple, uniform black-ink-on-white scheme, with zero
// day/night awareness. TIMELINE_invertNightColumns then inverts the
// finished night-side pixel columns as the very last step -- correct
// by construction for ANY element that happens to land there, including
// ones straddling the boundary (like the sun icon, deliberately
// centered exactly on it): the night-side half of a straddling icon
// simply becomes a white glyph on the now-black background, no special
// case needed.
const TIMELINE_TIME_FONT_SIZE = 30; // every time on this card: sunrise, sunset, tide, moon
const TIMELINE_AMPM_RATIO = 0.55; // the AM/PM suffix renders at this fraction of the main time's size
const TIMELINE_WORD_FONT_SIZE = 22; // RISE / SET / OVER / UNDER
const TIMELINE_TOP_ROW_HEIGHT = 54;
const TIMELINE_AXIS_Y = 165; // "two thirds down" -- moved up a bit from a literal 2/3 (181) to leave more room below for the moon icon
const TIMELINE_MOON_ICON_R = 17;
const TIMELINE_HIGH_LINE_LEN = 36;
const TIMELINE_LOW_LINE_LEN = 18;
const TIMELINE_SUN_ICON_R = 11;
const TIMELINE_HL_LETTER_SIZE = 28; // the "H"/"L" itself
const TIMELINE_HL_VALUE_SIZE = 18; // the "4.7ft" that follows it, deliberately smaller and not bold

// Splits "6:20AM" into "6:20" (mainSize) + "AM" (smaller, ampmSize),
// sharing one baseline -- same mixed-size-one-line technique
// drawGameLine uses for the Game Day card's date/venue/time. Handles
// left/center/right alignment itself.
function drawTimelineTimeSplitAmPm(ctx, timeStr, x, y, align, mainSize, ampmSize) {
  const m = timeStr.replace(" ", "").match(/^(.*?)(AM|PM)$/);
  const family = FONT_FAMILY.serif;
  if (!m) {
    ctx.font = "bold " + mainSize + "px \"" + family + "\"";
    ctx.textAlign = align;
    ctx.fillText(timeStr, x, y);
    return;
  }
  const main = m[1], suffix = m[2];
  ctx.font = "bold " + mainSize + "px \"" + family + "\"";
  const mainWidth = ctx.measureText(main).width;
  ctx.font = "bold " + ampmSize + "px \"" + family + "\"";
  const suffixWidth = ctx.measureText(suffix).width;
  const totalWidth = mainWidth + suffixWidth;
  let startX;
  if (align === "left") startX = x;
  else if (align === "right") startX = x - totalWidth;
  else startX = x - totalWidth / 2;
  ctx.textAlign = "left";
  ctx.font = "bold " + mainSize + "px \"" + family + "\"";
  ctx.fillText(main, startX, y);
  ctx.font = "bold " + ampmSize + "px \"" + family + "\"";
  ctx.fillText(suffix, startX + mainWidth, y);
}

// Keeps a marker's text from running off the left/right canvas edge --
// switches text-align near the edges instead of staying centered.
function timelineClampAlign(x) {
  if (x < 90) return "left";
  if (x > CANVAS_WIDTH - 90) return "right";
  return "center";
}
function timelineClampX(x) {
  if (x < 90) return Math.max(x, 4);
  if (x > CANVAS_WIDTH - 90) return Math.min(x, CANVAS_WIDTH - 4);
  return x;
}
// For a centered cluster (the moon icon + its word, both always
// center-anchored regardless of timelineClampAlign) -- keeps its widest
// element (the word, wider than the icon) fully on-canvas near either
// edge instead of just nudging in a few px.
function timelineClampCenterX(x, halfWidth) {
  return Math.max(halfWidth + 4, Math.min(x, CANVAS_WIDTH - halfWidth - 4));
}

// A filled circle + short rays -- deliberately centered exactly on
// sunriseX/sunsetX (never clamped like the text around it), so
// TIMELINE_invertNightColumns bisects it right on the boundary.
function drawTimelineSunIcon(ctx, cx, cy, r) {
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

// Splits "HIGH 4.7" into "HIGH " (larger, bold) + "4.7" (smaller, plain
// weight) sharing one baseline -- same mixed-size-one-line technique as
// drawTimelineTimeSplitAmPm, just with the larger piece first instead of
// last. Spells out HIGH/LOW rather than abbreviating to H/L, and drops
// the "ft" unit -- the card only ever shows one unit, it doesn't need
// repeating at every marker. Serif, not the block/Bungee font used
// elsewhere on this card -- Bungee's "L" reads oddly at this size.
function drawTimelineHLValue(ctx, isHigh, heightFt, x, y, align) {
  const letter = (isHigh ? "HIGH" : "LOW") + " ";
  const value = heightFt.toFixed(1);
  const family = FONT_FAMILY.serif;
  ctx.font = "bold " + TIMELINE_HL_LETTER_SIZE + "px \"" + family + "\"";
  const letterWidth = ctx.measureText(letter).width;
  ctx.font = TIMELINE_HL_VALUE_SIZE + "px \"" + family + "\"";
  const valueWidth = ctx.measureText(value).width;
  const totalWidth = letterWidth + valueWidth;
  let startX;
  if (align === "left") startX = x;
  else if (align === "right") startX = x - totalWidth;
  else startX = x - totalWidth / 2;
  ctx.textAlign = "left";
  ctx.font = "bold " + TIMELINE_HL_LETTER_SIZE + "px \"" + family + "\"";
  ctx.fillText(letter, startX, y);
  ctx.font = TIMELINE_HL_VALUE_SIZE + "px \"" + family + "\"";
  ctx.fillText(value, startX + letterWidth, y);
}

// A tide extremum this close to midnight (either side) sits right where
// the axis wraps around -- there's real risk of running into the
// opposite-edge marker's own label, so for these, the value+time is
// dropped entirely and only the bare "H"/"L" (still with its own
// drop-line) is drawn. Reads ex.label ("6:16 AM"/"12:23 AM"/"10:15 PM")
// rather than redoing a timezone lookup -- it's already the exact
// local wall-clock string this card displays everywhere else.
function timelineIsNearMidnightEdge(label) {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(label || "");
  if (!m) return false;
  let hour = parseInt(m[1], 10) % 12;
  if (m[3].toUpperCase() === "PM") hour += 12;
  const totalMinutes = hour * 60 + parseInt(m[2], 10);
  return totalMinutes < 3 * 60 + 30 || totalMinutes >= 22 * 60;
}

// A reversed-fill variant of drawMoonIcon, just for this card. drawMoonIcon
// (used by the Tide & Fishing card's footer, which has no day/night zones)
// inks the DARK side of the moon and leaves the LIT side blank -- confirmed
// by its own test (a "full" moon there is drawn almost entirely blank, a
// "new" moon almost entirely inked). That reads backwards here: this
// card's invert-the-night-columns pass means whatever's inked in the night
// zone comes out white, and whatever's inked in the day zone stays black --
// so for "a full moon looks white at night, black by day" (the ask), the
// LIT side needs to be what's inked, not the dark side. Fills the whole
// disk black, then paints the same dark-side shape drawMoonIcon would have
// inked back to OPAQUE white (not erased to transparent -- a destination-out
// erase was tried first and technically "worked," but left truly
// transparent holes rather than white, which only look right by accident
// depending on how alpha survives the invert pass/PNG export/1-bit
// packing downstream. An explicit opaque repaint has no such dependency).
function drawTimelineMoonIcon(ctx, cx, cy, r, illum, waxing) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#000";
  ctx.fill();

  const k = Math.max(0, Math.min(1, illum));
  const rx = r * Math.abs(1 - 2 * k);
  const gibbous = k > 0.5;
  // See drawMoonIcon's comment: the waning case mirrors the (proven-
  // correct) waxing construction horizontally rather than flipping the
  // ellipse's arc-direction boolean by hand -- that approach silently
  // froze the icon at exactly half-lit for every illum > 0.5 when waning.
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

// Inverts every pixel (RGB, not alpha) in the given x-range across the
// card's full height -- the "apply the night rule" step. Cheap to call
// twice (once per side of the daylight span) since each call only
// touches its own rectangle.
function TIMELINE_invertNightColumns(ctx, x0, w) {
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

const TIMELINE_MOON_WORD = { rise: "RISE", set: "SET", overhead: "OVER", underfoot: "UNDER" };

function drawTideTimelineCard(ctx, card) {
  const dayStartMs = new Date(card.dayStart).getTime();
  const dayEndMs = new Date(card.dayEnd).getTime();
  function xForTime(iso) {
    const frac = (new Date(iso).getTime() - dayStartMs) / (dayEndMs - dayStartMs);
    return Math.round(frac * CANVAS_WIDTH);
  }

  const sunriseX = card.sunrise ? xForTime(card.sunrise.t) : null;
  const sunsetX = card.sunset ? xForTime(card.sunset.t) : null;

  // ---- Top row: sun icons + times, town name + date ----
  if (card.sunrise) {
    const align = timelineClampAlign(sunriseX);
    const anchorX = timelineClampX(sunriseX);
    ctx.fillStyle = "#000";
    drawTimelineTimeSplitAmPm(ctx, card.sunrise.label, anchorX, 25, align, TIMELINE_TIME_FONT_SIZE, Math.round(TIMELINE_TIME_FONT_SIZE * TIMELINE_AMPM_RATIO));
    drawTimelineSunIcon(ctx, sunriseX, 43, TIMELINE_SUN_ICON_R);
  }
  if (card.sunset) {
    const align = timelineClampAlign(sunsetX);
    const anchorX = timelineClampX(sunsetX);
    ctx.fillStyle = "#000";
    drawTimelineTimeSplitAmPm(ctx, card.sunset.label, anchorX, 25, align, TIMELINE_TIME_FONT_SIZE, Math.round(TIMELINE_TIME_FONT_SIZE * TIMELINE_AMPM_RATIO));
    drawTimelineSunIcon(ctx, sunsetX, 43, TIMELINE_SUN_ICON_R);
  }

  const centerX = (sunriseX != null && sunsetX != null) ? (sunriseX + sunsetX) / 2 : CANVAS_WIDTH / 2;
  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  ctx.font = "bold 24px \"" + FONT_FAMILY.serif + "\"";
  ctx.fillText(card.townName || "", centerX, 22);
  if (card.dateLabel) {
    ctx.font = "bold 18px \"" + FONT_FAMILY.serif + "\"";
    ctx.fillText(card.dateLabel, centerX, 44);
  }

  // Solid opaque black, not a translucent gray -- this is what lets the
  // night-side invert pass turn it genuinely WHITE there instead of just
  // a different shade of gray (an rgba fill would blend with the white
  // background first, and invert that blended color, not pure black).
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, TIMELINE_AXIS_Y);
  ctx.lineTo(CANVAS_WIDTH, TIMELINE_AXIS_Y);
  ctx.stroke();

  // ---- Tide highs/lows, above the axis ----
  (card.tideExtrema || []).forEach((ex) => {
    const x = xForTime(ex.t);
    const align = timelineClampAlign(x);
    const anchorX = timelineClampX(x);
    const lineLen = ex.isHigh ? TIMELINE_HIGH_LINE_LEN : TIMELINE_LOW_LINE_LEN;
    const lineTop = TIMELINE_AXIS_Y - lineLen;
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, lineTop);
    ctx.lineTo(x, TIMELINE_AXIS_Y);
    ctx.stroke();

    // The value-to-time gap is fixed independently of lineLen (30px,
    // sized for TIME_FONT_SIZE's own ascent) -- lineLen only controls
    // how far the whole cluster floats above the axis.
    const timeBaseline = lineTop - 8;
    const valueBaseline = timeBaseline - 30;
    ctx.fillStyle = "#000";
    if (timelineIsNearMidnightEdge(ex.label)) {
      ctx.textAlign = align;
      ctx.font = "bold " + TIMELINE_HL_LETTER_SIZE + "px \"" + FONT_FAMILY.serif + "\"";
      ctx.fillText(ex.isHigh ? "H" : "L", anchorX, timeBaseline);
    } else {
      drawTimelineHLValue(ctx, ex.isHigh, ex.heightFt, anchorX, valueBaseline, align);
      drawTimelineTimeSplitAmPm(ctx, ex.label, anchorX, timeBaseline, align, TIMELINE_TIME_FONT_SIZE, Math.round(TIMELINE_TIME_FONT_SIZE * TIMELINE_AMPM_RATIO));
    }
  });

  // ---- Moon events, below the axis ----
  (card.moonEvents || []).forEach((ev) => {
    const x = xForTime(ev.t);
    const align = timelineClampAlign(x);
    const anchorX = timelineClampX(x);

    const lineBottom = TIMELINE_AXIS_Y + 12;
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, TIMELINE_AXIS_Y);
    ctx.lineTo(x, lineBottom);
    ctx.stroke();

    ctx.fillStyle = "#000";
    const timeY = lineBottom + 20;
    drawTimelineTimeSplitAmPm(ctx, ev.label, anchorX, timeY, align, TIMELINE_TIME_FONT_SIZE, Math.round(TIMELINE_TIME_FONT_SIZE * TIMELINE_AMPM_RATIO));

    const word = TIMELINE_MOON_WORD[ev.kind] || "";
    ctx.font = "bold " + TIMELINE_WORD_FONT_SIZE + "px \"" + FONT_FAMILY.serif + "\"";
    const wordHalfWidth = ctx.measureText(word).width / 2;
    const clusterX = timelineClampCenterX(x, wordHalfWidth);

    const iconY = timeY + 9 + TIMELINE_MOON_ICON_R;
    drawTimelineMoonIcon(ctx, clusterX, iconY, TIMELINE_MOON_ICON_R, card.moonPhase.illumination, card.moonPhase.waxing);

    ctx.textAlign = "center";
    ctx.fillText(word, clusterX, iconY + TIMELINE_MOON_ICON_R + 20);
  });

  // ---- Apply the night rule, last ----
  if (sunriseX != null && sunsetX != null) {
    TIMELINE_invertNightColumns(ctx, 0, sunriseX);
    TIMELINE_invertNightColumns(ctx, sunsetX, CANVAS_WIDTH - sunsetX);
  }
}

// ================= Beach Buddy =================
// A single friendly stick-figure character whose POSE and headline are
// driven by the device's own real conditions (tide, wind, rain, swell,
// moon) -- reusing fetchTideCardData exactly as the "tide" type does, no
// separate data source. No black title banner and no clutter on
// purpose: this card is meant to read at a glance, like a Life is Good
// illustration -- one big headline, an optional short subline, and the
// character. Drawn fresh once a day (same daily job as every other
// dynamic layer), not live/animated -- an e-ink panel can't do frame
// animation, so "alive" here means an expressive POSE, not motion.

const INK = "#000";

// One stick-figure limb segment pair (e.g. upper arm + forearm, or thigh
// + shin) from `origin`. Each angle is DEGREES CLOCKWISE FROM STRAIGHT
// DOWN (0 = hangs straight down, 90 = points right, 180 = points straight
// up, -90 = points left) -- angle2 is relative to angle1 (0 keeps the limb
// straight; nonzero bends it at the elbow/knee). Returns the limb's end
// point, unused here but kept for symmetry with the rest of the rig.
function stickLimb(ctx, origin, angle1, len1, angle2, len2, u) {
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

const STICK_HEAD_R = 0.42;
const STICK_TORSO = 1.5;
const STICK_UPPER = 0.75;
const STICK_LOWER = 0.7;
const STICK_THIGH = 0.85;
const STICK_SHIN = 0.85;

// Named arm/leg angle pairs -- [angle1, angle2] each, see stickLimb.
// `lean` (units of u) shifts the shoulder/head sideways from the hip;
// `rotate` (degrees) spins the WHOLE figure around the hip (see
// drawStickFigure) -- used for "windy" (leaning into it) and "surfing"
// (crouched). Only the poses moodForBeachData actually picks are defined
// here, kept intentionally small.
const STICK_POSES = {
  standing: { armL: [-12, 0], armR: [12, 0], legL: [-10, 0], legR: [10, 0] },
  pointing: { armL: [-12, 0], armR: [80, 0], legL: [-10, 0], legR: [10, 0] },
  // Relaxed/casual -- arms crossed, one foot kicked out. A true reclined
  // "leaned back in a beach chair" pose isn't reachable with this rig
  // (rotate spins the legs along with the torso, which doesn't look like
  // sitting), so this leans on posture instead: arms crossed reads as
  // relaxed/confident even standing upright -- covers low tide and a
  // calm default day (see moodForBeachData). Nighttime stargazing gets
  // its own "stargazing" pose below, not this one -- see its comment
  // for why sharing this pose used to be a real bug.
  lounging: { armL: [65, -55], armR: [-65, 55], legL: [-18, 0], legR: [30, -12] },
  // Upper arm swings out and up (145 degrees -- well past horizontal)
  // BEFORE going vertical, so the hand ends up clear of the head instead
  // of the arm passing straight through it. The umbrella prop is placed
  // at a fixed offset above this exact arm, see BUDDY_PROP_OFFSET.
  umbrella: { armL: [-14, 0], armR: [145, 0], legL: [-14, 0], legR: [14, 0] },
  windy: { armL: [-42, 24], armR: [102, -14], legL: [-34, 0], legR: [12, 0], rotate: -16 },
  surfing: { armL: [-100, 18], armR: [100, -18], legL: [-46, 0], legR: [46, 0], rotate: -8 },
  // Same relaxed arms-crossed geometry as "lounging" -- the physical
  // POSE looks fine either day or night -- but kept as its own named
  // pose so it gets its own Imagen cache entry/scene hint (see
  // IMAGEN_SCENE_HINTS.stargazing in lib/imagen.js). A live report
  // caught the bug this fixes: "lounging" was shared by low tide, a
  // calm day, AND nighttime, so the cached Imagen ILLUSTRATION was
  // always the same bright daytime beach-chair-under-an-umbrella scene
  // regardless of which of those three actually applied -- including
  // at night, alongside a moon-phase headline that made no visual
  // sense next to it.
  stargazing: { armL: [65, -55], armR: [-65, 55], legL: [-18, 0], legR: [30, -12] },
  // Upright and calm (unlike surfing's crouched rotate) -- one arm
  // reaches down at an angle as if planting a paddle in the water, the
  // other relaxed at the side. Legs stay close together, standing
  // squarely on the board rather than braced wide like surfing's.
  paddleboard: { armL: [-15, 0], armR: [50, 24], legL: [-8, 0], legR: [10, 0] },
  // One arm extended down and out at an angle, as if holding a fishing
  // rod out over the water.
  fishing: { armL: [-15, 0], armR: [35, 10], legL: [-10, 0], legR: [10, 0] },
  // A rough approximation of a pedaling stride -- both arms forward as
  // if gripping handlebars, legs spread front/back -- this rig has no
  // way to draw an actual bicycle frame under the figure, so the "bike"
  // prop (see drawProp) carries that half of the scene.
  biking: { armL: [20, -20], armR: [20, 20], legL: [-25, 15], legR: [25, -15] },
  // Arm raised toward the head/mouth, as if holding a cup.
  coffee: { armL: [-15, 0], armR: [130, -60], legL: [-10, 0], legR: [10, 0] },
  // Same raised-arm-to-mouth geometry as "coffee" -- eating a turkey
  // drumstick is the same gesture, just a different prop (see
  // drawProp's "turkey" branch) and its own Imagen scene hint/cache
  // entry. See isThanksgiving/moodForBeachData for when this fires.
  turkey: { armL: [-15, 0], armR: [130, -60], legL: [-10, 0], legR: [10, 0] },
  // Same relaxed arms-crossed geometry as "lounging"/"stargazing" --
  // watching the horizon looks fine with this same posture -- kept as
  // their own named poses (see moodForBeachData) purely so sunrise and
  // sunset each get their own Imagen cache entry/scene hint, the same
  // reasoning stargazing's own comment explains.
  sunrise: { armL: [65, -55], armR: [-65, 55], legL: [-18, 0], legR: [30, -12] },
  sunset: { armL: [65, -55], armR: [-65, 55], legL: [-18, 0], legR: [30, -12] },
  // Same raised-arm geometry as "pointing" -- gesturing at the
  // Christmas tree beside him reads the same way pointing out at the
  // ocean does. Kept as its own named pose (like turkey/coffee above)
  // purely so it gets its own Imagen cache entry/scene hint -- sharing
  // "pointing"'s cache key would mean a high-tide render and this one
  // reuse the exact same cached illustration.
  christmasTree: { armL: [-12, 0], armR: [80, 0], legL: [-10, 0], legR: [10, 0] },
  // Both forearms bent in toward the center, as if holding an open book
  // at chest height -- legs kept the same relaxed cross-legged geometry
  // "lounging" already uses (this rig can't truly sit any more than it
  // can kneel, see that pose's own comment), just paired with a
  // different arm gesture instead of arms-crossed.
  reading: { armL: [35, -50], armR: [-35, 50], legL: [-18, 0], legR: [30, -12] },
  // A low, wide stance (same spread "biking" uses, standing in for a
  // crouch this rig can't draw any more than it can draw sitting) with
  // one arm reaching down and out, as if patting the sand into shape.
  sandcastle: { armL: [-15, 0], armR: [50, 30], legL: [-25, 15], legR: [25, -15] },
  // A gentle, asymmetric walking stride (unlike biking's symmetric
  // spread) with one arm reaching down and slightly forward, as if
  // bending to pick up a shell.
  beachcombing: { armL: [-15, 0], armR: [25, 20], legL: [-25, 10], legR: [18, -8] },
  // Another gentle walking stride, this one with one arm down at a
  // shallower angle holding a leash (see the "dog" prop below) rather
  // than reaching down to the sand.
  dogwalk: { armL: [-15, 0], armR: [15, 5], legL: [-20, 8], legR: [18, -8] },
  // Same relaxed arms-crossed geometry as lounging/stargazing/sunrise/
  // sunset above -- sitting by a fire looks fine with this same
  // posture -- kept as its own named pose purely for its own Imagen
  // cache entry/scene hint, same reasoning those poses already give.
  bonfire: { armL: [65, -55], armR: [-65, 55], legL: [-18, 0], legR: [30, -12] },
  // Same relaxed arms-crossed geometry as lounging/stargazing/sunrise/
  // sunset/bonfire above -- this one happens to double as "hugging
  // himself for warmth" without needing any different angles. Its own
  // named pose purely for its own Imagen cache entry/scene hint, same
  // reasoning those poses already give.
  bundledUp: { armL: [65, -55], armR: [-65, 55], legL: [-18, 0], legR: [30, -12] },
  // One arm raised straight up, watching fireworks burst overhead --
  // shared by both newyear and july4th below (same arm geometry, each
  // its own named pose purely for a separate Imagen cache entry/scene
  // hint, same reasoning sunrise/sunset already give).
  newyear: { armL: [-15, 0], armR: [100, -10], legL: [-10, 0], legR: [10, 0] },
  july4th: { armL: [-15, 0], armR: [100, -10], legL: [-10, 0], legR: [10, 0] },
  // Same raised-arm "pointing" geometry as christmasTree above --
  // gesturing at the heart/pumpkin beside him, same reasoning.
  valentines: { armL: [-12, 0], armR: [80, 0], legL: [-10, 0], legR: [10, 0] },
  halloween: { armL: [-12, 0], armR: [80, 0], legL: [-10, 0], legR: [10, 0] },
  // Same raised-arm-to-mouth geometry as "coffee"/"turkey" above --
  // holding a cocoa mug is the same gesture, just a different prop (see
  // drawProp's "cocoaCup" branch) and its own Imagen scene hint/cache
  // entry.
  cocoa: { armL: [-15, 0], armR: [130, -60], legL: [-10, 0], legR: [10, 0] }
};

// Draws one stick figure WITH a small face (two dot eyes, a smile arc) --
// unlike a generic faceless stick figure, personality is the whole point
// here, so the face is always on, not optional. `hipX,hipY` is the
// figure's HIP point, not its feet -- torso/head go up from there, legs
// go down.
function drawStickFigure(ctx, hipX, hipY, u, poseName) {
  const pose = STICK_POSES[poseName] || STICK_POSES.standing;
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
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

  // Two dot eyes + a smiling mouth arc -- deliberately tiny and simple
  // (this head is only ~30-35px across at the sizes this card uses), but
  // this is the single biggest thing that makes the figure read as a
  // friendly character rather than a bare diagram.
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

// Small decorative icons in the same simple line-art style as the design
// tool's own sticker library (circles/arcs/lines, solid black ink, no
// fine gradients that would vanish under a 1-bit threshold).
function drawProp(ctx, kind, x, y, s) {
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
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
    // Horizontal, lying flat under the figure's feet -- a vertical board
    // reads as a shield/wall beside the figure instead.
    ctx.beginPath();
    ctx.ellipse(x, y, s * 0.75, s * 0.16, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.65, y);
    ctx.lineTo(x + s * 0.65, y);
    ctx.stroke();
  } else if (kind === "paddleboard") {
    // Longer and flatter than surfboard (a real paddleboard is a good
    // deal longer than a surfboard), floating flat under the figure's
    // feet, same reasoning as surfboard's own horizontal orientation.
    ctx.beginPath();
    ctx.ellipse(x, y, s * 0.95, s * 0.13, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.85, y);
    ctx.lineTo(x + s * 0.85, y);
    ctx.stroke();
  } else if (kind === "kite") {
    // A simple diamond, strung from two crossed struts, with a short
    // tail -- positioned up and to the side of the windy pose's already-
    // raised arm (see BUDDY_PROP_OFFSET), with a string line drawn back
    // down to roughly where that hand is.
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
    // Tail: a few short zigzag flicks trailing below the bottom point.
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.45);
    for (let i = 1; i <= 3; i++) {
      ctx.lineTo(x + (i % 2 ? s * 0.12 : -s * 0.12), y + s * 0.45 + i * s * 0.18);
    }
    ctx.stroke();
    // String, back down toward the flying hand.
    ctx.beginPath();
    ctx.moveTo(x - s * 0.15, y + s * 0.45);
    ctx.lineTo(x - s * 0.9, y + s * 1.4);
    ctx.stroke();
  } else if (kind === "fishingRod") {
    // A single diagonal rod from roughly hand height down toward the
    // water, with a straight line (the cast) continuing on past the tip.
    ctx.beginPath();
    ctx.moveTo(x - s * 0.3, y - s * 0.3);
    ctx.lineTo(x + s * 0.55, y + s * 0.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + s * 0.55, y + s * 0.35);
    ctx.lineTo(x + s * 0.15, y + s * 1.3);
    ctx.stroke();
  } else if (kind === "bike") {
    // Two wheel circles joined by a simple frame -- this rig has no way
    // to draw the figure actually sitting astride it, so this is drawn
    // beside/under the figure's feet, the same "prop supplies what the
    // limb rig can't" idea surfboard/paddleboard already use.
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
    // A simple mug with a handle and two short steam wisps -- drawn near
    // the raised hand of the "coffee" pose.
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
  } else if (kind === "cocoaCup") {
    // Same mug body as coffeeCup, but two small marshmallow circles
    // floating on top instead of steam wisps -- the one visual detail
    // that distinguishes this from an ordinary coffee without needing a
    // whole different mug shape.
    ctx.beginPath();
    ctx.rect(x - s * 0.28, y - s * 0.05, s * 0.56, s * 0.4);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + s * 0.28, y + s * 0.15, s * 0.16, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x - s * 0.1, y - s * 0.1, s * 0.09, 0, Math.PI * 2);
    ctx.arc(x + s * 0.08, y - s * 0.13, s * 0.07, 0, Math.PI * 2);
    ctx.stroke();
  } else if (kind === "donut") {
    // A ring (outer circle + white inner circle, same "punch a hole"
    // technique the moon prop already uses).
    ctx.beginPath();
    ctx.arc(x, y, s * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(x, y, s * 0.12, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "turkey") {
    // A roasted drumstick -- a solid oval "meat" end, a thin bone
    // handle below it, and a short crossbar at the tip (the classic
    // cartoon-drumstick silhouette). Held up near the "turkey" pose's
    // raised hand, same idea as coffeeCup near the "coffee" pose's own.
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
    // Long diagonal streaks, narrow enough to stay over the head/
    // shoulders (not spread out wide like windLines) and long enough
    // to visibly run from just above the head down across it and the
    // upper torso (see BUDDY_PROP_OFFSET's anchor, just above head-top)
    // -- unlike "umbrella", there's nothing shielding him; the rain
    // falls right on top of the figure, which is the whole point of
    // this pose.
    for (let i = 0; i < 5; i++) {
      const dx = (i - 2) * s * 0.16;
      const dy0 = (i % 2) * s * 0.12;
      ctx.beginPath();
      ctx.moveTo(x + dx, y + dy0 - s * 0.15);
      ctx.lineTo(x + dx - s * 0.1, y + dy0 + s * 1.3);
      ctx.stroke();
    }
  } else if (kind === "christmasTree") {
    // A simple pine tree standing beside Buddy on the sand -- this rig
    // has no way to draw him next to a tree taller than himself any
    // other way, same "prop supplies what the limb rig can't" idea
    // bike/surfboard/paddleboard already use above. `y` here is GROUND
    // level (the trunk's base), with everything else built upward from
    // there: a short trunk, three stacked triangles narrowing toward
    // the top (each tier's base overlapping into the tier below so the
    // silhouette reads as one continuous tree, not three stacked
    // ones), and a small star on top. Solid black fills throughout, no
    // gray/gradients, same flat-prop style as donut/moon above (see
    // STYLE_PREFIX in lib/imagen.js for why the Imagen version holds to
    // the same rule).
    const trunkH = s * 0.3;
    ctx.beginPath();
    ctx.rect(x - s * 0.08, y - trunkH, s * 0.16, trunkH);
    ctx.fill();
    const tier = (baseY, halfW, h) => {
      ctx.beginPath();
      ctx.moveTo(x, baseY - h);
      ctx.lineTo(x + halfW, baseY);
      ctx.lineTo(x - halfW, baseY);
      ctx.closePath();
      ctx.fill();
    };
    tier(y - trunkH * 0.6, s * 0.55, s * 0.55);
    tier(y - trunkH - s * 0.35, s * 0.44, s * 0.5);
    tier(y - trunkH - s * 0.7, s * 0.32, s * 0.45);
    const topY = y - trunkH - s * 1.15;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
      const px = x + Math.cos(a) * s * 0.16, py = topY + Math.sin(a) * s * 0.16;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else if (kind === "book") {
    // A simple open book -- two flat pages meeting at a spine, held at
    // chest height between both hands (see "reading" in STICK_POSES).
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - s * 0.5, y - s * 0.12);
    ctx.lineTo(x - s * 0.5, y + s * 0.28);
    ctx.lineTo(x, y + s * 0.4);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + s * 0.5, y - s * 0.12);
    ctx.lineTo(x + s * 0.5, y + s * 0.28);
    ctx.lineTo(x, y + s * 0.4);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + s * 0.4);
    ctx.stroke();
  } else if (kind === "sandcastleProp") {
    // A simple sandcastle beside Buddy -- `y` is GROUND level, built
    // upward from there same as christmasTree above. A wide base
    // block, three crenellation teeth on top, and a small flag.
    const baseH = s * 0.4;
    ctx.beginPath();
    ctx.rect(x - s * 0.55, y - baseH, s * 1.1, baseH);
    ctx.fill();
    const toothW = s * 0.22, toothH = s * 0.2;
    [-0.45, 0, 0.45].forEach((dx) => {
      ctx.beginPath();
      ctx.rect(x + dx * s - toothW / 2, y - baseH - toothH, toothW, toothH);
      ctx.fill();
    });
    ctx.beginPath();
    ctx.moveTo(x, y - baseH - toothH);
    ctx.lineTo(x, y - baseH - toothH - s * 0.3);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y - baseH - toothH - s * 0.3);
    ctx.lineTo(x + s * 0.2, y - baseH - toothH - s * 0.22);
    ctx.lineTo(x, y - baseH - toothH - s * 0.14);
    ctx.closePath();
    ctx.fill();
  } else if (kind === "shells") {
    // A couple of small shells in the sand near Buddy's feet -- each a
    // shallow fanned outline with a handful of radiating ridge lines,
    // same "a prop can be smaller than the figure itself" idea
    // donut/star already use.
    const shell = (cx, cy, r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI, 0);
      ctx.closePath();
      ctx.stroke();
      for (let i = 0; i <= 4; i++) {
        const a = Math.PI + (i / 4) * Math.PI;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.stroke();
      }
    };
    shell(x, y, s * 0.26);
    shell(x + s * 0.5, y + s * 0.08, s * 0.16);
  } else if (kind === "dog") {
    // A simple dog walking beside Buddy, facing back toward him -- body,
    // four short legs, a head with two triangle ears, a tail trailing
    // to the far side, and a leash line from the collar back up toward
    // the "dogwalk" pose's own lowered hand (see BUDDY_PROP_OFFSET.dog,
    // placed to Buddy's side so this reads correctly).
    ctx.beginPath();
    ctx.ellipse(x, y, s * 0.4, s * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();
    [-0.2, 0.2].forEach((dx) => {
      ctx.beginPath();
      ctx.moveTo(x + dx * s, y + s * 0.14);
      ctx.lineTo(x + dx * s, y + s * 0.34);
      ctx.stroke();
    });
    const headX = x - s * 0.46, headY = y - s * 0.06;
    ctx.beginPath();
    ctx.arc(headX, headY, s * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(headX - s * 0.04, headY - s * 0.14);
    ctx.lineTo(headX + s * 0.04, headY - s * 0.3);
    ctx.lineTo(headX + s * 0.12, headY - s * 0.14);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + s * 0.38, y - s * 0.02);
    ctx.quadraticCurveTo(x + s * 0.58, y - s * 0.2, x + s * 0.5, y - s * 0.36);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(headX - s * 0.12, headY - s * 0.02);
    ctx.lineTo(headX - s * 0.55, headY - s * 0.85);
    ctx.stroke();
  } else if (kind === "bonfire") {
    // A small campfire beside Buddy -- `y` is GROUND level, same
    // upward-build convention as christmasTree/sandcastleProp above. A
    // teepee of crossed logs at the base, with a few flame shapes
    // (simple curved teardrops) rising above it.
    ctx.beginPath();
    ctx.moveTo(x - s * 0.4, y);
    ctx.lineTo(x + s * 0.4, y - s * 0.35);
    ctx.moveTo(x + s * 0.4, y);
    ctx.lineTo(x - s * 0.4, y - s * 0.35);
    ctx.moveTo(x - s * 0.45, y - s * 0.05);
    ctx.lineTo(x + s * 0.45, y - s * 0.05);
    ctx.stroke();
    const flame = (cx, topY, baseY, w) => {
      ctx.beginPath();
      ctx.moveTo(cx, topY);
      ctx.quadraticCurveTo(cx + w, (topY + baseY) / 2, cx, baseY);
      ctx.quadraticCurveTo(cx - w, (topY + baseY) / 2, cx, topY);
      ctx.closePath();
      ctx.fill();
    };
    flame(x, y - s * 0.9, y - s * 0.3, s * 0.22);
    flame(x - s * 0.22, y - s * 0.65, y - s * 0.3, s * 0.14);
    flame(x + s * 0.22, y - s * 0.6, y - s * 0.3, s * 0.13);
  } else if (kind === "fireworksBurst") {
    // A firework bursting overhead -- unlike "sun" (a filled circle with
    // short even rays), this is just the rays themselves, longer and at
    // slightly uneven lengths, radiating from a single point with no
    // center shape, and a small spark dot at the tip of every other ray.
    const rayCount = 12;
    for (let i = 0; i < rayCount; i++) {
      const a = (i / rayCount) * Math.PI * 2;
      const len = s * (0.55 + (i % 3) * 0.08);
      const tipX = x + Math.cos(a) * len, tipY = y + Math.sin(a) * len;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      if (i % 2 === 0) {
        ctx.beginPath();
        ctx.arc(tipX, tipY, s * 0.04, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (kind === "heart") {
    // A heart beside Buddy -- two lobes meeting at a bottom point, via
    // two bezier curves, filled solid same as donut/moon's flat-fill
    // style.
    const w = s * 0.5, h = s * 0.46;
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.5);
    ctx.bezierCurveTo(x - w, y - h * 0.3, x - w * 0.5, y - h, x, y - h * 0.3);
    ctx.bezierCurveTo(x + w * 0.5, y - h, x + w, y - h * 0.3, x, y + h * 0.5);
    ctx.closePath();
    ctx.fill();
  } else if (kind === "pumpkin") {
    // A jack-o-lantern beside Buddy -- `y` is GROUND level (base of the
    // pumpkin), same upward-build convention as christmasTree/
    // sandcastleProp/bonfire above. A round body with a short stem, and
    // bigger triangle eyes plus a jagged zigzag mouth punched out in
    // white (same "punch a hole" technique moon/donut already use) --
    // sized generously since a subtler face vanishes at this icon's
    // small scale.
    const r = s * 0.48;
    const cy = y - r;
    ctx.beginPath();
    ctx.arc(x, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.rect(x - s * 0.06, cy - r - s * 0.16, s * 0.12, s * 0.18);
    ctx.fill();
    ctx.fillStyle = "#fff";
    const eye = (ex) => {
      ctx.beginPath();
      ctx.moveTo(x + ex - r * 0.22, cy - r * 0.08);
      ctx.lineTo(x + ex + r * 0.22, cy - r * 0.08);
      ctx.lineTo(x + ex, cy - r * 0.38);
      ctx.closePath();
      ctx.fill();
    };
    eye(-r * 0.42);
    eye(r * 0.42);
    ctx.beginPath();
    ctx.moveTo(x - r * 0.5, cy + r * 0.3);
    for (let i = 1; i <= 4; i++) {
      const tx = x - r * 0.5 + i * (r * 1.0 / 4);
      const ty = cy + r * (i % 2 ? 0.55 : 0.3);
      ctx.lineTo(tx, ty);
    }
    ctx.lineTo(x + r * 0.5, cy + r * 0.3);
    ctx.closePath();
    ctx.fill();
  }
}

// Fixed (dx, dy) offsets from the figure's hip, in units of u -- simpler
// and more reliable than computing a rotated pose's actual hand/foot
// position, and each is tuned to sit naturally against the one pose it's
// paired with in moodForBeachData (e.g. "umbrella" the prop only ever
// appears with the "umbrella" pose's raised hand).
const BUDDY_PROP_OFFSET = {
  umbrella: { dx: 1.15, dy: -2.95 },
  wave: { dx: 0, dy: 1.9 },
  moon: { dx: 1.7, dy: -2.1 },
  star: { dx: -1.7, dy: -2.3 },
  windLines: { dx: -1.7, dy: -0.7 },
  surfboard: { dx: 0, dy: 1.75 },
  paddleboard: { dx: 0, dy: 1.75 },
  sun: { dx: -1.9, dy: -2.6 },
  // Up and to the side of the windy pose's own raised arm (armR swings
  // up past horizontal, same idea umbrella's offset already uses).
  kite: { dx: 1.3, dy: -3.4 },
  // Out past the fishing pose's own downward-angled arm.
  fishingRod: { dx: 1.3, dy: -0.6 },
  bike: { dx: 0, dy: 1.6 },
  // Near the coffee pose's own raised hand.
  coffeeCup: { dx: 1.1, dy: -1.7 },
  donut: { dx: -1.4, dy: -0.3 },
  // Standing beside Buddy on his left, base at the same ground level
  // his feet are (legs run STICK_THIGH+STICK_SHIN = 1.7u below the
  // hip), well clear of his body so the tree doesn't overlap the
  // raised "pointing" arm this pose reuses (see STICK_POSES.christmasTree).
  christmasTree: { dx: -2.1, dy: 1.7 },
  // Same raised hand as "coffee" (identical arm geometry), same offset.
  turkey: { dx: 1.1, dy: -1.7 },
  // Centered above the head (headR 0.42u, head top sits around -2.4u
  // below the shoulder's own -1.5u) -- the streaks drawn in drawProp
  // extend down from there across the head/shoulders.
  rainDrops: { dx: 0, dy: -2.6 },
  // Where both forearms converge in the "reading" pose -- roughly
  // chest height, centered (both arms bend in toward the middle, not
  // off to one side like a single-raised-hand pose).
  book: { dx: 0, dy: -1.1 },
  // To the side of the "sandcastle" pose's own reaching-down arm (armR
  // angles down and out), ground level same as bike/christmasTree.
  sandcastleProp: { dx: 1.8, dy: 1.6 },
  // Near the "beachcombing" pose's own reaching-down arm, ground level.
  shells: { dx: 1.0, dy: 1.5 },
  // To Buddy's side at ground level, near the "dogwalk" pose's own
  // lowered hand -- drawn facing back toward him (see drawProp's own
  // comment on "dog").
  dog: { dx: 2.7, dy: 1.6 },
  // Standing beside Buddy at ground level, same scale/placement idea as
  // christmasTree/sandcastleProp above, just on the opposite side.
  bonfire: { dx: -2.0, dy: 1.5 },
  // Up and to the side of the newyear/july4th poses' own raised arm
  // (armR swings up past horizontal, same idea umbrella/kite's offsets
  // already use) -- NOT directly overhead: the rays' own reach (up to
  // ~0.7 of the prop's size, see drawProp) would otherwise run straight
  // into the headline text above.
  fireworksBurst: { dx: 1.6, dy: -1.2 },
  // In the sand beside Buddy's own "pointing"-style raised arm (see
  // STICK_POSES.valentines), ground level.
  heart: { dx: 1.8, dy: 1.3 },
  // Beside Buddy's own "pointing"-style raised arm (see
  // STICK_POSES.halloween), ground level, same placement idea
  // christmasTree/sandcastleProp already use.
  pumpkin: { dx: 1.8, dy: 1.6 },
  // Same raised hand as "coffee"/"turkey" (identical arm geometry), same
  // offset.
  cocoaCup: { dx: 1.1, dy: -1.7 }
};

// Picks today's headline + pose from the SAME payload fetchTideCardData
// already returns for the "tide" type -- no separate data source. Rules
// are checked in priority order: rain, wind (kite flying), surf, calm-
// water paddleboarding, a business-hours tide, catching sunrise/sunset
// itself, tonight's sky (nighttime fallback), a good fishing window,
// and finally a rotating set of calm-day activities as the last
// resort. Every branch degrades gracefully when a field is missing (a
// down Open-Meteo call leaves data.weather null, same contract as the
// Tide & Fishing card).
//
// Rewritten to judge rain/wind/swell/tide against a fixed BUSINESS
// HOURS window (10:00am-4:30pm local, see businessHoursStart/End in
// fetchTideCardData) instead of the literal instant `now` happens to
// be. The reason: this card's own daily refresh (regenerateCountdownDesigns
// in index.js) runs once a day, overnight -- checking "is it raining/
// windy/surfing/is there a tide RIGHT NOW" at 4-5am local (as this used
// to) meant those branches were almost never true for a real device,
// since it's before dawn nearly everywhere in the US: the card
// defaulted to the nighttime moon-phase branch almost every single day,
// regardless of what the actual day ahead looked like. Checking
// forecast conditions across business hours instead means the card
// reflects "what will today look like," reachable at any generation
// time -- exactly what a once-a-day forecast card should do. The
// nighttime moon-phase branch still exists, just demoted to a fallback
// for whenever NONE of the business-hours signals fire AND the render
// itself is happening at night (the live design-tool preview opened in
// the evening, or the daily job running pre-dawn on an otherwise calm
// day) -- so it's still reachable, just no longer the default outcome
// for most days.
// U.S. Thanksgiving: the fourth Thursday of November. Checked against
// the device's own LOCAL calendar date (data.timeZone), not raw UTC --
// `now` can read as Thursday UTC while it's already Friday morning on
// the US east coast, or still Wednesday night out west, right around
// the holiday's own midnight boundary.
function isThanksgiving(at, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric", weekday: "short" }).formatToParts(at);
  const get = (type) => parts.find((p) => p.type === type).value;
  if (get("weekday") !== "Thu" || Number(get("month")) !== 11) return false;
  const day = Number(get("day"));
  return day >= 22 && day <= 28;
}

// U.S. December, checked against the device's own LOCAL calendar month
// (data.timeZone) -- same reasoning isThanksgiving's own comment gives
// for why raw UTC alone isn't right near a month boundary. Same
// "overrides everything, checked first" treatment Thanksgiving gets,
// just stretched across the whole month instead of one day.
function isDecember(at, timeZone) {
  const month = new Intl.DateTimeFormat("en-US", { timeZone, month: "numeric" }).format(at);
  return Number(month) === 12;
}

// Winter, for the "bundled up" calm-day variant below -- a wider window
// than isDecember's own month (Jan/Feb get genuinely cold too), checked
// the same local-calendar-month way.
function isWinter(at, timeZone) {
  const month = Number(new Intl.DateTimeFormat("en-US", { timeZone, month: "numeric" }).format(at));
  return month === 12 || month === 1 || month === 2;
}

// A fixed U.S.-calendar month/day holiday (New Year's/Valentine's/July
// 4th/Halloween below) -- unlike Thanksgiving (a specific WEEKDAY) or
// December (a whole month), these just land on the same calendar date
// every year, so one shared helper covers all four. Checked against the
// device's own LOCAL calendar date, same isThanksgiving/isDecember
// reasoning for why raw UTC alone isn't right near a day boundary.
function isFixedHoliday(at, timeZone, month, day) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, month: "numeric", day: "numeric" }).formatToParts(at);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return get("month") === month && get("day") === day;
}

function moodForBeachData(data, now) {
  const at = now || new Date();
  const nowMs = at.getTime();
  const weather = data.weather || {};

  // One day a year, Buddy's doing one thing: Thanksgiving dinner,
  // rain/wind/tide/everything else be damned -- literally: the scene
  // is always Buddy eating a turkey leg at his table WHILE it rains
  // on him, undeterred, rather than conditioning rain on the actual
  // forecast (there's no umbrella/shelter in this one -- that's the
  // joke). Checked first and returns immediately, ahead of every
  // other branch below.
  if (isThanksgiving(at, data.timeZone || "America/New_York")) {
    return { pose: "turkey", headline: "HAPPY THANKSGIVING", sub: null, props: ["turkey", "rainDrops"] };
  }
  // Four more fixed-date holidays, same "overrides everything, checked
  // first" treatment Thanksgiving gets above -- each is just one day a
  // year, so forcing the scene regardless of the actual forecast is the
  // same acceptable tradeoff Thanksgiving's own comment already makes.
  const tz = data.timeZone || "America/New_York";
  if (isFixedHoliday(at, tz, 1, 1)) {
    return { pose: "newyear", headline: "HAPPY NEW YEAR", sub: null, props: ["fireworksBurst"] };
  }
  if (isFixedHoliday(at, tz, 2, 14)) {
    return { pose: "valentines", headline: "HAPPY VALENTINE'S DAY", sub: null, props: ["heart"] };
  }
  if (isFixedHoliday(at, tz, 7, 4)) {
    return { pose: "july4th", headline: "HAPPY 4TH OF JULY", sub: null, props: ["fireworksBurst"] };
  }
  if (isFixedHoliday(at, tz, 10, 31)) {
    return { pose: "halloween", headline: "HAPPY HALLOWEEN", sub: null, props: ["pumpkin"] };
  }
  const bhStartMs = data.businessHoursStart ? new Date(data.businessHoursStart.t).getTime() : null;
  const bhEndMs = data.businessHoursEnd ? new Date(data.businessHoursEnd.t).getTime() : null;
  const overlapsBusinessHours = (startMs, endMs) => bhStartMs != null && bhEndMs != null && startMs <= bhEndMs && endMs >= bhStartMs;

  // A big sun only gets added to a scene's props on a genuinely mostly-
  // clear business-hours forecast -- NOT on rain/wind/night branches
  // regardless of this value (checked explicitly at each of those
  // return points below, not just inferred from cloud cover, since a
  // rare high-cloud-but-technically-dry reading shouldn't put a sun
  // over Jake holding an umbrella).
  const sunny = weather.businessHoursCloudCoverPct != null && weather.businessHoursCloudCoverPct <= 20;

  // Once business hours (10am-4:30pm local) have actually ELAPSED for
  // today, none of the business-hours-forecast branches below (rain,
  // wind, swell, paddleboard, tide) should fire anymore -- a live
  // report caught this: with Beach Buddy now refreshing hourly (see
  // regenerateBeachBuddyDesigns in index.js), an evening/nighttime
  // render was still showing "LOW TIDE 4:25 PM" and a bright sun,
  // because that 4:25pm tide genuinely was inside business hours --
  // it's just also long over by the time anyone's looking at it in the
  // dark. Before the hourly job existed, always forward-looking into
  // business hours (regardless of literal `now`) was the whole point --
  // a once-daily render needed to represent the day ahead no matter
  // when it happened to run. Now that every render is at most an hour
  // stale, that workaround isn't needed anymore for the FORWARD-looking
  // half (a pre-business-hours run still correctly looks ahead, since
  // `nowMs <= bhEndMs` stays true), only for the "and don't keep
  // reporting it after it's over" half added here.
  const businessHoursOver = bhEndMs != null && nowMs > bhEndMs;

  const rainWindows = weather.rainWindows || [];
  const businessRain = !businessHoursOver && rainWindows.find((w) => overlapsBusinessHours(new Date(w.start).getTime(), new Date(w.end).getTime()));
  if (businessRain) {
    // December used to override this whole function unconditionally (see
    // this function's own git history) -- now it only takes over the rain
    // scene specifically: a real forecast rain window in business hours,
    // in December, draws Buddy's rainy holiday scene (the one hand-
    // supplied image this always resolves to, see getOrGenerateBeachBuddyArt
    // in index.js) instead of the plain umbrella scene below, so the
    // picture actually matches "it's raining" rather than always showing
    // regardless of the forecast. A DRY December day falls all the way
    // through to the ordinary wind/cold/surf/tide/calm-day branches below,
    // same as any other month -- no holiday-only fallback scene.
    if (isDecember(at, tz)) {
      // Christmas Day itself gets its own headline -- device's own local
      // date, same isFixedHoliday helper every other single-day holiday
      // above uses. Every other rainy December day keeps the general
      // HAPPY HOLIDAYS wording.
      const headline = isFixedHoliday(at, tz, 12, 25) ? "MERRY CHRISTMAS" : "HAPPY HOLIDAYS";
      return { pose: "christmasTree", headline, sub: null, props: ["christmasTree", "rainDrops"] };
    }
    const activeNow = nowMs >= new Date(businessRain.start).getTime() && nowMs <= new Date(businessRain.end).getTime();
    return {
      pose: "umbrella",
      headline: activeNow ? "RAINY DAY" : "RAIN LATER",
      sub: businessRain.label.replace("RAIN LIKELY ", ""),
      props: ["umbrella"]
    };
  }

  // A real business-hours forecast peak (not "right now") beats
  // needing an explicit ramp pattern -- a day that's just uniformly
  // windy all afternoon is still windy, ramp or no ramp. windRamp's own
  // search window already self-limits to [now, dusk] (see
  // computeWindRamp in astro.js), so it naturally stops firing once
  // dusk has passed regardless of businessHoursOver -- the explicit
  // gate here is really for the OTHER half (a stale peak reading).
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

  // A genuinely cold business-hours forecast (not just a chilly dawn --
  // see businessHoursAirTempF's own "average, not peak" comment in
  // astro.js). 45°F is a rough "most people would bundle up at the
  // beach" line for the continental US coast this product targets, not
  // a precise meteorological threshold. Checked ahead of surf/paddleboard
  // (water-activity suitability doesn't care about air temperature) but
  // after rain/wind (the two conditions that already read as "stay
  // inside" on their own).
  const bhAirTempF = weather.businessHoursAirTempF;
  if (!businessHoursOver && bhAirTempF != null && bhAirTempF <= 45) {
    return { pose: "bundledUp", headline: "CHILLY", sub: bhAirTempF + "°F", props: [] };
  }

  const bhSwellFt = weather.businessHoursSwell ? weather.businessHoursSwell.heightFt : null;
  if (!businessHoursOver && bhSwellFt != null && bhSwellFt >= 3) {
    return { pose: "surfing", headline: "SURF'S UP", sub: bhSwellFt + " FT SWELL", props: ["surfboard"] };
  }

  // Calm-water conditions: small waves AND light wind, both required --
  // choppy-but-small or calm-but-windy water isn't really paddleboard
  // weather. Checked after surfing (>=3ft) so the two branches stay
  // mutually exclusive on wave height, though the actual priority order
  // between them doesn't matter since they never both fire.
  if (!businessHoursOver && bhSwellFt != null && bhSwellFt <= 2 && bhWindMph != null && bhWindMph < 12) {
    const props = ["paddleboard"];
    if (sunny) props.push("sun");
    return { pose: "paddleboard", headline: "PADDLE DAY", sub: bhWindMph + " MPH WIND", props };
  }

  // Only a tide actually falling inside business hours is headline-
  // worthy -- an early-morning or late-evening tide isn't something
  // anyone glancing at their desk during the day will ever see happen.
  // extrema is chronological, so the LAST one remaining after filtering
  // to the window is the LATER of however many qualify -- not the
  // earliest/soonest, which is what a plain "next upcoming" pick would
  // give. Also gated on !businessHoursOver -- once evening/night hits,
  // even a real business-hours tide is old news by then, not a
  // headline (see businessHoursOver's own comment).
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

  // Catching the moment itself -- checked against literal `now`, not
  // the business-hours window (sunrise/sunset are their own, separate
  // real signal, nothing to do with business hours). A generous
  // 40-minute window on each side reliably catches at least one of
  // Beach Buddy's own hourly refreshes (see regenerateBeachBuddyDesigns
  // in index.js) even though those land on the hour, not at the exact
  // sunrise/sunset instant.
  const SUNRISE_SUNSET_WINDOW_MS = 40 * 60000;
  if (data.sunrise && Math.abs(nowMs - new Date(data.sunrise.t).getTime()) <= SUNRISE_SUNSET_WINDOW_MS) {
    return { pose: "sunrise", headline: "SUNRISE " + data.sunrise.label, sub: null, props: ["sun"] };
  }
  if (data.sunset && Math.abs(nowMs - new Date(data.sunset.t).getTime()) <= SUNRISE_SUNSET_WINDOW_MS) {
    return { pose: "sunset", headline: "SUNSET " + data.sunset.label, sub: null, props: ["sun"] };
  }

  // Nothing notable is forecast for business hours -- if this render is
  // actually happening at night, show tonight's sky instead of a bland
  // default; otherwise it really is just a calm, unremarkable day.
  const daytime = !!(data.sunrise && data.sunset && nowMs >= new Date(data.sunrise.t).getTime() && nowMs <= new Date(data.sunset.t).getTime());
  if (!daytime) {
    // A note about whichever of moonrise/moonset/sunrise is still ahead
    // tonight, soonest first -- real, specific info rather than a bare
    // moon-phase headline and nothing else. On a genuinely clear night
    // (same businessHoursCloudCoverPct signal "sunny" uses for the
    // daytime branches -- "clear skies" isn't just a daytime concept),
    // that note is replaced with an explicit stargazing callout instead
    // -- NEVER a "sun" prop here regardless of `sunny`, unlike the
    // daytime branches: a sun icon showing at night makes no sense even
    // if it's meant to represent a clear sky, so clear-at-night is
    // conveyed through text only, with the moon/star props already
    // doing the visual work.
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

  // Nothing time-sensitive applies either. A good fishing window
  // (data.fishingScore, the same "Poor"/"Fair"/"Good"/"Excellent" signal
  // the Tide & Fishing card already computes and shows -- itself
  // already weather/tide/moon-adjusted, see fishingScore in astro.js)
  // gets its own callout ahead of the generic fallback below.
  if (data.fishingScore === "Good" || data.fishingScore === "Excellent") {
    return {
      pose: "fishing",
      headline: (data.fishingScore === "Excellent" ? "EXCELLENT" : "GOOD") + " FISHING",
      sub: null,
      props: ["fishingRod"]
    };
  }

  // A truly calm, unremarkable day -- rather than ALWAYS showing the
  // identical lounging scene, rotate through a small set of equally
  // plausible calm-day activities so a run of calm days doesn't look
  // identical day after day (see also cacheKeyForMood in lib/imagen.js
  // -- since the rotation key is the same for every device/town on a
  // given day, everyone landing on this branch that day still reuses
  // the SAME cached illustration, no extra Imagen calls). The key is a
  // plain UTC day number, not `data.timeZone`'s local calendar day --
  // an occasional rotation flip a few hours off true local midnight is
  // a fine tradeoff for not needing timezone math just to pick a mood
  // flavor.
  const CALM_DAY_VARIANTS = [
    { pose: "lounging", headline: "PERFECT DAY", props: [] },
    { pose: "biking", headline: "BIKE RIDE", props: ["bike"] },
    { pose: "coffee", headline: "COFFEE & DONUTS", props: ["coffeeCup", "donut"] },
    { pose: "reading", headline: "GOOD BOOK", props: ["book"] },
    { pose: "sandcastle", headline: "SANDCASTLE TIME", props: ["sandcastleProp"] },
    { pose: "beachcombing", headline: "BEACHCOMBING", props: ["shells"] },
    { pose: "dogwalk", headline: "DOG WALK", props: ["dog"] },
    { pose: "bonfire", headline: "BONFIRE NIGHT", props: ["bonfire"] }
  ];
  // Widens the rotation across Dec/Jan/Feb. A rainy December day never
  // reaches this point (it returns earlier, see the businessRain branch
  // above), but a DRY December day falls all the way through to here
  // same as any other month, so cocoa is a real possible pick in
  // December too, not just Jan/Feb. Appended, not prepended, so the
  // existing eight variants keep their
  // exact dayNumber%8 mapping outside winter (adding a variant at the
  // FRONT would shift every other day's pick too).
  const tzForSeason = data.timeZone || "America/New_York";
  if (isWinter(at, tzForSeason)) {
    CALM_DAY_VARIANTS.push({ pose: "cocoa", headline: "HOT COCOA", props: ["cocoaCup"] });
  }
  const dayNumber = Math.floor(nowMs / 86400000);
  const variant = CALM_DAY_VARIANTS[dayNumber % CALM_DAY_VARIANTS.length];
  return {
    pose: variant.pose,
    headline: variant.headline,
    sub: weather.waterTempF != null ? "WATER " + weather.waterTempF + "°F" : null,
    props: sunny ? variant.props.concat(["sun"]) : variant.props
  };
}

const BUDDY_HIP_X = CANVAS_WIDTH / 2;
const BUDDY_HIP_Y = 195;
const BUDDY_FIGURE_U = 40;

// Used by the procedural fallback only (drawBeachBuddyCard) -- no black
// title banner and no border, meant to read as a friendly greeting, not
// a data card, so it's just one big headline and an optional short
// subline before the character itself. The AI art card
// (drawBeachBuddyArtCard) does NOT use this -- it needs a real banner,
// see its own comment for why.
function drawBeachBuddyHeadline(ctx, mood) {
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  const headlineSize = fitBannerFontSize(ctx, mood.headline, CANVAS_WIDTH - 48, FONT_FAMILY.block, 52, 30);
  ctx.font = headlineSize + "px \"" + FONT_FAMILY.block + "\"";
  ctx.fillText(mood.headline, CANVAS_WIDTH / 2, 54);

  if (mood.sub) {
    ctx.font = "bold 20px \"" + FONT_FAMILY.serif + "\"";
    ctx.fillText(mood.sub, CANVAS_WIDTH / 2, 82);
  }
}

// The procedural vector-line fallback -- used whenever Imagen art isn't
// available (generation failed, or wasn't attempted, e.g. in tests).
function drawBeachBuddyCard(ctx, mood) {
  drawBeachBuddyHeadline(ctx, mood);

  drawStickFigure(ctx, BUDDY_HIP_X, BUDDY_HIP_Y, BUDDY_FIGURE_U, mood.pose);

  (mood.props || []).forEach((kind) => {
    const off = BUDDY_PROP_OFFSET[kind] || { dx: 1.5, dy: -1 };
    // "sun" is only ever added to props on a genuinely clear day (see
    // moodForBeachData's businessHoursCloudCoverPct check) -- drawn
    // noticeably bigger than the other small corner icons so a sunny
    // day actually reads as bright, not just present.
    const size = kind === "sun" ? BUDDY_FIGURE_U * 2.6 : BUDDY_FIGURE_U * 1.7;
    drawProp(ctx, kind, BUDDY_HIP_X + off.dx * BUDDY_FIGURE_U, BUDDY_HIP_Y + off.dy * BUDDY_FIGURE_U, size);
  });
}

// Fills a `width x height` canvas EDGE TO EDGE with sourceImage -- a
// cover-fit crop (scales by the LARGER of the two ratios, so the image
// always fully covers the target with no white margin, cropping
// whichever dimension overflows), unlike a logo's contain-fit (which
// pads with white specifically to avoid ever cropping the logo). A
// live test of the first (contain-fit, small centered panel) version of
// this card came back reading as a stamp-sized afterthought, not a real
// screen -- this fills the whole card the way the reference "WANTED
// poster" joke image did. Dithered with the same Atkinson algorithm
// already used for team logos (ditheredLogoCanvas above): a flat,
// mostly-2-color illustration (see imagen.js's STYLE_PREFIX) dithers
// into clean, crisp linework, unlike a plain luminance threshold which
// would lose soft anti-aliased edges the model's own renderer leaves
// behind.
function ditheredArtCoverCanvas(sourceImage, width, height) {
  const padded = createCanvas(width, height);
  const pctx = padded.getContext("2d");
  pctx.fillStyle = "#fff";
  pctx.fillRect(0, 0, width, height);
  const scale = Math.max(width / sourceImage.width, height / sourceImage.height);
  const w = sourceImage.width * scale, h = sourceImage.height * scale;
  pctx.drawImage(sourceImage, (width - w) / 2, (height - h) / 2, w, h);

  const imgData = pctx.getImageData(0, 0, width, height).data;
  const gray = toGrayscale(imgData, width, height);
  const bits = ditherAtkinson(gray, width, height);

  const out = createCanvas(width, height);
  const octx = out.getContext("2d");
  const id = octx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const on = !!bits[i];
    const v = on ? 0 : 255;
    id.data[i * 4] = v; id.data[i * 4 + 1] = v; id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255;
  }
  octx.putImageData(id, 0, 0);
  return out;
}

// `artImage` is a loaded (node-canvas Image) Imagen illustration,
// filling the ENTIRE card below the banner, edge to edge -- a solid
// black title banner (same convention every other full-screen card here
// uses: Game Day, News) is what keeps the headline legible regardless
// of how busy the art underneath it is; the earlier no-banner design
// only worked for the procedural card's guaranteed-plain-white
// background, not for real illustrated art.
function drawBeachBuddyArtCard(ctx, mood, artImage) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, CANVAS_WIDTH, BANNER_HEIGHT);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  const headlineText = mood.sub ? mood.headline + "  ·  " + mood.sub : mood.headline;
  const headlineSize = fitBannerFontSize(ctx, headlineText, CANVAS_WIDTH - 40, FONT_FAMILY.block, 24, 14);
  ctx.font = headlineSize + "px \"" + FONT_FAMILY.block + "\"";
  ctx.fillText(headlineText, CANVAS_WIDTH / 2, BANNER_HEIGHT / 2 + Math.round(headlineSize * 0.35));

  const artHeight = CANVAS_HEIGHT - BANNER_HEIGHT;
  const dithered = ditheredArtCoverCanvas(artImage, CANVAS_WIDTH, artHeight);
  ctx.drawImage(dithered, 0, BANNER_HEIGHT);
}

// ---------------------------------------------------------------------
// Beach Day: a from-scratch, full-bleed port of BEACH_DAY_SPEC.md's
// reference Python/Pillow renderer -- NOT a "card" in the style of
// everything else in this file (no banner, no FONT_FAMILY.block/serif).
// This exists to look as close as a desktop renderer can get to what
// the device's own Adafruit GFX FreeSansBold fonts would draw, so it
// deliberately reproduces that reference renderer's own coordinates,
// font-size-stepping, and ink-bbox-based centering rather than reaching
// for this file's usual drawXCard conventions. Like every other
// full-bleed dynamic layer (Tide, Timeline, Beach Flag, ...), the
// canvas it draws onto is already blank white by the time it runs --
// design/index.html clears every other layer the moment one of these is
// added (see DYNAMIC_KINDS's own comment there), so there is nothing to
// paint over.
//
// Pillow's `dr.fontmode = "1"` (fully disables text anti-aliasing) has
// no direct canvas equivalent -- left as ordinary antialiased text here,
// same as every other card in this file, since compositeAndPack's own
// packTo1Bit threshold step already reduces every pixel to pure black
// or white regardless; AA edges just resolve to whichever side of the
// threshold they land on, not a visibly different outcome.
//
// Font-size math matches the spec's own "pixel size = pt * 141/72"
// note (the device's fonts are generated at 141dpi): 9/12/18/24pt here
// are genuinely fractional CSS pixel sizes (17.625, 23.5, 35.25, 47),
// not rounded -- canvas (Cairo) handles fractional font sizes fine, and
// rounding would just be one more unnecessary departure from the spec.
const PT_TO_PX = 141 / 72;
const BEACHDAY_F9 = 9 * PT_TO_PX;
const BEACHDAY_F12 = 12 * PT_TO_PX;
const BEACHDAY_F18 = 18 * PT_TO_PX;
const BEACHDAY_F24 = 24 * PT_TO_PX;

function beachDaySetFont(ctx, px) {
  ctx.font = px + "px \"" + FONT_FAMILY.freeSansBold + "\"";
}

// Mirrors the reference script's text_bbox(): ink extents relative to
// the left-baseline origin a plain ctx.fillText(s, 0, 0) would use --
// x0/y0 negative (ink above/left of the pen), x1/y1 positive (ink
// below/right), same sign convention Pillow's own getbbox(anchor="ls")
// returns. Always sets ctx.font first (px), so every call site is
// explicit about which size it's measuring at, the same way the
// reference script always takes an explicit font parameter rather than
// relying on some ambient "current font".
function beachDayInkBBox(ctx, s, px) {
  beachDaySetFont(ctx, px);
  const m = ctx.measureText(s);
  return { x0: -m.actualBoundingBoxLeft, y0: -m.actualBoundingBoxAscent, x1: m.actualBoundingBoxRight, y1: m.actualBoundingBoxDescent };
}
function beachDayInkWidth(ctx, s, px) {
  const b = beachDayInkBBox(ctx, s, px);
  return b.x1 - b.x0;
}

// put(): plain left-baseline draw -- Pillow's anchor="ls" places the
// SAME pen-origin ctx.textAlign="left" does, so this needs no bbox
// adjustment at all, unlike putC below.
function beachDayPut(ctx, s, x, y, px) {
  beachDaySetFont(ctx, px);
  ctx.textAlign = "left";
  ctx.fillText(s, x, y);
}
// put_c(): centers the text's INK (not its advance box) on cx, exactly
// porting the reference script's `cx - (b[2]-b[0])//2 - b[0]`.
function beachDayPutC(ctx, s, cx, y, px) {
  const b = beachDayInkBBox(ctx, s, px);
  const x = cx - Math.floor((b.x1 - b.x0) / 2) - b.x0;
  ctx.textAlign = "left";
  ctx.fillText(s, x, y);
}

// Two concentric circle OUTLINES (radius r and r-1) -- the small degree
// mark next to WATER/AIR's numbers and their small hi/lo line.
function beachDayDegreeRing(ctx, x, y, r) {
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#000";
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r - 1, 0, Math.PI * 2); ctx.stroke();
}

function beachDayFillTriangle(ctx, a, b, c) {
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]);
  ctx.closePath();
  ctx.fill();
}

// Direct port of draw_wind_arrow() in render_beach_day_reference.py --
// same two-overlapping-triangles trick for the shaft (s1/s2/s3 then
// s2/s3/s4, sharing an edge, rather than a single quad), same
// deliberate mix of Math.trunc (Python's int(), truncates toward 0) for
// the direction vector and Math.floor(v+0.5) (Python's own `rnd`
// lambda, round-half-up) for the final polygon vertices -- kept exactly
// as-is rather than "cleaned up" so this stays auditable against that
// reference implementation.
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

const BEACHDAY_ICON_NAMES = [
  "icon_wave", "icon_wave_small", "icon_water", "icon_wind", "icon_air", "icon_air_small",
  "icon_uv", "icon_humidity", "icon_fly",
  "skyIconLarge_sunny", "skyIconLarge_clear", "skyIconLarge_partly_cloudy", "skyIconLarge_cloudy",
  "skyIconLarge_rainy", "skyIconLarge_snowy", "skyIconLarge_thunderstorm"
];
// Loaded once per warm instance (module-level cache, same spirit as
// this file's other per-instance caches) -- these are static assets
// committed to the repo, never regenerated, so there's no staleness
// concern in caching them for the lifetime of the process.
let beachDayIconsCache = null;
async function loadBeachDayIcons() {
  if (beachDayIconsCache) return beachDayIconsCache;
  const iconsDir = path.join(__dirname, "..", "icons");
  const entries = await Promise.all(BEACHDAY_ICON_NAMES.map(async (name) => [name, await loadImage(path.join(iconsDir, name + ".png"))]));
  beachDayIconsCache = Object.fromEntries(entries);
  return beachDayIconsCache;
}

// `data` is fetchBeachDayData's own output, with town/weekday/subtitle
// merged in by the caller (see the "beachDay" branch in
// renderDynamicDesign below) -- see BEACH_DAY_SPEC.md sections 5-6 for
// the geometry this reproduces. `icons` is loadBeachDayIcons()'s
// resolved map.
function drawBeachDayCard(ctx, data, icons) {
  ctx.fillStyle = "#000";
  ctx.textBaseline = "alphabetic";

  // ---- title line
  beachDayPut(ctx, data.town, 20, 20, BEACHDAY_F12);
  const dayLabel = "BEACH DAY - " + data.weekday.toUpperCase();
  beachDayPut(ctx, dayLabel, 746 - beachDayInkWidth(ctx, dayLabel, BEACHDAY_F12), 20, BEACHDAY_F12);
  if (data.subtitle) {
    const townW = beachDayInkWidth(ctx, data.town, BEACHDAY_F12);
    beachDayPut(ctx, data.subtitle, 20 + townW + 12, 20, BEACHDAY_F9);
  }

  // ---- sky icon (100x100 centered at 396,52) and condition text
  const cond = data.sky_condition;
  const iconName = SKY_ICON_BY_WORD[cond] || "skyIconLarge_cloudy";
  if (icons[iconName]) ctx.drawImage(icons[iconName], 396 - 50, 52 - 50);
  let condPx = BEACHDAY_F18;
  if (beachDayInkWidth(ctx, cond, BEACHDAY_F18) > 260) condPx = BEACHDAY_F12;
  const condBBox = beachDayInkBBox(ctx, cond, condPx);
  const condBase = 52 - Math.floor((condBBox.y0 + condBBox.y1) / 2);
  beachDayPut(ctx, cond, 461, condBase, condPx);
  if (data.rain_note) beachDayPut(ctx, data.rain_note, 461, condBase + 18, BEACHDAY_F9);

  // ---- Rip Risk (centered x=90) and Tide (centered x=250)
  beachDayPutC(ctx, "Rip Risk", 90, 50, BEACHDAY_F12);
  beachDayPutC(ctx, data.rip_risk || "--", 90, 90, BEACHDAY_F24);
  if (data.tide_label) {
    beachDayPutC(ctx, data.tide_label, 250, 50, BEACHDAY_F12);
    beachDayPutC(ctx, data.tide_time, 250, 90, BEACHDAY_F24);
    if (data.tide_then) beachDayPutC(ctx, data.tide_then, 250, 108, BEACHDAY_F9);
  }

  // ---- bottom row of seven
  const labels = ["WAVE", "WATER", "WIND", "AIR", "UV", "HUMIDITY", "FLY RISK"];
  const values = [data.wave, data.water, data.wind, data.air, data.uv, data.humidity, data.fly_risk];
  const bigIcon = ["icon_wave", "icon_water", "icon_wind", "icon_air", "icon_uv", "icon_humidity", "icon_fly"];
  const slotW = Math.floor(752 / 7);
  for (let i = 0; i < 7; i++) {
    const cx = 20 + slotW * i + Math.floor(slotW / 2);
    const val = values[i];
    const tempSlot = (i === 1 || i === 3) && val !== "--";

    let px = BEACHDAY_F24;
    let ringAllow = tempSlot ? 14 : 0;
    if (i !== 6 && beachDayInkWidth(ctx, val, px) + ringAllow > slotW - 10) {
      px = BEACHDAY_F18; ringAllow = tempSlot ? 12 : 0;
      if (beachDayInkWidth(ctx, val, px) + ringAllow > slotW - 10) {
        px = BEACHDAY_F12; ringAllow = tempSlot ? 10 : 0;
      }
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
      ctx.drawImage(icons[bigIcon[i]], cx - 50, 154);
    }
    beachDayPutC(ctx, labels[i], cx, 270, BEACHDAY_F9);
    if (i > 0) {
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(20 + slotW * i, 126);
      ctx.lineTo(20 + slotW * i, 270);
      ctx.stroke();
    }
  }
}

async function compositeAndPack(basePngBuffer, drawFn, meta) {
  const baseImage = await loadImage(basePngBuffer);
  const composite = createCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
  const ctx = composite.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.drawImage(baseImage, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  drawFn(ctx);

  const binBuffer = packTo1Bit(composite, !!meta.inverted);
  const previewCanvas = meta.inverted ? invertedCopy(composite) : composite;
  const pngBuffer = previewCanvas.toBuffer("image/png");
  return { binBuffer, pngBuffer };
}

// Builds the finished .bin + .png for one device from its base.png buffer
// and dynamic.json metadata, for the given "now".
//
// Returns null ONLY for a countdown whose target date has passed --
// callers should treat that as "this dynamic layer has concluded, clean
// it up and stop touching this device" (see index.js).
//
// Throws on a genuine failure (bad meta.type, or -- for "team" -- an ESPN
// schedule fetch/parse error; a failed LOGO fetch does NOT throw, see
// fetchDitheredLogo). Callers should treat a throw as "leave the device
// alone and try again on the next scheduled run," NOT as "clean up" --
// unlike a concluded countdown, a team's schedule is perpetual/renews
// every season, so a transient fetch failure is never a reason to give up
// on a device. "beachBuddy" follows the same rule for its own tide/
// weather data (via fetchTideCardData) -- a failure there still throws --
// but NOT for the Imagen art itself, which degrades to the procedural
// stick-figure card instead, same principle as a failed logo fetch.
//
// `beachBuddyArtImpl`, when given, replaces the real Imagen call (see
// generateBeachBuddyArt in lib/imagen.js) -- injected by tests so they
// never need real Vertex AI credentials, same convention as `fetchImpl`.
async function renderDynamicDesign(basePngBuffer, meta, now, fetchImpl, beachBuddyArtImpl) {
  ensureFontsRegistered();

  if (meta.type === "countdown") {
    const daysLeft = daysUntil(meta.targetDate, now);
    if (daysLeft < 0) return null;
    const content = formatCountdownText(daysLeft, meta.label);
    const result = await compositeAndPack(basePngBuffer, (ctx) => drawDynamicText(ctx, content, meta), meta);
    return Object.assign(result, { daysLeft, content });
  }

  if (meta.type === "team") {
    const { nextGame: rawNextGame, myAbbrev, myLogo: myLogoUrl, isPreseason } = await fetchNextGame(meta.sport, meta.league, meta.teamId, now, fetchImpl);

    if (!rawNextGame) {
      // Off-season: no game to build a Game Day card around -- still show
      // the team's own logo (same dithered-logo fetch drawGameDayCard
      // uses below, not fabricated art) over a properly fit message,
      // instead of the old bare, overflow-prone text line.
      const myLogoCanvas = await fetchDitheredLogo(myLogoUrl, 140, fetchImpl);
      const content = formatTeamText(null, myAbbrev);
      const card = {
        bannerTitle: myAbbrev || gameDayBannerTitle(meta.sport, meta.league),
        myLogo: myLogoCanvas,
        message: "NO UPCOMING GAMES"
      };
      const result = await compositeAndPack(basePngBuffer, (ctx) => drawTeamOffSeasonCard(ctx, card), meta);
      return Object.assign(result, { nextGame: null, myAbbrev, content, hasMyLogo: !!myLogoCanvas });
    }

    const at = now || new Date();
    const todayIndex = easternDayIndex(at);
    const daysLeft = Math.round((rawNextGame.dayIndex - todayIndex) / 86400000);
    const vsOrAt = rawNextGame.homeAway === "home" ? "VS" : "@";

    const [myLogoCanvas, oppLogoCanvas, myRecord, oppRecord, winProbabilityPct] = await Promise.all([
      fetchDitheredLogo(myLogoUrl, LOGO_SIZE, fetchImpl),
      fetchDitheredLogo(rawNextGame.opponentLogo, LOGO_SIZE, fetchImpl),
      fetchTeamRecord(meta.sport, meta.league, meta.teamId, fetchImpl),
      fetchTeamRecord(meta.sport, meta.league, rawNextGame.opponentTeamId, fetchImpl),
      fetchWinProbability(meta.sport, meta.league, rawNextGame.eventId, rawNextGame.homeAway, fetchImpl)
    ]);

    const headline = (myAbbrev || "") + " " + vsOrAt + " " + rawNextGame.opponentAbbrev;
    const daysUnit = daysLeft === 1 ? "DAY" : "DAYS";
    // Kept as one string purely for the log-friendly `content` field
    // below -- drawGameDayCard takes daysLeft/daysUnit directly instead
    // of a pre-formatted label, since it renders them as 3 separate lines
    // now, not one.
    const daysLabel = daysLeft <= 0 ? "TODAY!" : "IN " + daysLeft + " " + daysUnit;
    const dateTimeParts = formatGameDateTimeParts(rawNextGame.gameDateISO);
    const card = {
      bannerTitle: gameDayBannerTitle(meta.sport, meta.league, isPreseason),
      headline,
      daysLeft,
      daysUnit,
      venue: rawNextGame.venue,
      dateLabel: dateTimeParts ? dateTimeParts.dateLabel : null,
      timeLabel: dateTimeParts ? dateTimeParts.timeLabel : null,
      myLogo: myLogoCanvas,
      oppLogo: oppLogoCanvas,
      myRecord,
      oppRecord,
      winProbabilityPct
    };

    const result = await compositeAndPack(basePngBuffer, (ctx) => drawGameDayCard(ctx, card), meta);
    const nextGame = Object.assign({}, rawNextGame, { daysLeft });
    return Object.assign(result, {
      nextGame, myAbbrev,
      content: headline + " " + daysLabel,
      hasMyLogo: !!myLogoCanvas, hasOppLogo: !!oppLogoCanvas,
      myRecord, oppRecord, winProbabilityPct
    });
  }

  if (meta.type === "news") {
    const headlines = await fetchHeadlines(meta, MAX_NEWS_HEADLINES, fetchImpl);

    if (headlines.length === 0) {
      // A feed that's reachable but empty (or every item is missing a
      // title) -- same "steady state, not an error" treatment as Team's
      // off-season case. A genuinely unreachable/broken feed throws above
      // instead, via fetchHeadlines, and is retried next run.
      const content = formatNewsFallbackText(meta);
      const result = await compositeAndPack(basePngBuffer, (ctx) => drawDynamicText(ctx, content, meta), meta);
      return Object.assign(result, { headlines: [], content });
    }

    const card = {
      headerLabel: meta.location || "",
      headlines,
      updatedLabel: "UPDATED " + formatShortDate(now)
    };
    const result = await compositeAndPack(basePngBuffer, (ctx) => drawNewsCard(ctx, card), meta);
    return Object.assign(result, { headlines, content: headlines.join(" | ") });
  }

  if (meta.type === "tide") {
    const data = await fetchTideCardData({ lat: meta.lat, lon: meta.lon, stationId: meta.stationId }, now, fetchImpl);
    const result = await compositeAndPack(basePngBuffer, (ctx) => drawTideCard(ctx, data), meta);
    const extremaSummary = data.tideExtrema.map((e) => (e.isHigh ? "H" : "L") + " " + e.label).join(", ");
    return Object.assign(result, { tideData: data, content: data.moon.phaseName + " -- " + extremaSummary });
  }

  if (meta.type === "tideTimeline") {
    const data = await fetchTideTimelineData({ lat: meta.lat, lon: meta.lon, stationId: meta.stationId }, now, fetchImpl);
    const card = Object.assign({}, data, {
      townName: (meta.townName || "").toUpperCase(),
      dateLabel: formatLongDate(new Date(data.dayStart), data.timeZone)
    });
    const result = await compositeAndPack(basePngBuffer, (ctx) => drawTideTimelineCard(ctx, card), meta);
    const tideSummary = data.tideExtrema.map((e) => (e.isHigh ? "H" : "L") + " " + e.label).join(", ");
    return Object.assign(result, { timelineData: data, content: card.townName + " -- " + tideSummary });
  }

  if (meta.type === "beachBuddy") {
    const data = await fetchTideCardData({ lat: meta.lat, lon: meta.lon, stationId: meta.stationId }, now, fetchImpl);
    const mood = moodForBeachData(data, now);

    let artImage = null;
    try {
      const generate = beachBuddyArtImpl || ((m) => generateBeachBuddyArt(m, {
        project: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT,
        location: "us-central1"
      }));
      artImage = await loadImage(await generate(mood));
    } catch (err) {
      // Imagen is a nice-to-have layered on top of the real tide/weather-
      // driven mood, not load-bearing -- a bad/blocked/unreachable
      // generation should never take the whole card down, just fall back
      // to the procedural stick-figure version of the exact same mood
      // (drawBeachBuddyCard), same principle as fetchDitheredLogo
      // degrading to "no logo" rather than failing the Game Day card.
      console.error("Beach Buddy art generation failed, falling back to the procedural card:", err);
    }

    const drawFn = artImage
      ? (ctx) => drawBeachBuddyArtCard(ctx, mood, artImage)
      : (ctx) => drawBeachBuddyCard(ctx, mood);
    const result = await compositeAndPack(basePngBuffer, drawFn, meta);
    return Object.assign(result, {
      beachData: data,
      mood: mood.headline,
      usedArt: !!artImage,
      content: mood.headline + (mood.sub ? " -- " + mood.sub : "")
    });
  }

  if (meta.type === "beachDay") {
    const icons = await loadBeachDayIcons();
    const fields = await fetchBeachDayData({
      lat: meta.lat, lon: meta.lon, stationId: meta.stationId,
      srfZone: meta.srfZone, srfOffice: meta.srfOffice, srfProductPrefix: meta.srfProductPrefix,
      coastFacingDirection: meta.coastFacingDirection
    }, now, fetchImpl);
    // town/weekday/subtitle are the only fields fetchBeachDayData doesn't
    // compute itself (see that function's own comment) -- weekday needs
    // the device's own local calendar day, same tzlookup(lat,lon) idea
    // fetchBeachDayData uses internally, not recomputed there since
    // nothing else in that function's return value needs it.
    const at = now || new Date();
    const timeZone = tzlookup(meta.lat, meta.lon);
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(at);
    const data = Object.assign({ town: (meta.townName || "").toUpperCase(), weekday, subtitle: "1 PM conditions" }, fields);
    const result = await compositeAndPack(basePngBuffer, (ctx) => drawBeachDayCard(ctx, data, icons), meta);
    return Object.assign(result, { beachDayData: fields, content: data.town + " -- " + fields.sky_condition });
  }

  if (meta.type === "beachFlag") {
    const data = await fetchBeachFlagCardData({ lat: meta.lat, lon: meta.lon, stationId: meta.stationId, townName: meta.townName }, now, fetchImpl);
    const result = await compositeAndPack(basePngBuffer, (ctx) => drawBeachFlagCard(ctx, data), meta);
    const content = data.flags.map((f) => f.color + ": " + f.label).join(", ");
    return Object.assign(result, { flagData: data, content });
  }

  if (meta.type === "liveMusic" || meta.type === "liveMusicMore") {
    // No lat/lon/stationId involved at all -- unlike Beach Flags' bonus
    // stats, every field on this card comes from the one Beach API call,
    // which already covers the whole 30A corridor with no per-device
    // parameter. "liveMusicMore" is the same card, one page further in --
    // a customer can put "Live Music" on one screen and "Live Music (More
    // Shows)" on another so the two together cover more of today's
    // schedule than one screen has room for (see fetchMusicEventsCardData's
    // own comment on how page 1 is fetched).
    const page = meta.type === "liveMusicMore" ? 1 : 0;
    const data = await fetchMusicEventsCardData(fetchImpl, page);
    const result = await compositeAndPack(basePngBuffer, (ctx) => drawMusicCard(ctx, data), meta);
    const content = data.events.length
      ? data.events.map((e) => e.act + " @ " + e.venue).join(", ")
      : "No live music today";
    return Object.assign(result, { musicData: data, content });
  }

  if (meta.type === "ocnjEvents") {
    // No lat/lon/stationId/townName either -- same reasoning as Live
    // Music, and reads the daily pipeline's own published output rather
    // than re-running it (see lib/ocnjCard.js's own header comment).
    const data = await fetchOcnjEventsCardData(fetchImpl, now);
    const result = await compositeAndPack(basePngBuffer, (ctx) => drawOcnjEventsCard(ctx, data), meta);
    const content = data.events.length
      ? data.events.map((e) => e.title).join(", ")
      : "No OCNJ events today";
    return Object.assign(result, { ocnjEventsData: data, content });
  }

  if (meta.type === "hurricaneTracker") {
    const data = await fetchHurricaneTrackerCardData({ lat: meta.lat, lon: meta.lon, townName: meta.townName }, now, fetchImpl);
    // townLat/townLon ride separately from the rest of `data` (fetchHurricaneTrackerCardData's
    // own return value) because they're only needed for drawHurricaneTrackerCard's
    // own coastline-template pick (see pickCoastlineTemplate) -- not real
    // storm data, so they don't belong on the data object itself.
    const cardWithLocation = Object.assign({ townLat: meta.lat, townLon: meta.lon }, data);
    const result = await compositeAndPack(basePngBuffer, (ctx) => drawHurricaneTrackerCard(ctx, cardWithLocation), meta);
    const content = data.noActiveStorm
      ? "No active storms nearby"
      : data.stormName + " " + data.miles + " mi " + data.direction + " · " + data.classificationNow;
    return Object.assign(result, { hurricaneData: data, content });
  }

  if (meta.type === "streetWater") {
    const data = await fetchStreetWaterData({ lat: meta.lat, lon: meta.lon }, now, fetchImpl);
    // drawStreetWaterCard itself never throws against any data shape
    // fetchStreetWaterData can actually produce (that function degrades
    // internally rather than returning anything the renderer doesn't
    // expect) -- but this card is the one place on the whole board
    // where "the screen went blank and stayed that way" could read as
    // "no flood risk" when it's really just a bug, so a genuinely
    // unexpected throw here (a live API shape this was never checked
    // against, see streetWater.js's own live-verification caveat)
    // falls back to a plain, visible error card instead of propagating
    // up to processDevice's catch, which would leave whatever was
    // there before -- possibly nothing -- untouched for another hour.
    let result;
    try {
      result = await compositeAndPack(basePngBuffer, (ctx) => drawStreetWaterCard(ctx, data, now), meta);
    } catch (err) {
      logger.error("drawStreetWaterCard threw -- falling back to an error card so this device isn't left blank:", err);
      result = await compositeAndPack(basePngBuffer, (ctx) => {
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        ctx.fillStyle = "#000"; ctx.fillRect(0, 32, CANVAS_WIDTH, 2);
        ctx.font = '20px "' + FONT_FAMILY.freeSansBold + '"'; ctx.textAlign = "left";
        ctx.fillText("STREET WATER · NEXT 24 H", 12, 24);
        ctx.font = '14px "' + FONT_FAMILY.freeSansBold + '"'; ctx.textAlign = "center";
        ctx.fillText("Couldn't load this screen right now", CANVAS_WIDTH / 2, 145);
        ctx.fillText("It'll try again automatically within the hour", CANVAS_WIDTH / 2, 170);
      }, meta);
    }
    const nowLabel = data && data.now ? data.now.label : null;
    const content = !data
      ? "No Street Water coverage for this location"
      : data.seriesUnavailable
        ? data.town_name + " -- forecast unavailable (no verified gauge yet)"
        : data.town_name + (nowLabel ? " -- " + nowLabel : "") + (data.alert.active ? " -- " + data.alert.header : "");
    return Object.assign(result, { streetWaterData: data, content });
  }

  throw new Error("Unknown dynamic layer type: " + meta.type);
}

module.exports = {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  LOGO_SIZE,
  FONT_FAMILY,
  OUTBOUND_FETCH_HEADERS,
  daysUntil,
  formatCountdownText,
  formatTeamText,
  formatGameDateTimeParts,
  drawGameLine,
  findNextGame,
  easternDayIndex,
  fetchNextGame,
  fetchNextSeasonGame,
  fetchTeamRecord,
  fetchWinProbability,
  extractWinProbabilityPct,
  espnScheduleUrl,
  espnTeamsUrl,
  espnTeamUrl,
  espnSummaryUrl,
  gameDayBannerTitle,
  extractLogoUrl,
  extractVenueName,
  extractRecordSummary,
  fitRecordOverLogo,
  buildPaddedRecordHeadline,
  packTo1Bit,
  invertedCopy,
  drawDynamicText,
  drawGameDayCard,
  drawTeamOffSeasonCard,
  toGrayscale,
  ditherAtkinson,
  ditheredLogoCanvas,
  fetchDitheredLogo,
  fitBannerFontSize,
  MAX_NEWS_HEADLINES,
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
  ensureFontsRegistered,
  STICK_POSES,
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
  drawBeachDayCard,
  loadBeachDayIcons,
  beachDayInkBBox,
  beachDayInkWidth,
  beachDayDrawWindArrow
};
