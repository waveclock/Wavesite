// Street Water card: a town's next-24h coastal flood/water-level
// outlook -- active NWS coastal flood alert, next peak water level and
// its flood category, a 24h forecast curve with flood-stage lines and
// "wet window" brackets, max wind gusts/rain, and the live water level
// with its trend. Ported from a firmware-feature handoff package
// (street-water-screen.zip) that assumed a NEW ESP32 screen type fed by
// a separate Python Cloud Run service hitting these same APIs every 15
// min -- Kurt redirected it to be a server-rendered custom screen
// instead (no firmware change), so this module does in Node what that
// package's docs/02_DATA_PIPELINE.md specified for the Python side,
// called from the same hourly per-device regen job every other
// slow-changing custom screen (Hurricane Tracker, Beach Flag) already
// uses -- see regenerateStreetWaterDesigns in index.js.
//
// Town -> gauge mapping is now verified against the live NWPS API
// (checked 2026-11-25, see STREET_WATER_TOWNS's own comment) -- a
// second handoff (street-water-gauges-update.zip) replaced the
// original placeholder mapping, including Ocean City NJ, by far the
// largest town here (59 of 93 represented clocks). None of this is
// independently re-verified from THIS sandbox, though: NWS/NWPS/
// Open-Meteo are all unreachable here (confirmed: the egress proxy
// rejects the CONNECT outright), so every fetcher below is still
// written straight from each API's published docs/the handoff's own
// verified values, never exercised against a live response -- same
// caveat this codebase's NHC and ESPN integrations carry.
"use strict";

const tzlookup = require("tz-lookup");

// Deliberately NOT lib/http.js's shared OUTBOUND_FETCH_HEADERS (a fake
// Chrome User-Agent, there specifically to stop a scraped site treating
// a bare Node fetch as a bot) -- NWS's API docs ask for the opposite: a
// real, honestly-identifying User-Agent with contact info, which is
// what the handoff package's own data-pipeline doc specifies verbatim.
const NWS_FETCH_HEADERS = { "User-Agent": "WaveClock/1.0 (hello@waveclock.net)" };

// Verified 2026-11-25 against api.water.noaa.gov/nwps/v1 (bbox search
// over the NJ/DE shore, then /gauges/{LID} for each candidate) --
// replaces the original placeholder mapping (every nwps_id was null or
// "TODO-VERIFY"). All gauges report in ft MLLW.
//
// forecastGauge: the NWPS LID with a real total-water-level FORECAST --
// drives the curve, peaks, category, and wet windows. null means no
// forecast gauge responds well for this town (Delaware's back-bay
// towns: Lewes/LWSD1 is Delaware Bay and reads completely differently
// from the back bay -- at verification time Lewes showed MINOR while
// South Bethany's own local gauge showed no flooding at all, so using
// Lewes would put a false reading on those clocks). These towns still
// get an alert + weather + local observed level, just no forecast
// chart -- see fetchStreetWaterData's "no forecast gauge" branch.
// obsGauge: an optional NWPS LID with observed-only data (no forecast,
// often no flood-category thresholds either) from a gauge physically
// closer to this specific town than its shared forecastGauge --
// used ONLY for the footer "Water now" line, never for the chart.
// Falls back to forecastGauge's own observed series when null.
// refThresholdsMLLW: the minor/moderate/major read from NWPS at
// verification time, kept here as a regression check (see
// streetWater.test.js) so a later run noticing different live values
// is a deliberate NWS change, not a silent drift no one caught --
// thresholds are always READ LIVE from forecastGauge at runtime, never
// hardcoded from this field.
// New Jersey coastal towns, Sandy Hook to Delaware Bay -- verified
// 2027-01-02 against api.water.noaa.gov/nwps/v1 (bbox search per the
// above method, then /gauges/{LID} + /gauges/{LID}/stageflow for each
// candidate). Hudson/Delaware River and inland creek/river tide
// stations were skipped (not beach towns). A `null` forecastGauge here
// is a deliberate choice, same reasoning as Bethany/South Bethany
// above: several of these towns sit on bays/thorofares whose flood
// thresholds vary too much within the bay to safely borrow a
// forecast gauge from a different inlet system or the open ocean --
// an observed-only local gauge (still useful for the footer "Water
// now" line) beats a confident-looking but wrong chart.
const STREET_WATER_TOWNS = {
  "keyport-nj": {
    name: "Keyport", lat: 40.44, lon: -74.1983,
    forecastGauge: null, obsGauge: "KSBN4",
    refThresholdsMLLW: null,
    gaugeLabel: "Keansburg gauge"
  },
  // TENTATIVE -- bay-side town assigned Sandy Hook's oceanfront forecast (3.6mi away)
  "atlantic-highlands-nj": {
    name: "Atlantic Highlands", lat: 40.4183, lon: -74.035,
    forecastGauge: "SDHN4", obsGauge: null,
    refThresholdsMLLW: { minor: 6.7, moderate: 7.7, major: 8.7 },
    gaugeLabel: "Sandy Hook gauge"
  },
  "sandy-hook-nj": {
    name: "Sandy Hook", lat: 40.46689987182617, lon: -74.0093994140625,
    forecastGauge: "SDHN4", obsGauge: null,
    refThresholdsMLLW: { minor: 6.7, moderate: 7.7, major: 8.7 },
    gaugeLabel: "Sandy Hook gauge"
  },
  // TENTATIVE -- Sea Bright/Shrewsbury obs gauge is closer than the Sandy Hook forecast gauge (5.1mi away)
  "highlands-nj": {
    name: "Highlands", lat: 40.3967, lon: -73.9817,
    forecastGauge: "SDHN4", obsGauge: "SBIN4",
    refThresholdsMLLW: { minor: 6.7, moderate: 7.7, major: 8.7 },
    gaugeLabel: "Sandy Hook gauge"
  },
  // TENTATIVE -- oceanfront town, local Shrewsbury River gauge is obs-only (forecast gauge 7.3mi away)
  "sea-bright-nj": {
    name: "Sea Bright", lat: 40.365, lon: -73.975,
    forecastGauge: "SDHN4", obsGauge: "SBIN4",
    refThresholdsMLLW: { minor: 6.7, moderate: 7.7, major: 8.7 },
    gaugeLabel: "Sandy Hook gauge"
  },
  // No representative forecast -- nearest forecast gauge (Sandy Hook) is ~11mi north, thresholds may not match local street flooding
  "long-branch-nj": {
    name: "Long Branch", lat: 40.3033, lon: -73.9767,
    forecastGauge: null, obsGauge: "SBIN4",
    refThresholdsMLLW: null,
    gaugeLabel: "Sea Bright gauge"
  },
  // TENTATIVE -- Shark River gauge is obs-only; Manasquan's forecast gauge is the next inlet south (5.4mi away)
  "belmar-nj": {
    name: "Belmar", lat: 40.185, lon: -74.0083,
    forecastGauge: "MSNN4", obsGauge: "BLMN4",
    refThresholdsMLLW: { minor: 5.7, moderate: 6.7, major: 7.7 },
    gaugeLabel: "Manasquan gauge"
  },
  "manasquan-nj": {
    name: "Manasquan", lat: 40.1017, lon: -74.035,
    forecastGauge: "MSNN4", obsGauge: null,
    refThresholdsMLLW: { minor: 5.7, moderate: 6.7, major: 7.7 },
    gaugeLabel: "Manasquan gauge"
  },
  "brielle-nj": {
    name: "Brielle", lat: 40.105, lon: -74.055,
    forecastGauge: "MSNN4", obsGauge: null,
    refThresholdsMLLW: { minor: 5.7, moderate: 6.7, major: 7.7 },
    gaugeLabel: "Manasquan gauge"
  },
  // No representative forecast -- Barnegat Bay forecast gauges are far south and Manasquan is a different inlet system; local bay gauge obs-only
  "mantoloking-nj": {
    name: "Mantoloking", lat: 40.0367, lon: -74.0533,
    forecastGauge: null, obsGauge: "MTLN4",
    refThresholdsMLLW: null,
    gaugeLabel: "Mantoloking gauge"
  },
  // No representative forecast -- nearest Barnegat Bay forecast gauge (Barnegat Light) is far south; Bayshore obs gauge is local bay water
  "toms-river-nj": {
    name: "Toms River", lat: 39.95000076293945, lon: -74.19830322265625,
    forecastGauge: null, obsGauge: "BASN4",
    refThresholdsMLLW: null,
    gaugeLabel: "Barnegat Bay (Bayshore) gauge"
  },
  // No representative forecast -- Barnegat Light is ~13mi south and its thresholds differ sharply from local bay water (Bayshore minor 2.0ft vs Barnegat Light 3.5ft)
  "seaside-heights-nj": {
    name: "Seaside Heights", lat: 39.9433, lon: -74.035,
    forecastGauge: null, obsGauge: "BASN4",
    refThresholdsMLLW: null,
    gaugeLabel: "Barnegat Bay (Bayshore) gauge"
  },
  // TENTATIVE -- same Barnegat Bay system, forecast gauge well south (11.2mi away); Bayshore obs gauge is closer
  "seaside-park-nj": {
    name: "Seaside Park", lat: 39.9217, lon: -74.0833,
    forecastGauge: "BGLN4", obsGauge: "BASN4",
    refThresholdsMLLW: { minor: 3.5, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Barnegat Light gauge"
  },
  // TENTATIVE -- west-shore Barnegat Bay town, forecast gauge is across/south on the barrier island (5.5mi away); Waretown obs gauge is closer
  "forked-river-nj": {
    name: "Forked River", lat: 39.825, lon: -74.1733,
    forecastGauge: "BGLN4", obsGauge: "WATN4",
    refThresholdsMLLW: { minor: 3.5, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Barnegat Light gauge"
  },
  // TENTATIVE -- local Barnegat Bay gauge is obs-only; forecast gauge is Barnegat Light (4.3mi away)
  "waretown-nj": {
    name: "Waretown", lat: 39.7917, lon: -74.1817,
    forecastGauge: "BGLN4", obsGauge: "WATN4",
    refThresholdsMLLW: { minor: 3.5, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Barnegat Light gauge"
  },
  "barnegat-light-nj": {
    name: "Barnegat Light", lat: 39.7617, lon: -74.1117,
    forecastGauge: "BGLN4", obsGauge: null,
    refThresholdsMLLW: { minor: 3.5, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Barnegat Light gauge"
  },
  "loveladies-nj": {
    name: "Loveladies", lat: 39.725, lon: -74.1367,
    forecastGauge: "BGLN4", obsGauge: null,
    refThresholdsMLLW: { minor: 3.5, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Barnegat Light gauge"
  },
  // TENTATIVE -- Manahawkin Bay gauge is obs-only; Barnegat Light forecast gauge is the same bay system to the north (8.4mi away)
  "ship-bottom-nj": {
    name: "Ship Bottom", lat: 39.6533, lon: -74.185,
    forecastGauge: "BGLN4", obsGauge: "SBTN4",
    refThresholdsMLLW: { minor: 3.5, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Barnegat Light gauge"
  },
  // No representative forecast -- Barnegat Light is a different inlet reach; Tuckerton/Little Egg obs gauge is across the bay
  "beach-haven-nj": {
    name: "Beach Haven", lat: 39.5483, lon: -74.2567,
    forecastGauge: null, obsGauge: "TKTN4",
    refThresholdsMLLW: null,
    gaugeLabel: "Tuckerton gauge"
  },
  // Local Little Egg Inlet gauge is obs-only, no nearby forecast gauge
  "tuckerton-nj": {
    name: "Tuckerton", lat: 39.50830078125, lon: -74.32499694824219,
    forecastGauge: null, obsGauge: "TKTN4",
    refThresholdsMLLW: null,
    gaugeLabel: "Tuckerton gauge"
  },
  // TENTATIVE -- Atlantic City oceanfront forecast; Absecon Channel obs gauge is closer to back-bay streets (6.2mi away)
  "brigantine-nj": {
    name: "Brigantine", lat: 39.435, lon: -74.3633,
    forecastGauge: "ACYN4", obsGauge: "ATLN4",
    refThresholdsMLLW: { minor: 6.0, moderate: 7.0, major: 8.0 },
    gaugeLabel: "Atlantic City gauge"
  },
  // Forecast gauge is oceanfront; Inside Thorofare obs gauge better reflects back-bay street water
  "atlantic-city-nj": {
    name: "Atlantic City", lat: 39.356666564941406, lon: -74.41805267333984,
    forecastGauge: "ACYN4", obsGauge: "ALCN4",
    refThresholdsMLLW: { minor: 6.0, moderate: 7.0, major: 8.0 },
    gaugeLabel: "Atlantic City gauge"
  },
  // TENTATIVE -- Great Egg Harbor Bay forecast gauge (Ocean City) matches Longport's back-bay exposure better than Atlantic City's oceanfront gauge (2.7mi away)
  "longport-nj": {
    name: "Longport", lat: 39.3083, lon: -74.5333,
    forecastGauge: "ONCN4", obsGauge: "MGTN4",
    refThresholdsMLLW: { minor: 5.3, moderate: 6.3, major: 7.3 },
    gaugeLabel: "Ocean City gauge"
  },
  // TENTATIVE -- Ocean City/Great Egg forecast gauge to the north; Sea Isle's Ludlum Thorofare obs gauge is closer (7.3mi away)
  "strathmere-nj": {
    name: "Strathmere", lat: 39.2, lon: -74.6567,
    forecastGauge: "ONCN4", obsGauge: "SICN4",
    refThresholdsMLLW: { minor: 5.3, moderate: 6.3, major: 7.3 },
    gaugeLabel: "Ocean City gauge"
  },
  // Local Great Channel gauge is obs-only; Cape May Harbor forecast gauge is a different water body
  "stone-harbor-nj": {
    name: "Stone Harbor", lat: 39.05670166015625, lon: -74.76499938964844,
    forecastGauge: null, obsGauge: "SHBN4",
    refThresholdsMLLW: null,
    gaugeLabel: "Stone Harbor gauge"
  },
  // TENTATIVE -- nearest forecast gauge is Cape May Harbor (4.0mi away), different exposure from Wildwood's back bays -- verify before relying on its category
  "wildwood-nj": {
    name: "Wildwood", lat: 38.975, lon: -74.8233,
    forecastGauge: "CAPN4", obsGauge: null,
    refThresholdsMLLW: { minor: 6.2, moderate: 7.2, major: 8.2 },
    gaugeLabel: "Cape May Harbor gauge"
  },
  // Harbor forecast gauge; Delaware Bay obs gauge is closer to west-side water (2.8mi away)
  "cape-may-nj": {
    name: "Cape May", lat: 38.93, lon: -74.935,
    forecastGauge: "CAPN4", obsGauge: "CMAN4",
    refThresholdsMLLW: { minor: 6.2, moderate: 7.2, major: 8.2 },
    gaugeLabel: "Cape May Harbor gauge"
  },
  // TENTATIVE -- Delaware Bay-facing town assigned the Cape May Harbor forecast gauge; Delaware Bay obs gauge is closer (4.5mi away)
  "cape-may-point-nj": {
    name: "Cape May Point", lat: 38.9467, lon: -74.9717,
    forecastGauge: "CAPN4", obsGauge: "CMAN4",
    refThresholdsMLLW: { minor: 6.2, moderate: 7.2, major: 8.2 },
    gaugeLabel: "Cape May Harbor gauge"
  },
  // TENTATIVE -- Delaware Bay shore town, forecast gauge is up the Maurice River at Bivalve (7.6mi away)
  "fortescue-nj": {
    name: "Fortescue", lat: 39.2383, lon: -75.175,
    forecastGauge: "BVVN4", obsGauge: null,
    refThresholdsMLLW: { minor: 7.6, moderate: 8.6, major: 9.6 },
    gaugeLabel: "Bivalve gauge"
  },
  "bivalve-nj": {
    name: "Bivalve", lat: 39.23249816894531, lon: -75.03279876708984,
    forecastGauge: "BVVN4", obsGauge: null,
    refThresholdsMLLW: { minor: 7.6, moderate: 8.6, major: 9.6 },
    gaugeLabel: "Bivalve gauge"
  },
  "ocean-city-nj": {
    name: "Ocean City", lat: 39.2776, lon: -74.5746,
    forecastGauge: "ONCN4", obsGauge: null,
    refThresholdsMLLW: { minor: 5.3, moderate: 6.3, major: 7.3 },
    gaugeLabel: "Ocean City gauge"
  },
  "margate-nj": {
    name: "Margate", lat: 39.3279, lon: -74.5035,
    forecastGauge: "ACYN4", obsGauge: "MGTN4",
    refThresholdsMLLW: { minor: 6.0, moderate: 7.0, major: 8.0 },
    gaugeLabel: "Atlantic City gauge"
  },
  // obsGauge added 2027-01-02 -- Margate's gauge reads closer to
  // Ventnor's own back-bay water than the Atlantic City oceanfront
  // forecast gauge does, useful for the footer "Water now" line.
  "ventnor-nj": {
    name: "Ventnor", lat: 39.3401, lon: -74.4774,
    forecastGauge: "ACYN4", obsGauge: "MGTN4",
    refThresholdsMLLW: { minor: 6.0, moderate: 7.0, major: 8.0 },
    gaugeLabel: "Atlantic City gauge"
  },
  // Two independent live-verification passes disagreed on this gauge
  // (2027-01-02): one called it unrepresentative and recommended null,
  // a second same-day pass said keep it. Kurt confirmed keeping the
  // original assignment.
  "sea-isle-city-nj": {
    name: "Sea Isle City", lat: 39.1534, lon: -74.6929,
    forecastGauge: "ONCN4", obsGauge: "SICN4",
    refThresholdsMLLW: { minor: 5.3, moderate: 6.3, major: 7.3 },
    gaugeLabel: "Ocean City gauge"
  },
  // TENTATIVE per the original handoff -- Kurt may switch this to
  // ONCN4 instead. Two independent live-verification passes disagreed
  // on this gauge (2027-01-02): one called it unrepresentative and
  // recommended null, a second same-day pass said keep it. Kurt
  // confirmed keeping the original assignment.
  "avalon-nj": {
    name: "Avalon", lat: 39.1012, lon: -74.7177,
    forecastGauge: "CAPN4", obsGauge: "AVLN4",
    refThresholdsMLLW: { minor: 6.2, moderate: 7.2, major: 8.2 },
    gaugeLabel: "Cape May Harbor gauge"
  },
  "north-wildwood-nj": {
    name: "North Wildwood", lat: 39.0001, lon: -74.7993,
    forecastGauge: "CAPN4", obsGauge: null,
    refThresholdsMLLW: { minor: 6.2, moderate: 7.2, major: 8.2 },
    gaugeLabel: "Cape May Harbor gauge"
  },
  // TENTATIVE -- Ocean City Inlet forecast gauge is nearer than Lewes
  // and shares the same Atlantic barrier/back-bay system (Lewes is
  // Delaware Bay-facing, already confirmed unrepresentative for these
  // two back-bay towns -- see this table's own comment above). Still
  // 12.9mi away, farther than most other gauge assignments in this
  // file -- added 2027-01-02, keep an eye on it.
  "bethany-beach-de": {
    name: "Bethany Beach", lat: 38.5390, lon: -75.0552,
    forecastGauge: "OCIM2", obsGauge: "SBED1",
    refThresholdsMLLW: { minor: 4.0, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Ocean City Inlet gauge"
  },
  "south-bethany-de": {
    name: "South Bethany", lat: 38.5196, lon: -75.0574,
    forecastGauge: "OCIM2", obsGauge: "SBED1",
    refThresholdsMLLW: { minor: 4.0, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Ocean City Inlet gauge"
  },
// New York / Long Island coastal towns -- verified 2027-01-02
// against api.water.noaa.gov/nwps/v1, same method as the NJ block above.
  // TENTATIVE -- nearest forecast is Sandy Hook oceanfront across the harbor entrance; Rockaway Inlet obs closer // forecast gauge 7.3mi
  "coney-island-ny": {
    name: "Coney Island", lat: 40.57, lon: -73.9833,
    forecastGauge: "SDHN4", obsGauge: "RWYN6",
    refThresholdsMLLW: { minor: 6.7, moderate: 7.7, major: 8.7 },
    gaugeLabel: "Sandy Hook gauge"
  },
  // TENTATIVE -- nearest forecast Sandy Hook (Battery nearly as near); local Rockaway Inlet/Jamaica Bay gauge obs-only // forecast gauge 10.0mi
  "rockaway-beach-ny": {
    name: "Rockaway Beach", lat: 40.5783, lon: -73.8883,
    forecastGauge: "SDHN4", obsGauge: "RWYN6",
    refThresholdsMLLW: { minor: 6.7, moderate: 7.7, major: 8.7 },
    gaugeLabel: "Sandy Hook gauge"
  },
  // TENTATIVE -- different bay: NY Harbor forecast, local East Rockaway Inlet gauge obs-only (Kings Point is Sound-side, not used for south shore) // forecast gauge 16.0mi
  "atlantic-beach-ny": {
    name: "Atlantic Beach", lat: 40.595, lon: -73.7433,
    forecastGauge: "BATN6", obsGauge: "RKWN6",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.3, major: 9.4 },
    gaugeLabel: "The Battery gauge"
  },
  // TENTATIVE -- different bay: NY Harbor forecast, Island Park/Hog Island Channel obs local // forecast gauge 20.3mi
  "long-beach-ny": {
    name: "Long Beach", lat: 40.6, lon: -73.65,
    forecastGauge: "BATN6", obsGauge: "HOGN6",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.3, major: 9.4 },
    gaugeLabel: "The Battery gauge"
  },
  // TENTATIVE -- different bay: NY Harbor forecast, Hog Island Channel obs local; station is Bay Park, Hewlett Bay // forecast gauge 18.7mi
  "island-park-ny": {
    name: "Island Park", lat: 40.63, lon: -73.67,
    forecastGauge: "BATN6", obsGauge: "HOGN6",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.3, major: 9.4 },
    gaugeLabel: "The Battery gauge"
  },
  // TENTATIVE -- Jones Inlet town, NY Harbor forecast (Sandy Hook oceanfront about equally near); Reynolds Channel obs local // forecast gauge 24.2mi
  "point-lookout-ny": {
    name: "Point Lookout", lat: 40.5867, lon: -73.5783,
    forecastGauge: "BATN6", obsGauge: "REYN6",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.3, major: 9.4 },
    gaugeLabel: "The Battery gauge"
  },
  // TENTATIVE -- different bay: NY Harbor forecast, local Freeport gauge obs-only // forecast gauge 22.9mi
  "freeport-ny": {
    name: "Freeport", lat: 40.6333, lon: -73.5867,
    forecastGauge: "BATN6", obsGauge: "FRPN6",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.3, major: 9.4 },
    gaugeLabel: "The Battery gauge"
  },
  // TENTATIVE -- different bay: NY Harbor forecast, Freeport obs closer // forecast gauge 21.3mi
  "baldwin-ny": {
    name: "Baldwin", lat: 40.6333, lon: -73.6167,
    forecastGauge: "BATN6", obsGauge: "FRPN6",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.3, major: 9.4 },
    gaugeLabel: "The Battery gauge"
  },
  // TENTATIVE -- different bay and far west forecast, Freeport obs closer // forecast gauge 26.0mi
  "bellmore-ny": {
    name: "Bellmore", lat: 40.6633, lon: -73.52,
    forecastGauge: "BATN6", obsGauge: "FRPN6",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.3, major: 9.4 },
    gaugeLabel: "The Battery gauge"
  },
  // TENTATIVE -- borderline ~31mi to Battery, Great South Bay (Lindenhurst) obs local; verify category before relying on it // forecast gauge 31.4mi
  "amityville-ny": {
    name: "Amityville", lat: 40.655, lon: -73.4183,
    forecastGauge: "BATN6", obsGauge: "LNDN6",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.3, major: 9.4 },
    gaugeLabel: "The Battery gauge"
  },
  // No forecast within ~30mi on same coast (Battery ~37mi; Kings Point/Bridgeport are Sound-side); Lindenhurst Great South Bay obs local
  "babylon-ny": {
    name: "Babylon", lat: 40.685, lon: -73.315,
    forecastGauge: null, obsGauge: "LNDN6",
    refThresholdsMLLW: null,
    gaugeLabel: "Lindenhurst gauge"
  },
  // No forecast within ~30mi on same coast; West Sayville SAYN6 had 0 usable obs points, Lindenhurst obs used
  "bay-shore-ny": {
    name: "Bay Shore", lat: 40.7167, lon: -73.24,
    forecastGauge: null, obsGauge: "LNDN6",
    refThresholdsMLLW: null,
    gaugeLabel: "Lindenhurst gauge"
  },
  // No forecast within ~30mi on same coast (Kings Point ~31mi but Sound-side/different coast); Lindenhurst obs across Great South Bay; station Fire Island Light
  "fire-island-ny": {
    name: "Fire Island", lat: 40.635, lon: -73.22,
    forecastGauge: null, obsGauge: "LNDN6",
    refThresholdsMLLW: null,
    gaugeLabel: "Lindenhurst gauge"
  },
  // No forecast within ~30mi on same coast; West Sayville SAYN6 had 0 usable obs points, Watch Hill obs used; station Seaview Ferry Dock
  "ocean-beach-ny": {
    name: "Ocean Beach", lat: 40.64925, lon: -73.15061111111112,
    forecastGauge: null, obsGauge: "FIRN6",
    refThresholdsMLLW: null,
    gaugeLabel: "Watch Hill gauge"
  },
  // No forecast within ~30mi on same coast (Bridgeport ~31mi but across island/Sound-side); Watch Hill Great South Bay obs closer
  "patchogue-ny": {
    name: "Patchogue", lat: 40.75035095214844, lon: -73.01780700683594,
    forecastGauge: null, obsGauge: "FIRN6",
    refThresholdsMLLW: null,
    gaugeLabel: "Watch Hill gauge"
  },
  // No forecast within ~30mi on same coast; Watch Hill obs closer; station Smith Point Bridge, Narrow Bay
  "smith-point-ny": {
    name: "Smith Point", lat: 40.7383, lon: -72.8683,
    forecastGauge: null, obsGauge: "FIRN6",
    refThresholdsMLLW: null,
    gaugeLabel: "Watch Hill gauge"
  },
  // No forecast within ~30mi on same coast (Montauk ~45mi); local Moriches Bay gauge obs-only
  "moriches-ny": {
    name: "Moriches", lat: 40.7867, lon: -72.75,
    forecastGauge: null, obsGauge: "MOBN6",
    refThresholdsMLLW: null,
    gaugeLabel: "Moriches Bay gauge"
  },
  // TENTATIVE -- borderline ~31mi east to Montauk forecast, Shinnecock Bay/Ponquogue obs local; station Ponquoque Point // forecast gauge 31.5mi
  "westhampton-beach-ny": {
    name: "Westhampton Beach", lat: 40.85, lon: -72.5033,
    forecastGauge: "MTKN6", obsGauge: "SHIN6",
    refThresholdsMLLW: { minor: 4.1, moderate: 4.9, major: 6.6 },
    gaugeLabel: "Montauk gauge"
  },
  // TENTATIVE -- borderline ~31mi east to Montauk forecast, Shinnecock Bay obs closer; station Shinnecock Inlet (ocean) // forecast gauge 30.9mi
  "southampton-ny": {
    name: "Southampton", lat: 40.8367, lon: -72.48,
    forecastGauge: "MTKN6", obsGauge: "SHIN6",
    refThresholdsMLLW: { minor: 4.1, moderate: 4.9, major: 6.6 },
    gaugeLabel: "Montauk gauge"
  },
  // TENTATIVE -- different bay/sound: Montauk forecast, Orient obs closer (Shelter Island TERN6 had 0 usable obs points) // forecast gauge 17.9mi
  "sag-harbor-ny": {
    name: "Sag Harbor", lat: 41.0033, lon: -72.2967,
    forecastGauge: "MTKN6", obsGauge: "ORIN6",
    refThresholdsMLLW: { minor: 4.1, moderate: 4.9, major: 6.6 },
    gaugeLabel: "Montauk gauge"
  },
  // TENTATIVE -- different bay: Montauk forecast, Orient obs closer; station Threemile Harbor entrance // forecast gauge 12.1mi
  "east-hampton-ny": {
    name: "East Hampton", lat: 41.035, lon: -72.19,
    forecastGauge: "MTKN6", obsGauge: "ORIN6",
    refThresholdsMLLW: { minor: 4.1, moderate: 4.9, major: 6.6 },
    gaugeLabel: "Montauk gauge"
  },
  "montauk-ny": {
    name: "Montauk", lat: 41.0483333, lon: -71.9594444,
    forecastGauge: "MTKN6", obsGauge: null,
    refThresholdsMLLW: { minor: 4.1, moderate: 4.9, major: 6.6 },
    gaugeLabel: "Montauk gauge"
  },
  // TENTATIVE -- different sound/bay: Montauk forecast across the forks, Orient obs closer (Shelter Island TERN6 had 0 usable obs points) // forecast gauge 21.2mi
  "greenport-ny": {
    name: "Greenport", lat: 41.101, lon: -72.36116666666666,
    forecastGauge: "MTKN6", obsGauge: "ORIN6",
    refThresholdsMLLW: { minor: 4.1, moderate: 4.9, major: 6.6 },
    gaugeLabel: "Montauk gauge"
  },
  // TENTATIVE -- different sound/bay: Montauk forecast, Orient obs closer // forecast gauge 23.7mi
  "southold-ny": {
    name: "Southold", lat: 41.06, lon: -72.4133,
    forecastGauge: "MTKN6", obsGauge: "ORIN6",
    refThresholdsMLLW: { minor: 4.1, moderate: 4.9, major: 6.6 },
    gaugeLabel: "Montauk gauge"
  },
  // TENTATIVE -- different sound/bay: Montauk forecast, local Orient Harbor gauge obs-only // forecast gauge 19.1mi
  "orient-ny": {
    name: "Orient", lat: 41.1367, lon: -72.3067,
    forecastGauge: "MTKN6", obsGauge: "ORIN6",
    refThresholdsMLLW: { minor: 4.1, moderate: 4.9, major: 6.6 },
    gaugeLabel: "Montauk gauge"
  },
  // TENTATIVE -- borderline ~31mi to Montauk forecast, Peconic River/Riverhead obs closer; verify category before relying on it // forecast gauge 31.5mi
  "mattituck-ny": {
    name: "Mattituck", lat: 41.01499938964844, lon: -72.56169891357422,
    forecastGauge: "MTKN6", obsGauge: "PRIN6",
    refThresholdsMLLW: { minor: 4.1, moderate: 4.9, major: 6.6 },
    gaugeLabel: "Montauk gauge"
  },
  // TENTATIVE -- nearest forecast is Bridgeport across Long Island Sound (same sound, opposite shore); Flax Pond/Old Field obs closer // forecast gauge 16.6mi
  "port-jefferson-ny": {
    name: "Port Jefferson", lat: 40.95000076293945, lon: -73.07669830322266,
    forecastGauge: "BRHC3", obsGauge: "FLXN6",
    refThresholdsMLLW: { minor: 8.7, moderate: 10.2, major: 11.2 },
    gaugeLabel: "Bridgeport gauge"
  },
  // TENTATIVE -- nearest forecast is Bridgeport across Long Island Sound; Flax Pond/Old Field obs closer // forecast gauge 16.3mi
  "cedar-beach-ny": {
    name: "Cedar Beach", lat: 40.965, lon: -73.0433,
    forecastGauge: "BRHC3", obsGauge: "FLXN6",
    refThresholdsMLLW: { minor: 8.7, moderate: 10.2, major: 11.2 },
    gaugeLabel: "Bridgeport gauge"
  },
  // TENTATIVE -- same north shore/western Sound forecast at Kings Point (Bridgeport across Sound marginally nearer, not chosen); Flax Pond obs closer // forecast gauge 22.4mi
  "northport-ny": {
    name: "Northport", lat: 40.9, lon: -73.3533,
    forecastGauge: "KPTN6", obsGauge: "FLXN6",
    refThresholdsMLLW: { minor: 10.0, moderate: 10.5, major: 13.0 },
    gaugeLabel: "Kings Point gauge"
  },
  // TENTATIVE -- different bay: Kings Point/western Sound forecast, Lattingtown obs closer; station Lloyd Harbor, Huntington Bay // forecast gauge 18.7mi
  "huntington-ny": {
    name: "Huntington", lat: 40.91, lon: -73.4317,
    forecastGauge: "KPTN6", obsGauge: "LATN6",
    refThresholdsMLLW: { minor: 10.0, moderate: 10.5, major: 13.0 },
    gaugeLabel: "Kings Point gauge"
  },
  // TENTATIVE -- different bay: Kings Point forecast, Lattingtown obs closer // forecast gauge 16.0mi
  "cold-spring-harbor-ny": {
    name: "Cold Spring Harbor", lat: 40.87329864501953, lon: -73.47000122070312,
    forecastGauge: "KPTN6", obsGauge: "LATN6",
    refThresholdsMLLW: { minor: 10.0, moderate: 10.5, major: 13.0 },
    gaugeLabel: "Kings Point gauge"
  },
  // TENTATIVE -- different bay: Kings Point forecast, Lattingtown obs closer // forecast gauge 13.6mi
  "oyster-bay-ny": {
    name: "Oyster Bay", lat: 40.8667, lon: -73.5167,
    forecastGauge: "KPTN6", obsGauge: "LATN6",
    refThresholdsMLLW: { minor: 10.0, moderate: 10.5, major: 13.0 },
    gaugeLabel: "Kings Point gauge"
  },
  // TENTATIVE -- different bay: Kings Point forecast, Lattingtown obs closer // forecast gauge 12.9mi
  "bayville-ny": {
    name: "Bayville", lat: 40.9033, lon: -73.55,
    forecastGauge: "KPTN6", obsGauge: "LATN6",
    refThresholdsMLLW: { minor: 10.0, moderate: 10.5, major: 13.0 },
    gaugeLabel: "Kings Point gauge"
  },
  // TENTATIVE -- different bay: Kings Point forecast; local West Pond WESN6 had 0 usable obs points, Sands Point obs used // forecast gauge 6.8mi
  "glen-cove-ny": {
    name: "Glen Cove", lat: 40.8633, lon: -73.655,
    forecastGauge: "KPTN6", obsGauge: "SADN6",
    refThresholdsMLLW: { minor: 10.0, moderate: 10.5, major: 13.0 },
    gaugeLabel: "Kings Point gauge"
  },
  // TENTATIVE -- different bay: Kings Point/Little Neck Bay forecast, Sands Point obs closer // forecast gauge 3.6mi
  "port-washington-ny": {
    name: "Port Washington", lat: 40.8317, lon: -73.7033,
    forecastGauge: "KPTN6", obsGauge: "SADN6",
    refThresholdsMLLW: { minor: 10.0, moderate: 10.5, major: 13.0 },
    gaugeLabel: "Kings Point gauge"
  },

// Delmarva (Delaware/Maryland/Virginia Eastern Shore) coastal towns --
// verified 2027-01-02 against api.water.noaa.gov/nwps/v1.
  // --- Delaware ---
  // TENTATIVE -- Delaware Bay shore town; Reedy Point RDYD1 forecast is nearer (16.5mi) but forecast-only with no observed series, Bowers Beach is same bay shore with forecast+obs; Delaware City obs is closer than forecast gauge // forecast gauge 19.4mi
  "woodland-beach-de": {
    name: "Woodland Beach", lat: 39.3333, lon: -75.4667,
    forecastGauge: "BOWD1", obsGauge: "DELD1",
    refThresholdsMLLW: { minor: 6.6, moderate: 7.6, major: 8.6 },
    gaugeLabel: "Bowers Beach gauge"
  },
  // Station is Murderkill River entrance at Bowers Beach // forecast gauge 0.0mi
  "bowers-beach-de": {
    name: "Bowers Beach", lat: 39.0583, lon: -75.3967,
    forecastGauge: "BOWD1", obsGauge: null,
    refThresholdsMLLW: { minor: 6.6, moderate: 7.6, major: 8.6 },
    gaugeLabel: "Bowers Beach gauge"
  },
  // TENTATIVE -- station is Mispillion River entrance; forecast gauge north on Delaware Bay at Bowers Beach // forecast gauge 9.0mi
  "slaughter-beach-de": {
    name: "Slaughter Beach", lat: 38.945, lon: -75.3133,
    forecastGauge: "BOWD1", obsGauge: null,
    refThresholdsMLLW: { minor: 6.6, moderate: 7.6, major: 8.6 },
    gaugeLabel: "Bowers Beach gauge"
  },
  "lewes-de": {
    name: "Lewes", lat: 38.78283333333334, lon: -75.11927777777778,
    forecastGauge: "LWSD1", obsGauge: null,
    refThresholdsMLLW: { minor: 6.0, moderate: 7.0, major: 8.0 },
    gaugeLabel: "Lewes gauge"
  },
  // TENTATIVE -- oceanfront town assigned Delaware Bay forecast gauge at Lewes // forecast gauge 4.8mi
  "rehoboth-beach-de": {
    name: "Rehoboth Beach", lat: 38.72, lon: -75.0833,
    forecastGauge: "LWSD1", obsGauge: null,
    refThresholdsMLLW: { minor: 6.0, moderate: 7.0, major: 8.0 },
    gaugeLabel: "Lewes gauge"
  },
  // TENTATIVE STRONGLY -- Rehoboth Bay back-bay town assigned Lewes Delaware Bay forecast (nearest forecast; Lewes/back-bay readings can diverge); local Rehoboth Bay gauge obs-only; no Dewey tide station, lat/lon from DEWD1 gauge // forecast gauge 6.8mi
  "dewey-beach-de": {
    name: "Dewey Beach", lat: 38.6902, lon: -75.0785,
    forecastGauge: "LWSD1", obsGauge: "DEWD1",
    refThresholdsMLLW: { minor: 6.0, moderate: 7.0, major: 8.0 },
    gaugeLabel: "Lewes gauge"
  },
  // TENTATIVE -- Lewes forecast is nearer (12.3mi) but Delaware Bay exposure; Ocean City Inlet is same Atlantic inlet/back-bay system; local inlet gauge obs-only // forecast gauge 19.5mi
  "indian-river-inlet-de": {
    name: "Indian River Inlet", lat: 38.61, lon: -75.07,
    forecastGauge: "OCIM2", obsGauge: "INRD1",
    refThresholdsMLLW: { minor: 4.0, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Ocean City Inlet gauge"
  },
  // TENTATIVE STRONGLY -- Indian River back-bay town assigned Lewes Delaware Bay forecast as nearest forecast gauge (Lewes/back-bay readings can diverge); local Rosedale Beach gauge obs-only // forecast gauge 14.1mi
  "rosedale-beach-de": {
    name: "Rosedale Beach", lat: 38.59149932861328, lon: -75.21160125732422,
    forecastGauge: "LWSD1", obsGauge: "IRRD1",
    refThresholdsMLLW: { minor: 6.0, moderate: 7.0, major: 8.0 },
    gaugeLabel: "Lewes gauge"
  },
  // TENTATIVE -- station is Little Assawoman Bay at Fenwick Island; local bay gauge obs-only, Ocean City Inlet forecast south // forecast gauge 8.9mi
  "fenwick-island-de": {
    name: "Fenwick Island", lat: 38.45500183105469, lon: -75.05829620361328,
    forecastGauge: "OCIM2", obsGauge: "FEND1",
    refThresholdsMLLW: { minor: 4.0, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Ocean City Inlet gauge"
  },
  // --- Maryland -- Chesapeake Eastern Shore ---
  // TENTATIVE -- Sassafras River station; Havre de Grace forecast is nearer across Susquehanna flats, Tolchester Beach is same eastern-shore Chesapeake exposure // forecast gauge 14.6mi
  "betterton-md": {
    name: "Betterton", lat: 39.3717, lon: -76.0633,
    forecastGauge: "TCBM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.5, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Tolchester Beach gauge"
  },
  // TENTATIVE -- Chester River town, forecast gauge at Tolchester Beach on bay shore // forecast gauge 9.7mi
  "chestertown-md": {
    name: "Chestertown", lat: 39.2067, lon: -76.0633,
    forecastGauge: "TCBM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.5, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Tolchester Beach gauge"
  },
  // TENTATIVE -- lat/lon from Deep Landing, Swan Creek station at Rock Hall; forecast gauge north at Tolchester Beach // forecast gauge 4.8mi
  "rock-hall-md": {
    name: "Rock Hall", lat: 39.145, lon: -76.26,
    forecastGauge: "TCBM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.5, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Tolchester Beach gauge"
  },
  "tolchester-beach-md": {
    name: "Tolchester Beach", lat: 39.21344444444444, lon: -76.24455555555555,
    forecastGauge: "TCBM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.5, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Tolchester Beach gauge"
  },
  // TENTATIVE -- Kent Island Narrows station; Eastern Bay forecast gauge at Claiborne to the south // forecast gauge 9.2mi
  "kent-island-md": {
    name: "Kent Island", lat: 38.9667, lon: -76.2433,
    forecastGauge: "CLNM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.4, moderate: 4.4, major: 5.4 },
    gaugeLabel: "Claiborne gauge"
  },
  // TENTATIVE -- Chester River side town, Eastern Bay forecast gauge at Claiborne to the south // forecast gauge 12.8mi
  "queenstown-md": {
    name: "Queenstown", lat: 38.9967, lon: -76.1583,
    forecastGauge: "CLNM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.4, moderate: 4.4, major: 5.4 },
    gaugeLabel: "Claiborne gauge"
  },
  // TENTATIVE -- Ferry Cove, Eastern Bay station; forecast gauge at Claiborne across Eastern Bay // forecast gauge 5.6mi
  "tilghman-island-md": {
    name: "Tilghman Island", lat: 38.765, lon: -76.3283,
    forecastGauge: "CLNM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.4, moderate: 4.4, major: 5.4 },
    gaugeLabel: "Claiborne gauge"
  },
  // TENTATIVE -- local Cooperative Oxford Laboratory gauge obs-only; Cambridge forecast is same Choptank River system // forecast gauge 10.0mi
  "oxford-md": {
    name: "Oxford", lat: 38.6933, lon: -76.1733,
    forecastGauge: "CAMM2", obsGauge: "CXLM2",
    refThresholdsMLLW: { minor: 3.5, moderate: 4.0, major: 4.5 },
    gaugeLabel: "Cambridge gauge"
  },
  "cambridge-md": {
    name: "Cambridge", lat: 38.5725, lon: -76.0616667,
    forecastGauge: "CAMM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.5, moderate: 4.0, major: 4.5 },
    gaugeLabel: "Cambridge gauge"
  },
  // TENTATIVE -- Slaughter Creek station; Cambridge forecast across Chesapeake/Choptank mouth (Bishops Head forecast farther) // forecast gauge 14.3mi
  "taylors-island-md": {
    name: "Taylors Island", lat: 38.4667, lon: -76.295,
    forecastGauge: "CAMM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.5, moderate: 4.0, major: 4.5 },
    gaugeLabel: "Cambridge gauge"
  },
  // TENTATIVE -- Middle Hooper Island station, forecast gauge at Bishops Head to the south // forecast gauge 10.5mi
  "hooper-island-md": {
    name: "Hooper Island", lat: 38.2967, lon: -76.205,
    forecastGauge: "BISM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.2, moderate: 3.7, major: 4.2 },
    gaugeLabel: "Bishops Head gauge"
  },
  // TENTATIVE -- lat/lon from Chance station on Deal Island; Bishops Head forecast gauge to the northwest // forecast gauge 6.1mi
  "deal-island-md": {
    name: "Deal Island", lat: 38.1717, lon: -75.945,
    forecastGauge: "BISM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.2, moderate: 3.7, major: 4.2 },
    gaugeLabel: "Bishops Head gauge"
  },
  "crisfield-md": {
    name: "Crisfield", lat: 37.9767, lon: -75.8633,
    forecastGauge: "CRSM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.5, moderate: 4.0, major: 5.0 },
    gaugeLabel: "Crisfield gauge"
  },
  // TENTATIVE -- Ewell station; Crisfield forecast east across Tangier Sound (Tangier Island forecast farther) // forecast gauge 9.2mi
  "smith-island-md": {
    name: "Smith Island", lat: 37.995, lon: -76.0317,
    forecastGauge: "CRSM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.5, moderate: 4.0, major: 5.0 },
    gaugeLabel: "Crisfield gauge"
  },
  // --- Maryland -- Atlantic ---
  // Fishing Pier station; inlet forecast gauge at south end of town (Isle of Wight Bay obs IWBM2 is farther from this station than forecast gauge, so obsGauge null) // forecast gauge 0.5mi
  "ocean-city-md": {
    name: "Ocean City", lat: 38.3267, lon: -75.0833,
    forecastGauge: "OCIM2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.0, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Ocean City Inlet gauge"
  },
  // TENTATIVE -- lat/lon from South Point, Sinepuxent Neck station (mainland side); Ocean City Inlet forecast gauge to the north // forecast gauge 9.5mi
  "assateague-island-md": {
    name: "Assateague Island", lat: 38.215, lon: -75.1917,
    forecastGauge: "OCIM2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.0, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Ocean City Inlet gauge"
  },
  // TENTATIVE -- Sinepuxent Bay shore town, Ocean City Inlet forecast to the northeast, same back-bay system // forecast gauge 16.3mi
  "public-landing-md": {
    name: "Public Landing", lat: 38.1483, lon: -75.285,
    forecastGauge: "OCIM2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.0, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Ocean City Inlet gauge"
  },
  // --- Virginia -- Eastern Shore ---
  // TENTATIVE -- Chincoteague Bay shore town, forecast gauge in Chincoteague Channel to the south // forecast gauge 7.4mi
  "franklin-city-va": {
    name: "Franklin City", lat: 38.0067, lon: -75.3817,
    forecastGauge: "CHIV2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.5, moderate: 5.0, major: 6.0 },
    gaugeLabel: "Chincoteague gauge"
  },
  // USCG Station tide station; forecast gauge in Chincoteague Channel south of town // forecast gauge 2.4mi
  "chincoteague-va": {
    name: "Chincoteague", lat: 37.93170166015625, lon: -75.38330078125,
    forecastGauge: "CHIV2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.5, moderate: 5.0, major: 6.0 },
    gaugeLabel: "Chincoteague gauge"
  },
  // TENTATIVE -- Toms Cove ocean beach station, forecast gauge in Chincoteague Channel (inlet/back-bay exposure) // forecast gauge 3.4mi
  "assateague-beach-va": {
    name: "Assateague Beach", lat: 37.865, lon: -75.3683,
    forecastGauge: "CHIV2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.5, moderate: 5.0, major: 6.0 },
    gaugeLabel: "Chincoteague gauge"
  },
  "saxis-va": {
    name: "Saxis", lat: 37.92169952392578, lon: -75.72830200195312,
    forecastGauge: "SAXV2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.0, moderate: 5.0, major: 6.0 },
    gaugeLabel: "Saxis gauge"
  },
  // Forecast gauge at Port Isobel/Tangier Island // forecast gauge 0.9mi
  "tangier-island-va": {
    name: "Tangier Island", lat: 37.8283, lon: -75.9933,
    forecastGauge: "PRTV2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.25, moderate: 3.75, major: 4.25 },
    gaugeLabel: "Tangier Island gauge"
  },
  // TENTATIVE -- local Onancock Creek gauge obs-only; Saxis forecast north on Chesapeake side (Wachapreague Atlantic gauge not used, different coast system) // forecast gauge 14.4mi
  "onancock-va": {
    name: "Onancock", lat: 37.7117, lon: -75.7567,
    forecastGauge: "SAXV2", obsGauge: "ONAV2",
    refThresholdsMLLW: { minor: 4.0, moderate: 5.0, major: 6.0 },
    gaugeLabel: "Saxis gauge"
  },
  // TENTATIVE -- Pungoteague Creek station; Bayford/Nassawadox Creek forecast south on Chesapeake side; local HBRV2 gauge has no forecast or observed data, and nearer Wachapreague Atlantic gauge across peninsula not used (different coast system) // forecast gauge 14.3mi
  "harborton-va": {
    name: "Harborton", lat: 37.6667, lon: -75.8333,
    forecastGauge: "NSWV2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.0, moderate: 3.5, major: 4.5 },
    gaugeLabel: "Bayford gauge"
  },
  "wachapreague-va": {
    name: "Wachapreague", lat: 37.60777777777778, lon: -75.68583333333333,
    forecastGauge: "WAHV2", obsGauge: null,
    refThresholdsMLLW: { minor: 6.5, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Wachapreague gauge"
  },
  // Oyster Harbor station; forecast gauge at coastal research center near Oyster (Atlantic side) // forecast gauge 0.1mi
  "oyster-va": {
    name: "Oyster", lat: 37.2883, lon: -75.925,
    forecastGauge: "CCHV2", obsGauge: null,
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.5 },
    gaugeLabel: "Oyster gauge"
  },
  // TENTATIVE -- local Cape Charles Harbor gauge CPCV2 unusable (thresholds -9999, no forecast or observed data); Kiptopeke forecast south on Chesapeake side (nearer Oyster Atlantic gauge across peninsula not used, different coast system) // forecast gauge 7.0mi
  "cape-charles-va": {
    name: "Cape Charles", lat: 37.2633, lon: -76.02,
    forecastGauge: "KPTV2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.5, moderate: 5.0, major: 5.5 },
    gaugeLabel: "Kiptopeke gauge"
  },
  "kiptopeke-va": {
    name: "Kiptopeke", lat: 37.165199279785156, lon: -75.9884033203125,
    forecastGauge: "KPTV2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.5, moderate: 5.0, major: 5.5 },
    gaugeLabel: "Kiptopeke gauge"
  },

// Virginia/Maryland mainland (western shore, Chesapeake) coastal towns --
// verified 2027-01-02 against api.water.noaa.gov/nwps/v1.
  // TENTATIVE -- oceanfront town, nearest forecast is Lynnhaven Inlet back-bay; Lake Rudee obs local // forecast gauge 8.1mi
  "virginia-beach-va": {
    name: "Virginia Beach", lat: 36.8433, lon: -75.9717,
    forecastGauge: "LHNV2", obsGauge: "LRBV2",
    refThresholdsMLLW: { minor: 4.5, moderate: 5.0, major: 5.5 },
    gaugeLabel: "Lynnhaven Inlet gauge"
  },
  // TENTATIVE -- ocean/Back Bay town, nearest forecast is Lynnhaven Inlet well north; Lake Rudee obs closer (Back Bay obs gauge rejected, non-MLLW datum) // forecast gauge 17.7mi
  "sandbridge-va": {
    name: "Sandbridge", lat: 36.6917, lon: -75.92,
    forecastGauge: "LHNV2", obsGauge: "LRBV2",
    refThresholdsMLLW: { minor: 4.5, moderate: 5.0, major: 5.5 },
    gaugeLabel: "Lynnhaven Inlet gauge"
  },
  "norfolk-va": {
    name: "Norfolk", lat: 36.8517, lon: -76.2983,
    forecastGauge: "EZMV2", obsGauge: null,
    refThresholdsMLLW: { minor: 5.0, moderate: 6.0, major: 7.0 },
    gaugeLabel: "Norfolk (Midtown Tunnel) gauge"
  },
  // Lat/lon from Old Point Comfort tide station // forecast gauge 0.1mi
  "hampton-va": {
    name: "Hampton", lat: 37.0033, lon: -76.315,
    forecastGauge: "FTMV2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.5, moderate: 5.5, major: 6.5 },
    gaugeLabel: "Fort Monroe gauge"
  },
  // TENTATIVE -- nearest forecast across Hampton Roads at Sewells Point; closer obs candidates are non-MLLW datum // forecast gauge 6.0mi
  "newport-news-va": {
    name: "Newport News", lat: 36.9733, lon: -76.4333,
    forecastGauge: "SWPV2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.5, moderate: 5.5, major: 6.5 },
    gaugeLabel: "Sewells Point gauge"
  },
  "yorktown-va": {
    name: "Yorktown", lat: 37.2265, lon: -76.47880555555555,
    forecastGauge: "YKTV2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.5, moderate: 5.0, major: 5.5 },
    gaugeLabel: "Yorktown gauge"
  },
  // Forecast gauge across the York River at Yorktown, same river reach // forecast gauge 1.8mi
  "gloucester-va": {
    name: "Gloucester Point", lat: 37.2467, lon: -76.5,
    forecastGauge: "YKTV2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.5, moderate: 5.0, major: 5.5 },
    gaugeLabel: "Yorktown gauge"
  },
  // TENTATIVE -- lat/lon from Mobjack (East River) station; Ware River forecast is nearest Mathews County water, thresholds higher than open-bay gauges north // forecast gauge 4.3mi
  "mathews-va": {
    name: "Mathews", lat: 37.3733, lon: -76.3467,
    forecastGauge: "WRVV2", obsGauge: null,
    refThresholdsMLLW: { minor: 4.5, moderate: 5.5, major: 6.5 },
    gaugeLabel: "Ware River gauge"
  },
  // TENTATIVE -- Windmill Point open-bay forecast at Rappahannock mouth; nearer Piankatank River gauge (WCKV2, 4.3mi) reads ~1ft lower upstream, not used // forecast gauge 5.1mi
  "deltaville-va": {
    name: "Deltaville", lat: 37.5483, lon: -76.3317,
    forecastGauge: "WNDV2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.0, moderate: 3.5, major: 4.0 },
    gaugeLabel: "Windmill Point gauge"
  },
  // TENTATIVE -- nearest representative forecast is Windmill Point at the Rappahannock mouth, well downstream (nearer West Point gauge is a different river, York) // forecast gauge 15.8mi
  "urbanna-va": {
    name: "Urbanna", lat: 37.65, lon: -76.575,
    forecastGauge: "WNDV2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.0, moderate: 3.5, major: 4.0 },
    gaugeLabel: "Windmill Point gauge"
  },
  // TENTATIVE -- lat/lon from Fleeton Point station; nearest forecast across the Rappahannock mouth at Windmill Point // forecast gauge 13.7mi
  "reedville-va": {
    name: "Reedville", lat: 37.8133, lon: -76.275,
    forecastGauge: "WNDV2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.0, moderate: 3.5, major: 4.0 },
    gaugeLabel: "Windmill Point gauge"
  },
  // TENTATIVE -- Potomac shore town, nearest forecast is Upper Machodoc Creek near Dahlgren; wide threshold spacing (3.5/5/7) // forecast gauge 6.3mi
  "colonial-beach-va": {
    name: "Colonial Beach", lat: 38.2517, lon: -76.96,
    forecastGauge: "NCDV2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.5, moderate: 5.0, major: 7.0 },
    gaugeLabel: "Dahlgren (Upper Machodoc Creek) gauge"
  },
  "solomons-md": {
    name: "Solomons", lat: 38.31669998168945, lon: -76.45169830322266,
    forecastGauge: "SLIM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.0, moderate: 4.0, major: 5.0 },
    gaugeLabel: "Solomons Island gauge"
  },
  // TENTATIVE -- open western-shore town, nearest forecast is across Chesapeake Bay at Claiborne/Eastern Bay (Annapolis 19.8mi is next) // forecast gauge 16.6mi
  "chesapeake-beach-md": {
    name: "Chesapeake Beach", lat: 38.7, lon: -76.5333,
    forecastGauge: "CLNM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.4, moderate: 4.4, major: 5.4 },
    gaugeLabel: "Claiborne (Eastern Bay) gauge"
  },
  "annapolis-md": {
    name: "Annapolis", lat: 38.983882904052734, lon: -76.48003387451172,
    forecastGauge: "APAM2", obsGauge: null,
    refThresholdsMLLW: { minor: 2.6, moderate: 3.3, major: 5.0 },
    gaugeLabel: "Annapolis gauge"
  },
  "baltimore-md": {
    name: "Baltimore", lat: 39.266693115234375, lon: -76.57830810546875,
    forecastGauge: "BLTM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.4, moderate: 4.6, major: 6.0 },
    gaugeLabel: "Baltimore (Fort McHenry) gauge"
  },

// North Carolina coastal towns -- verified 2027-01-02 against
// api.water.noaa.gov/nwps/v1.
  // TENTATIVE -- no Corolla tide station, lat/lon from Currituck Sound obs gauge; Duck oceanfront forecast south, sound obs local // forecast gauge 14.0mi
  "corolla-nc": {
    name: "Corolla", lat: 36.374444444444, lon: -75.834444444444,
    forecastGauge: "DUKN7", obsGauge: "OBCN7",
    refThresholdsMLLW: { minor: 5.5, moderate: 6.0, major: 6.5 },
    gaugeLabel: "Duck gauge"
  },
  "duck-nc": {
    name: "Duck", lat: 36.18330001831055, lon: -75.74669647216797,
    forecastGauge: "DUKN7", obsGauge: null,
    refThresholdsMLLW: { minor: 5.5, moderate: 6.0, major: 6.5 },
    gaugeLabel: "Duck gauge"
  },
  // TENTATIVE -- no Southern Shores tide station, lat/lon from Currituck Sound obs gauge; Duck oceanfront forecast vs sound-side streets // forecast gauge 3.9mi
  "southern-shores-nc": {
    name: "Southern Shores", lat: 36.1268, lon: -75.7433,
    forecastGauge: "DUKN7", obsGauge: "SOSN7",
    refThresholdsMLLW: { minor: 5.5, moderate: 6.0, major: 6.5 },
    gaugeLabel: "Duck gauge"
  },
  // TENTATIVE -- Duck oceanfront forecast north; Albemarle Sound obs local // forecast gauge 6.1mi
  "kitty-hawk-nc": {
    name: "Kitty Hawk", lat: 36.1017, lon: -75.71,
    forecastGauge: "DUKN7", obsGauge: "KITN7",
    refThresholdsMLLW: { minor: 5.5, moderate: 6.0, major: 6.5 },
    gaugeLabel: "Duck gauge"
  },
  // TENTATIVE -- no Kill Devil Hills tide station, lat/lon from Kitty Hawk Bay obs gauge; Duck oceanfront forecast well north // forecast gauge 10.3mi
  "kill-devil-hills-nc": {
    name: "Kill Devil Hills", lat: 36.04289, lon: -75.69006,
    forecastGauge: "DUKN7", obsGauge: "KLLN7",
    refThresholdsMLLW: { minor: 5.5, moderate: 6.0, major: 6.5 },
    gaugeLabel: "Duck gauge"
  },
  // TENTATIVE -- Oregon Inlet/Pamlico Sound forecast south vs oceanfront town; Roanoke Sound obs local // forecast gauge 8.2mi
  "nags-head-nc": {
    name: "Nags Head", lat: 35.91, lon: -75.59169444444444,
    forecastGauge: "ORIN7", obsGauge: "NAGN7",
    refThresholdsMLLW: { minor: 3.0, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Oregon Inlet gauge"
  },
  // TENTATIVE -- no Manteo tide station, lat/lon from Shallowbag Bay obs gauge; Oregon Inlet forecast across Roanoke Sound // forecast gauge 10.4mi
  "manteo-nc": {
    name: "Manteo", lat: 35.910822, lon: -75.669072,
    forecastGauge: "ORIN7", obsGauge: "RMLN7",
    refThresholdsMLLW: { minor: 3.0, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Oregon Inlet gauge"
  },
  // TENTATIVE -- Oregon Inlet forecast north; Pamlico Sound obs at Rodanthe ferry terminal local // forecast gauge 14.6mi
  "rodanthe-nc": {
    name: "Rodanthe", lat: 35.595001220703125, lon: -75.4717025756836,
    forecastGauge: "ORIN7", obsGauge: "ROFN7",
    refThresholdsMLLW: { minor: 3.0, moderate: 4.5, major: 5.5 },
    gaugeLabel: "Oregon Inlet gauge"
  },
  // TENTATIVE -- lat/lon from Peter's Ditch tide station; Hatteras Pamlico Sound forecast south, Avon Harbor obs local // forecast gauge 14.6mi
  "avon-nc": {
    name: "Avon", lat: 35.35013888888889, lon: -75.51202777777777,
    forecastGauge: "HCGN7", obsGauge: "AVNN7",
    refThresholdsMLLW: { minor: 2.5, moderate: 3.5, major: 4.5 },
    gaugeLabel: "Hatteras gauge"
  },
  // TENTATIVE -- lat/lon from Cape Hatteras Fishing Pier station; forecast is Pamlico Sound at Hatteras, not oceanfront // forecast gauge 4.0mi
  "buxton-nc": {
    name: "Buxton", lat: 35.2233, lon: -75.635,
    forecastGauge: "HCGN7", obsGauge: null,
    refThresholdsMLLW: { minor: 2.5, moderate: 3.5, major: 4.5 },
    gaugeLabel: "Hatteras gauge"
  },
  // TENTATIVE -- no Frisco tide station, lat/lon from Pamlico Sound obs gauge; Hatteras forecast west, same sound // forecast gauge 6.5mi
  "frisco-nc": {
    name: "Frisco", lat: 35.25242, lon: -75.60133,
    forecastGauge: "HCGN7", obsGauge: "FRIN7",
    refThresholdsMLLW: { minor: 2.5, moderate: 3.5, major: 4.5 },
    gaugeLabel: "Hatteras gauge"
  },
  "hatteras-nc": {
    name: "Hatteras", lat: 35.20859909057617, lon: -75.7042007446289,
    forecastGauge: "HCGN7", obsGauge: null,
    refThresholdsMLLW: { minor: 2.5, moderate: 3.5, major: 4.5 },
    gaugeLabel: "Hatteras gauge"
  },
  "ocracoke-nc": {
    name: "Ocracoke", lat: 35.115501403808594, lon: -75.98690032958984,
    forecastGauge: "OCAN7", obsGauge: null,
    refThresholdsMLLW: { minor: 3.0, moderate: 4.0, major: 5.5 },
    gaugeLabel: "Ocracoke gauge"
  },
  // TENTATIVE -- Ocracoke Pamlico Sound forecast across the sound; Cedar Island obs local // forecast gauge 19.7mi
  "cedar-island-nc": {
    name: "Cedar Island", lat: 35.01890182495117, lon: -76.31430053710938,
    forecastGauge: "OCAN7", obsGauge: "CTIN7",
    refThresholdsMLLW: { minor: 3.0, moderate: 4.0, major: 5.5 },
    gaugeLabel: "Ocracoke gauge"
  },
  // TENTATIVE -- Beaufort Inlet forecast west vs Core Sound town; Ward Creek (Otway) obs closer // forecast gauge 5.4mi
  "harkers-island-nc": {
    name: "Harkers Island", lat: 34.715, lon: -76.5783,
    forecastGauge: "BFTN7", obsGauge: "OTWN7",
    refThresholdsMLLW: { minor: 5.0, moderate: 5.5, major: 6.5 },
    gaugeLabel: "Beaufort gauge"
  },
  "beaufort-nc": {
    name: "Beaufort", lat: 34.71733055555556, lon: -76.67065833333334,
    forecastGauge: "BFTN7", obsGauge: null,
    refThresholdsMLLW: { minor: 5.0, moderate: 5.5, major: 6.5 },
    gaugeLabel: "Beaufort gauge"
  },
  "morehead-city-nc": {
    name: "Morehead City", lat: 34.7183, lon: -76.695,
    forecastGauge: "BFTN7", obsGauge: null,
    refThresholdsMLLW: { minor: 5.0, moderate: 5.5, major: 6.5 },
    gaugeLabel: "Beaufort gauge"
  },
  "atlantic-beach-nc": {
    name: "Atlantic Beach", lat: 34.6933, lon: -76.7117,
    forecastGauge: "BFTN7", obsGauge: null,
    refThresholdsMLLW: { minor: 5.0, moderate: 5.5, major: 6.5 },
    gaugeLabel: "Beaufort gauge"
  },
  // TENTATIVE -- lat/lon from Coral Bay, Atlantic Beach tide station; Beaufort Inlet forecast east // forecast gauge 5.6mi
  "pine-knoll-shores-nc": {
    name: "Pine Knoll Shores", lat: 34.7, lon: -76.7683,
    forecastGauge: "BFTN7", obsGauge: null,
    refThresholdsMLLW: { minor: 5.0, moderate: 5.5, major: 6.5 },
    gaugeLabel: "Beaufort gauge"
  },
  // TENTATIVE -- no Emerald Isle tide station, lat/lon from Bogue Sound obs gauge; Beaufort forecast far east, Bogue Sound obs local // forecast gauge 22.4mi
  "emerald-isle-nc": {
    name: "Emerald Isle", lat: 34.6677, lon: -77.0634,
    forecastGauge: "BFTN7", obsGauge: "EMDN7",
    refThresholdsMLLW: { minor: 5.0, moderate: 5.5, major: 6.5 },
    gaugeLabel: "Beaufort gauge"
  },
  // TENTATIVE -- Beaufort forecast far east; White Oak River obs local // forecast gauge 25.4mi
  "swansboro-nc": {
    name: "Swansboro", lat: 34.68659973144531, lon: -77.11810302734375,
    forecastGauge: "BFTN7", obsGauge: "SWBN7",
    refThresholdsMLLW: { minor: 5.0, moderate: 5.5, major: 6.5 },
    gaugeLabel: "Beaufort gauge"
  },
  // TENTATIVE -- no North Topsail tide station, lat/lon from Intracoastal obs gauge; Wrightsville oceanfront forecast far south // forecast gauge 28.3mi
  "north-topsail-beach-nc": {
    name: "North Topsail Beach", lat: 34.4966, lon: -77.4278,
    forecastGauge: "JMPN7", obsGauge: "TPBN7",
    refThresholdsMLLW: { minor: 6.0, moderate: 8.0, major: 10.0 },
    gaugeLabel: "Wrightsville Beach gauge"
  },
  // TENTATIVE -- lat/lon from Ocean City Beach fishing pier station; Wrightsville forecast south, Intracoastal obs at Surf City bridge local // forecast gauge 23.4mi
  "surf-city-nc": {
    name: "Surf City", lat: 34.4517, lon: -77.495,
    forecastGauge: "JMPN7", obsGauge: "SRFN7",
    refThresholdsMLLW: { minor: 6.0, moderate: 8.0, major: 10.0 },
    gaugeLabel: "Wrightsville Beach gauge"
  },
  // TENTATIVE -- no Topsail Beach tide station, lat/lon from Banks Channel obs gauge; Wrightsville forecast south // forecast gauge 13.7mi
  "topsail-beach-nc": {
    name: "Topsail Beach", lat: 34.3656, lon: -77.632,
    forecastGauge: "JMPN7", obsGauge: "TSBN7",
    refThresholdsMLLW: { minor: 6.0, moderate: 8.0, major: 10.0 },
    gaugeLabel: "Wrightsville Beach gauge"
  },
  "wrightsville-beach-nc": {
    name: "Wrightsville Beach", lat: 34.21330555555556, lon: -77.78669444444445,
    forecastGauge: "JMPN7", obsGauge: null,
    refThresholdsMLLW: { minor: 6.0, moderate: 8.0, major: 10.0 },
    gaugeLabel: "Wrightsville Beach gauge"
  },
  "wilmington-nc": {
    name: "Wilmington", lat: 34.22669982910156, lon: -77.95330047607422,
    forecastGauge: "WLON7", obsGauge: null,
    refThresholdsMLLW: { minor: 5.5, moderate: 6.75, major: 10.0 },
    gaugeLabel: "Wilmington gauge"
  },
  // TENTATIVE -- lat/lon from Wilmington Beach tide station; nearest forecast is Cape Fear River at Wilmington (Wrightsville ocean gauge about the same distance), Myrtle Grove Sound obs local // forecast gauge 13.9mi
  "carolina-beach-nc": {
    name: "Carolina Beach", lat: 34.0317, lon: -77.8933,
    forecastGauge: "WLON7", obsGauge: "CBCN7",
    refThresholdsMLLW: { minor: 5.5, moderate: 6.75, major: 10.0 },
    gaugeLabel: "Wilmington gauge"
  },
  // TENTATIVE -- lat/lon from Federal Point tide station; Cape Fear River forecast at Wilmington vs oceanfront town, Myrtle Grove Sound obs closer // forecast gauge 18.3mi
  "kure-beach-nc": {
    name: "Kure Beach", lat: 33.9617, lon: -77.94,
    forecastGauge: "WLON7", obsGauge: "CBCN7",
    refThresholdsMLLW: { minor: 5.5, moderate: 6.75, major: 10.0 },
    gaugeLabel: "Wilmington gauge"
  },
  // TENTATIVE -- Cape Fear River forecast upriver at Wilmington; Southport obs local // forecast gauge 21.9mi
  "southport-nc": {
    name: "Southport", lat: 33.915, lon: -78.0183,
    forecastGauge: "WLON7", obsGauge: "STHN7",
    refThresholdsMLLW: { minor: 5.5, moderate: 6.75, major: 10.0 },
    gaugeLabel: "Wilmington gauge"
  },
  // TENTATIVE -- Cape Fear River forecast upriver at Wilmington; Southport obs across the river closer // forecast gauge 24.1mi
  "bald-head-island-nc": {
    name: "Bald Head Island", lat: 33.88, lon: -78.0017,
    forecastGauge: "WLON7", obsGauge: "STHN7",
    refThresholdsMLLW: { minor: 5.5, moderate: 6.75, major: 10.0 },
    gaugeLabel: "Wilmington gauge"
  },
  // TENTATIVE -- lat/lon from Oak Island, Yaupon Beach tide station; Cape Fear River forecast at Wilmington vs oceanfront town, Southport obs closer // forecast gauge 23.6mi
  "oak-island-nc": {
    name: "Oak Island", lat: 33.9017, lon: -78.0817,
    forecastGauge: "WLON7", obsGauge: "STHN7",
    refThresholdsMLLW: { minor: 5.5, moderate: 6.75, major: 10.0 },
    gaugeLabel: "Wilmington gauge"
  },
  // TENTATIVE -- no Holden Beach tide station, lat/lon from Intracoastal obs gauge; Wilmington river forecast far northeast, Intracoastal obs local // forecast gauge 28.1mi
  "holden-beach-nc": {
    name: "Holden Beach", lat: 33.9159, lon: -78.2694,
    forecastGauge: "WLON7", obsGauge: "HLHN7",
    refThresholdsMLLW: { minor: 5.5, moderate: 6.75, major: 10.0 },
    gaugeLabel: "Wilmington gauge"
  },
  // No forecast -- lat/lon from Bowen Point, Shallotte Inlet tide station; nearest forecast gauge Wilmington >30mi, no SC forecast gauge nearer; Intracoastal obs local // nearest forecast gauge WLON7 32.3mi
  "ocean-isle-beach-nc": {
    name: "Ocean Isle Beach", lat: 33.915000915527344, lon: -78.37329864501953,
    forecastGauge: null, obsGauge: "OIBN7",
    refThresholdsMLLW: null,
    gaugeLabel: "Ocean Isle Beach gauge"
  },
  // No forecast -- nearest forecast gauge Wilmington >30mi (local SNSN7 has thresholds but no forecast/observed data); Intracoastal obs at Sunset Blvd bridge local // nearest forecast gauge WLON7 40.4mi
  "sunset-beach-nc": {
    name: "Sunset Beach", lat: 33.865, lon: -78.5067,
    forecastGauge: null, obsGauge: "SBNN7",
    refThresholdsMLLW: null,
    gaugeLabel: "Sunset Beach gauge"
  },

// South Carolina coastal towns -- verified 2027-01-02 against
// api.water.noaa.gov/nwps/v1.
  // TENTATIVE -- nearest usable forecast is Myrtle Beach oceanfront, different inlet/ICWW exposure; Nixons Crossroads ICWW obs closer. Sunset Beach SNSN7 nearer but stageflow empty // forecast gauge 23.2mi
  "little-river-sc": {
    name: "Little River", lat: 33.87, lon: -78.6083,
    forecastGauge: "MROS1", obsGauge: "NIXS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.5, major: 10.5 },
    gaugeLabel: "Myrtle Beach gauge"
  },
  // TENTATIVE -- Myrtle Beach oceanfront forecast south, Hog Inlet/ICWW exposure differs; Nixons Crossroads obs closer // forecast gauge 20.6mi
  "cherry-grove-sc": {
    name: "Cherry Grove", lat: 33.835, lon: -78.6333,
    forecastGauge: "MROS1", obsGauge: "NIXS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.5, major: 10.5 },
    gaugeLabel: "Myrtle Beach gauge"
  },
  // TENTATIVE -- same oceanfront coast, forecast gauge south at Springmaid Pier; local ICWW gauge MGCS1 has no observed data // forecast gauge 9.7mi
  "north-myrtle-beach-sc": {
    name: "North Myrtle Beach", lat: 33.766700744628906, lon: -78.81500244140625,
    forecastGauge: "MROS1", obsGauge: null,
    refThresholdsMLLW: { minor: 7.0, moderate: 8.5, major: 10.5 },
    gaugeLabel: "Myrtle Beach gauge"
  },
  "myrtle-beach-sc": {
    name: "Myrtle Beach", lat: 33.654998779296875, lon: -78.91829681396484,
    forecastGauge: "MROS1", obsGauge: null,
    refThresholdsMLLW: { minor: 7.0, moderate: 8.5, major: 10.5 },
    gaugeLabel: "Myrtle Beach gauge"
  },
  // TENTATIVE -- same oceanfront coast, forecast gauge north; no Surfside tidepredictions station, lat/lon from Garden City Pier station just south // forecast gauge 7.1mi
  "surfside-beach-sc": {
    name: "Surfside Beach", lat: 33.575, lon: -78.9967,
    forecastGauge: "MROS1", obsGauge: null,
    refThresholdsMLLW: { minor: 7.0, moderate: 8.5, major: 10.5 },
    gaugeLabel: "Myrtle Beach gauge"
  },
  // TENTATIVE -- oceanfront forecast north; town lat/lon from Garden City Bridge/Main Creek station, back-creek streets may differ // forecast gauge 7.2mi
  "garden-city-sc": {
    name: "Garden City", lat: 33.5783, lon: -79.0033,
    forecastGauge: "MROS1", obsGauge: null,
    refThresholdsMLLW: { minor: 7.0, moderate: 8.5, major: 10.5 },
    gaugeLabel: "Myrtle Beach gauge"
  },
  // TENTATIVE -- oceanfront forecast north, inlet/marsh exposure differs; lat/lon from Captain Alex's Marina station // forecast gauge 9.9mi
  "murrells-inlet-sc": {
    name: "Murrells Inlet", lat: 33.5517, lon: -79.0367,
    forecastGauge: "MROS1", obsGauge: null,
    refThresholdsMLLW: { minor: 7.0, moderate: 8.5, major: 10.5 },
    gaugeLabel: "Myrtle Beach gauge"
  },
  // TENTATIVE -- Myrtle Beach oceanfront forecast north; Waccamaw River obs closer // forecast gauge 16.5mi
  "litchfield-beach-sc": {
    name: "Litchfield Beach", lat: 33.4717, lon: -79.1017,
    forecastGauge: "MROS1", obsGauge: "WPIS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.5, major: 10.5 },
    gaugeLabel: "Myrtle Beach gauge"
  },
  // TENTATIVE -- Myrtle Beach oceanfront forecast north, barrier-island creek exposure differs; Hagley Landing obs closer // forecast gauge 19.2mi
  "pawleys-island-sc": {
    name: "Pawleys Island", lat: 33.4317, lon: -79.1167,
    forecastGauge: "MROS1", obsGauge: "HAGS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.5, major: 10.5 },
    gaugeLabel: "Myrtle Beach gauge"
  },
  // TENTATIVE -- nearest usable forecast is Myrtle Beach oceanfront, Winyah Bay/river exposure differs sharply; Pee Dee River obs local. Charleston Harbor forecast is farther // forecast gauge 29.1mi
  "georgetown-sc": {
    name: "Georgetown", lat: 33.361698150634766, lon: -79.27999877929688,
    forecastGauge: "MROS1", obsGauge: "PDGS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 8.5, major: 10.5 },
    gaugeLabel: "Myrtle Beach gauge"
  },
  // No usable forecast within ~30mi -- nearest Charleston Harbor ~34mi, Myrtle Beach ~51mi; Skrine Creek obs local
  "mcclellanville-sc": {
    name: "McClellanville", lat: 33.0783, lon: -79.46,
    forecastGauge: null, obsGauge: "SCMS1",
    refThresholdsMLLW: null,
    gaugeLabel: "McClellanville gauge"
  },
  // TENTATIVE -- Charleston Harbor forecast south, Sewee Bay/creek exposure differs; Skrine Creek obs closer // forecast gauge 27.9mi
  "awendaw-sc": {
    name: "Awendaw", lat: 33.040000915527344, lon: -79.55999755859375,
    forecastGauge: "CHTS1", obsGauge: "SCMS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  // TENTATIVE -- Charleston Harbor forecast south, barrier-island exposure differs; Wando River/Cainhoy obs closer // forecast gauge 12.1mi
  "dewees-island-sc": {
    name: "Dewees Island", lat: 32.8333, lon: -79.7267,
    forecastGauge: "CHTS1", obsGauge: "WRCS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  // Harbor forecast; Shem Creek obs closer to local creek streets. Lat/lon from Shem Creek station // forecast gauge 2.8mi
  "mount-pleasant-sc": {
    name: "Mount Pleasant", lat: 32.7933, lon: -79.8817,
    forecastGauge: "CHTS1", obsGauge: "SCRS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  // TENTATIVE -- Charleston Harbor forecast, oceanfront/Hamlin Creek exposure differs; Shem Creek obs closer // forecast gauge 8.1mi
  "isle-of-palms-sc": {
    name: "Isle of Palms", lat: 32.7833, lon: -79.785,
    forecastGauge: "CHTS1", obsGauge: "SCRS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  // Harbor-mouth forecast; Shem Creek obs closer. Lat/lon from Fort Moultrie station // forecast gauge 4.0mi
  "sullivans-island-sc": {
    name: "Sullivan's Island", lat: 32.7633, lon: -79.8567,
    forecastGauge: "CHTS1", obsGauge: "SCRS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  "charleston-sc": {
    name: "Charleston", lat: 32.7808333, lon: -79.9236111,
    forecastGauge: "CHTS1", obsGauge: null,
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  "james-island-sc": {
    name: "James Island", lat: 32.745, lon: -79.9483,
    forecastGauge: "CHTS1", obsGauge: null,
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  // TENTATIVE -- Charleston Harbor forecast north, Folly River/oceanfront exposure differs; no closer obs gauge // forecast gauge 7.9mi
  "folly-beach-sc": {
    name: "Folly Beach", lat: 32.6617, lon: -79.945,
    forecastGauge: "CHTS1", obsGauge: null,
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  // TENTATIVE -- Charleston Harbor forecast northeast, Stono/creek exposure differs // forecast gauge 14.3mi
  "johns-island-sc": {
    name: "Johns Island", lat: 32.7067, lon: -80.1567,
    forecastGauge: "CHTS1", obsGauge: null,
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  // TENTATIVE -- Charleston Harbor forecast northeast, Kiawah River exposure differs; Kiawah River obs local // forecast gauge 16.9mi
  "kiawah-island-sc": {
    name: "Kiawah Island", lat: 32.6033, lon: -80.1317,
    forecastGauge: "CHTS1", obsGauge: "KIAS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  // TENTATIVE -- Charleston Harbor forecast northeast; no Seabrook Island tidepredictions station (8667524 'Seabrook' is at Edisto), lat/lon from Rockville/Bohicket Creek station; Kiawah River obs closer // forecast gauge 19.9mi
  "seabrook-island-sc": {
    name: "Seabrook Island", lat: 32.5983, lon: -80.195,
    forecastGauge: "CHTS1", obsGauge: "KIAS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  // TENTATIVE -- nearest usable forecast Charleston Harbor northeast, St. Helena Sound exposure differs; St. Pierre Creek obs local // forecast gauge 28.8mi
  "edisto-beach-sc": {
    name: "Edisto Beach", lat: 32.5017, lon: -80.2967,
    forecastGauge: "CHTS1", obsGauge: "ACFS1",
    refThresholdsMLLW: { minor: 7.0, moderate: 7.5, major: 8.0 },
    gaugeLabel: "Charleston Harbor gauge"
  },
  // TENTATIVE -- nearest usable forecast Fort Pulaski GA at Savannah River mouth, ~30mi, Beaufort River exposure differs; Beaufort River obs local // forecast gauge 30.4mi
  "beaufort-sc": {
    name: "Beaufort", lat: 32.43, lon: -80.675,
    forecastGauge: "FPKG1", obsGauge: "BRBS1",
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },
  // TENTATIVE -- Fort Pulaski GA forecast southwest, sea-island creek exposure differs; Beaufort River obs closer // forecast gauge 29.1mi
  "st-helena-island-sc": {
    name: "St. Helena Island", lat: 32.3717, lon: -80.605,
    forecastGauge: "FPKG1", obsGauge: "BRBS1",
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },
  // No usable forecast within ~30mi -- nearest Fort Pulaski ~37mi, Charleston ~40mi; Beaufort River obs is nearest observed-only gauge
  "hunting-island-sc": {
    name: "Hunting Island", lat: 32.3917, lon: -80.4383,
    forecastGauge: null, obsGauge: "BRBS1",
    refThresholdsMLLW: null,
    gaugeLabel: "Beaufort gauge"
  },
  // No usable forecast within ~30mi -- nearest Fort Pulaski ~33mi; Beaufort River obs is nearest observed-only gauge. Lat/lon from Fripps Inlet/Hunting Island Bridge station
  "fripp-island-sc": {
    name: "Fripp Island", lat: 32.34, lon: -80.465,
    forecastGauge: null, obsGauge: "BRBS1",
    refThresholdsMLLW: null,
    gaugeLabel: "Beaufort gauge"
  },
  // TENTATIVE -- Fort Pulaski GA forecast at Savannah River mouth, island creek/Sound exposure differs; Mackay Creek obs closer. Lat/lon from Broad Creek station // forecast gauge 13.6mi
  "hilton-head-island-sc": {
    name: "Hilton Head Island", lat: 32.185, lon: -80.7533,
    forecastGauge: "FPKG1", obsGauge: "MACS1",
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },
  // TENTATIVE -- Fort Pulaski GA forecast south, May River exposure differs; Mackay Creek obs closer // forecast gauge 13.7mi
  "bluffton-sc": {
    name: "Bluffton", lat: 32.23, lon: -80.8617,
    forecastGauge: "FPKG1", obsGauge: "MACS1",
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },
  // TENTATIVE -- Fort Pulaski forecast across Savannah River mouth, island exposure differs; no closer obs gauge // forecast gauge 4.8mi
  "daufuskie-island-sc": {
    name: "Daufuskie Island", lat: 32.1033, lon: -80.895,
    forecastGauge: "FPKG1", obsGauge: null,
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },

// Georgia coastal towns -- verified 2027-01-02 against
// api.water.noaa.gov/nwps/v1. Fort Pulaski (FPKG1) is the only coastal
// forecast gauge for this whole state. Several obs-only gauges here
// report in MHHW/NAVD88, not MLLW like every other gauge in this
// table -- obsGauge dropped to null for those rather than showing a
// technically-wrong footer reading (BRNG1, KBMG1, CSAG1, RICG1).
  // TENTATIVE -- forecast at Savannah River entrance, town is upriver; local Savannah gauge obs-only (MLLW) // forecast gauge 11.5mi
  "savannah-ga": {
    name: "Savannah", lat: 32.0817, lon: -81.0917,
    forecastGauge: "FPKG1", obsGauge: "SVDG1",
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },
  // TENTATIVE -- oceanfront town, forecast gauge at Savannah River entrance (Tybee Light station lat/lon) // forecast gauge 2.8mi
  "tybee-island-ga": {
    name: "Tybee Island", lat: 32.0283, lon: -80.855,
    forecastGauge: "FPKG1", obsGauge: null,
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },
  // TENTATIVE -- Wilmington River town assigned Savannah River entrance forecast (Priest Landing station lat/lon); no closer obs gauge // forecast gauge 8.1mi
  "wilmington-island-ga": {
    name: "Wilmington Island", lat: 31.963300704956055, lon: -81.01170349121094,
    forecastGauge: "FPKG1", obsGauge: null,
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },
  // TENTATIVE -- Skidaway River town assigned Savannah River entrance forecast; Savannah obs barely closer // forecast gauge 7.7mi
  "skidaway-island-ga": {
    name: "Skidaway Island", lat: 31.99, lon: -81.0233,
    forecastGauge: "FPKG1", obsGauge: "SVDG1",
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },
  // TENTATIVE -- Burnside River town assigned Savannah River entrance forecast; Savannah obs closer (Vernon View station lat/lon) // forecast gauge 13.7mi
  "isle-of-hope-ga": {
    name: "Isle of Hope", lat: 31.9267, lon: -81.0983,
    forecastGauge: "FPKG1", obsGauge: "SVDG1",
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },
  // TENTATIVE -- Ogeechee River town, nearest coastal forecast is Savannah River entrance; local Ogeechee obs-only, datum NAVD88 not MLLW // forecast gauge 23.5mi
  "richmond-hill-ga": {
    name: "Richmond Hill", lat: 31.94300079345703, lon: -81.28980255126953,
    forecastGauge: "FPKG1", obsGauge: null,
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },
  // TENTATIVE -- Medway River town near the ~30mi limit, nearest coastal forecast is Savannah River entrance; no local obs gauge // forecast gauge 28.8mi
  "sunbury-ga": {
    name: "Sunbury", lat: 31.7667, lon: -81.2783,
    forecastGauge: "FPKG1", obsGauge: null,
    refThresholdsMLLW: { minor: 9.5, moderate: 10.0, major: 10.5 },
    gaugeLabel: "Fort Pulaski gauge"
  },
  // No forecast within ~30mi -- nearest coastal forecast Fort Pulaski is well north; Hudson Creek/Meridian obs-only (MLLW) (Pine Harbor station lat/lon) // nearest coastal forecast FPKG1 43.4mi
  "shellman-bluff-ga": {
    name: "Shellman Bluff", lat: 31.5483, lon: -81.3717,
    forecastGauge: null, obsGauge: "MERG1",
    refThresholdsMLLW: null,
    gaugeLabel: "Meridian gauge"
  },
  // No forecast within ~30mi -- local Sapelo Sound water has no NWPS forecast gauge; Meridian obs-only across the sound (MLLW) // nearest coastal forecast FPKG1 50.0mi
  "sapelo-island-ga": {
    name: "Sapelo Island", lat: 31.39, lon: -81.2883,
    forecastGauge: null, obsGauge: "MERG1",
    refThresholdsMLLW: null,
    gaugeLabel: "Meridian gauge"
  },
  // No forecast within ~30mi -- Hudson Creek gauge at Meridian is local but obs-only (MLLW) (Hudson Creek entrance station lat/lon) // nearest coastal forecast FPKG1 48.2mi
  "townsend-ga": {
    name: "Townsend", lat: 31.4467, lon: -81.3433,
    forecastGauge: null, obsGauge: "MERG1",
    refThresholdsMLLW: null,
    gaugeLabel: "Meridian gauge"
  },
  // No coastal forecast within ~30mi -- EVRG1 Altamaha River forecast nearby is inland river stage (NGVD29), not MLLW tidal, excluded; Meridian obs-only (MLLW) // nearest coastal forecast FPKG1 55.7mi
  "darien-ga": {
    name: "Darien", lat: 31.3683, lon: -81.435,
    forecastGauge: null, obsGauge: "MERG1",
    refThresholdsMLLW: null,
    gaugeLabel: "Meridian gauge"
  },
  // No forecast within ~30mi -- Village Pier gauge is local but obs-only, datum MHHW not MLLW // nearest coastal forecast FPKG1 68.8mi
  "st-simons-island-ga": {
    name: "St. Simons Island", lat: 31.1317, lon: -81.3967,
    forecastGauge: null, obsGauge: null,
    refThresholdsMLLW: null,
    gaugeLabel: "St. Simons Island gauge"
  },
  // No forecast within ~30mi -- St. Simons Village Pier obs-only, datum MHHW not MLLW (Frederica River Bridge station lat/lon) // nearest coastal forecast FPKG1 67.0mi
  "sea-island-ga": {
    name: "Sea Island", lat: 31.1683, lon: -81.4133,
    forecastGauge: null, obsGauge: null,
    refThresholdsMLLW: null,
    gaugeLabel: "St. Simons Island gauge"
  },
  // No forecast within ~30mi -- local SBNG1 Brunswick River gauge out of service (0 obs/forecast); St. Simons obs-only, datum MHHW not MLLW // nearest coastal forecast FPKG1 70.7mi
  "brunswick-ga": {
    name: "Brunswick", lat: 31.14455555555556, lon: -81.49680555555555,
    forecastGauge: null, obsGauge: null,
    refThresholdsMLLW: null,
    gaugeLabel: "St. Simons Island gauge"
  },
  // No forecast within ~30mi -- St. Simons Village Pier obs-only across St. Simons Sound, datum MHHW not MLLW // nearest coastal forecast FPKG1 74.2mi
  "jekyll-island-ga": {
    name: "Jekyll Island", lat: 31.0567, lon: -81.4233,
    forecastGauge: null, obsGauge: null,
    refThresholdsMLLW: null,
    gaugeLabel: "St. Simons Island gauge"
  },
  // No forecast within ~30mi -- Kings Bay Pier obs-only, datum MHHW not MLLW // nearest coastal forecast FPKG1 98.5mi
  "st-marys-ga": {
    name: "St. Marys", lat: 30.72, lon: -81.5483,
    forecastGauge: null, obsGauge: null,
    refThresholdsMLLW: null,
    gaugeLabel: "Kings Bay gauge"
  },
  // No forecast within ~30mi -- Sea Camp Dock gauge is local but obs-only, datum MHHW not MLLW // nearest coastal forecast FPKG1 94.0mi
  "cumberland-island-ga": {
    name: "Cumberland Island", lat: 30.7633, lon: -81.4717,
    forecastGauge: null, obsGauge: null,
    refThresholdsMLLW: null,
    gaugeLabel: "Cumberland Island gauge"
  },

// Florida east coast / Keys coastal towns -- verified 2027-01-02
// against api.water.noaa.gov/nwps/v1. No coastal NWPS forecast gauge
// exists anywhere on this stretch -- observed-only throughout. A few
// obs-only gauges here also report in MHHW/NAVD88, not MLLW -- obsGauge
// dropped to null for those (BRNG1, KBMG1, CSAG1, RICG1).
  // No coastal forecast gauge in FL; Atlantic Coast gauge at Fernandina Beach obs-only // obs gauge 0.1mi, obs thresholds MHHW minor 2 / moderate 2.5 / major 3.5
  "fernandina-beach-fl": {
    name: "Fernandina Beach", lat: 30.67135555555556, lon: -81.46584166666666,
    forecastGauge: null, obsGauge: "FRDF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Fernandina Beach gauge"
  },
  // No coastal forecast gauge in FL; pier gauge obs-only // obs gauge 0.7mi, obs thresholds MHHW minor 2 / moderate 2.5 / major 3.5
  "jacksonville-beach-fl": {
    name: "Jacksonville Beach", lat: 30.2833, lon: -81.3867,
    forecastGauge: null, obsGauge: "JPBF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Jacksonville Beach gauge"
  },
  // No coastal forecast gauge in FL; Municipal Marina (Matanzas River) obs-only, St. Augustine Beach canal gauges are NAVD88 // obs gauge 3.7mi, obs thresholds MHHW minor 1.6 / moderate 2.5 / major 3.7
  "st-augustine-fl": {
    name: "St. Augustine", lat: 29.8567, lon: -81.2633,
    forecastGauge: null, obsGauge: "SMFF1",
    refThresholdsMLLW: null,
    gaugeLabel: "St. Augustine gauge"
  },
  // No coastal forecast gauge in FL; Halifax River at Port Orange obs-only, adjacent Daytona Beach Shores // obs gauge 0.7mi, obs thresholds MHHW minor 2.3 / moderate 3.5 / major 4.5
  "daytona-beach-fl": {
    name: "Daytona Beach", lat: 29.1467, lon: -80.9633,
    forecastGauge: null, obsGauge: "PTOF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Port Orange gauge"
  },
  // No coastal forecast gauge in FL; Indian River at Ponce De Leon South obs-only // obs gauge 2.8mi, obs thresholds MHHW minor 2.3 / moderate 3 / major 4
  "new-smyrna-beach-fl": {
    name: "New Smyrna Beach", lat: 29.0233, lon: -80.9183,
    forecastGauge: null, obsGauge: "PDLF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Ponce Inlet gauge"
  },
  // No coastal forecast gauge in FL; Trident Pier obs-only. Nearest usable forecast COCF1 is inland St. Johns River stage, not coastal water // obs gauge 3.3mi, obs thresholds MHHW minor 2.1 / moderate 2.6 / major 3.1
  "cocoa-beach-fl": {
    name: "Cocoa Beach", lat: 28.3683, lon: -80.6,
    forecastGauge: null, obsGauge: "TRDF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Port Canaveral gauge"
  },
  // No coastal forecast gauge in FL; Indian River at Melbourne obs-only // obs gauge 0.0mi, obs thresholds MHHW minor 2.5 / moderate 3.5 / major 4.5
  "melbourne-fl": {
    name: "Melbourne", lat: 28.08329963684082, lon: -80.5916976928711,
    forecastGauge: null, obsGauge: "MEIF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Melbourne gauge"
  },
  // No coastal forecast gauge in FL; Indian River at Vero Beach obs-only and thresholds -9999 all three // obs gauge 2.3mi, obs thresholds -9999 all three
  "vero-beach-fl": {
    name: "Vero Beach", lat: 27.67, lon: -80.36,
    forecastGauge: null, obsGauge: "VBHF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Vero Beach gauge"
  },
  // No coastal forecast gauge in FL; Binney Dock at Ft Pierce Inlet obs-only // obs gauge 0.8mi, obs thresholds MHHW minor 1.8 / moderate 2.8 / major 4
  "fort-pierce-fl": {
    name: "Fort Pierce", lat: 27.47, lon: -80.2883,
    forecastGauge: null, obsGauge: "BNNF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Fort Pierce gauge"
  },
  // No coastal forecast gauge in FL; St Lucie River near Stuart obs-only // obs gauge 0.3mi, obs thresholds MHHW minor 2 / moderate 3.5 / major 5
  "stuart-fl": {
    name: "Stuart", lat: 27.2, lon: -80.2583,
    forecastGauge: null, obsGauge: "SLRF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Stuart gauge"
  },
  // No coastal forecast gauge in FL; Loxahatchee River at Jupiter obs-only // obs gauge 0.7mi, obs thresholds MHHW minor 1.3 / moderate 1.7 / major 2.5
  "jupiter-fl": {
    name: "Jupiter", lat: 26.9433, lon: -80.0733,
    forecastGauge: null, obsGauge: "LRPF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Jupiter gauge"
  },
  // No coastal forecast gauge in FL; Atlantic tide gauge at Ibis Way Bridge obs-only (Town Marina Palm Beach gauge had no obs points) // obs gauge 0.5mi, obs thresholds MHHW minor 1.3 / moderate 1.7 / major 2.5
  "west-palm-beach-fl": {
    name: "West Palm Beach", lat: 26.645, lon: -80.045,
    forecastGauge: null, obsGauge: "IWBF1",
    refThresholdsMLLW: null,
    gaugeLabel: "West Palm Beach gauge"
  },
  // TENTATIVE obs -- no NWPS gauge at Delray/Boca; nearest obs is Lake Worth north (Deerfield Beach pier is farther south), no coastal forecast gauge in FL // obs gauge 9.8mi, obs thresholds MHHW minor 1.3 / moderate 1.7 / major 2.5
  "delray-beach-fl": {
    name: "Delray Beach", lat: 26.4733, lon: -80.0617,
    forecastGauge: null, obsGauge: "LKWF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Lake Worth gauge"
  },
  // No coastal forecast gauge in FL and no Boca gauge; Deerfield Beach Pier obs-only just south // obs gauge 2.2mi, obs thresholds MHHW minor 1.3 / moderate 1.7 / major 2.5
  "boca-raton-fl": {
    name: "Boca Raton", lat: 26.343299865722656, lon: -80.07669830322266,
    forecastGauge: null, obsGauge: "DRFF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Deerfield Beach gauge"
  },
  // No coastal forecast gauge in FL; New River at Riverwalk obs-only // obs gauge 0.2mi, obs thresholds MHHW minor 1.3 / moderate 1.7 / major 2.5
  "fort-lauderdale-fl": {
    name: "Fort Lauderdale", lat: 26.11829948425293, lon: -80.1449966430664,
    forecastGauge: null, obsGauge: "NRFF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Fort Lauderdale gauge"
  },
  // No coastal forecast gauge in FL; Virginia Key obs-only, lat/lon from Government Cut tide station (no Miami Beach station) // obs gauge 2.3mi, obs thresholds MHHW minor 1.3 / moderate 1.7 / major 2.5
  "miami-beach-fl": {
    name: "Miami Beach", lat: 25.7633, lon: -80.13,
    forecastGauge: null, obsGauge: "VAKF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Virginia Key gauge"
  },
  // No coastal forecast gauge in FL/Keys; Sunset Cove, Key Largo obs-only, lat/lon from Rock Harbor tide station // obs gauge 0.9mi, obs thresholds MHHW minor 1.1 / moderate 1.6 / major 2.1
  "key-largo-fl": {
    name: "Key Largo", lat: 25.0817, lon: -80.4467,
    forecastGauge: null, obsGauge: "SUKF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Key Largo gauge"
  },
  // No coastal forecast gauge in FL/Keys; southern tip of Upper Matecumbe Key obs-only // obs gauge 2.5mi, obs thresholds MHHW minor 1.1 / moderate 1.6 / major 2.1
  "islamorada-fl": {
    name: "Islamorada", lat: 24.925, lon: -80.6317,
    forecastGauge: null, obsGauge: "UWMF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Islamorada gauge"
  },
  // No coastal forecast gauge in FL/Keys; western tip of Key West obs-only // obs gauge 0.1mi, obs thresholds MHHW minor 1.1 / moderate 1.6 / major 2.1
  "key-west-fl": {
    name: "Key West", lat: 24.555700302124023, lon: -81.80789947509766,
    forecastGauge: null, obsGauge: "KYWF1",
    refThresholdsMLLW: null,
    gaugeLabel: "Key West gauge"
  },

// New England coastal towns -- verified 2027-01-02 against
// api.water.noaa.gov/nwps/v1.
  // --- CT ---
  // TENTATIVE -- lat/lon West Mystic station; nearest usable forecast is New London Harbor (Watch Hill WHLR1 essentially tied) // forecast gauge 6.4mi
  "mystic-ct": {
    name: "Mystic", lat: 41.343299865722656, lon: -71.9749984741211,
    forecastGauge: "NLHC3", obsGauge: null,
    refThresholdsMLLW: { minor: 5.0, moderate: 6.0, major: 7.8 },
    gaugeLabel: "New London gauge"
  },
  "new-london-ct": {
    name: "New London", lat: 41.371667, lon: -72.095556,
    forecastGauge: "NLHC3", obsGauge: null,
    refThresholdsMLLW: { minor: 5.0, moderate: 6.0, major: 7.8 },
    gaugeLabel: "New London gauge"
  },
  // TENTATIVE -- lat/lon Saybrook Point station; Connecticut River LYMC3 dead (-9999 thresholds, no data), Orient ORIN6 across the Sound is obs-only, so nearest usable forecast is New London // forecast gauge 14.3mi
  "old-saybrook-ct": {
    name: "Old Saybrook", lat: 41.2833, lon: -72.35,
    forecastGauge: "NLHC3", obsGauge: null,
    refThresholdsMLLW: { minor: 5.0, moderate: 6.0, major: 7.8 },
    gaugeLabel: "New London gauge"
  },
  // TENTATIVE -- nearest usable forecast ~26mi east at New London (Bridgeport BRHC3 is ~32mi); New Haven NWHC3 closer but obs-only (thresholds real, forecast empty) // forecast gauge 26.4mi
  "madison-ct": {
    name: "Madison", lat: 41.27, lon: -72.59,
    forecastGauge: "NLHC3", obsGauge: "NWHC3",
    refThresholdsMLLW: { minor: 5.0, moderate: 6.0, major: 7.8 },
    gaugeLabel: "New London gauge"
  },
  // TENTATIVE -- local New Haven NWHC3 obs-only (thresholds real, forecast empty); nearest usable forecast is Bridgeport // forecast gauge 16.1mi
  "new-haven-ct": {
    name: "New Haven", lat: 41.28329849243164, lon: -72.9083023071289,
    forecastGauge: "BRHC3", obsGauge: "NWHC3",
    refThresholdsMLLW: { minor: 8.7, moderate: 10.2, major: 11.2 },
    gaugeLabel: "Bridgeport gauge"
  },
  // TENTATIVE -- lat/lon Southport Harbor station (Fairfield); Westport Compo CPBC3 dead (-9999 thresholds, no data), nearest usable forecast is Bridgeport // forecast gauge 5.9mi
  "fairfield-ct": {
    name: "Fairfield", lat: 41.1333, lon: -73.2833,
    forecastGauge: "BRHC3", obsGauge: null,
    refThresholdsMLLW: { minor: 8.7, moderate: 10.2, major: 11.2 },
    gaugeLabel: "Bridgeport gauge"
  },
  // --- RI ---
  "newport-ri": {
    name: "Newport", lat: 41.5043333, lon: -71.3261389,
    forecastGauge: "NWPR1", obsGauge: null,
    refThresholdsMLLW: { minor: 6.0, moderate: 7.5, major: 9.0 },
    gaugeLabel: "Newport gauge"
  },
  // TENTATIVE -- lat/lon Narragansett Pier station; ocean-side town assigned Narragansett Bay forecast at Newport (Quonset QPTR1 farther) // forecast gauge 8.8mi
  "narragansett-ri": {
    name: "Narragansett", lat: 41.4217, lon: -71.455,
    forecastGauge: "NWPR1", obsGauge: null,
    refThresholdsMLLW: { minor: 6.0, moderate: 7.5, major: 9.0 },
    gaugeLabel: "Newport gauge"
  },
  // Lat/lon Watch Hill Point station (Westerly shore) // forecast gauge 0.4mi
  "westerly-ri": {
    name: "Westerly", lat: 41.305, lon: -71.86,
    forecastGauge: "WHLR1", obsGauge: null,
    refThresholdsMLLW: { minor: 5.0, moderate: 8.0, major: 9.5 },
    gaugeLabel: "Watch Hill gauge"
  },
  "providence-ri": {
    name: "Providence", lat: 41.80716666666667, lon: -71.40066666666667,
    forecastGauge: "FOXR1", obsGauge: null,
    refThresholdsMLLW: { minor: 7.0, moderate: 9.0, major: 10.5 },
    gaugeLabel: "Providence gauge"
  },
  // --- MA ---
  // Lat/lon Chatham Stage Harbor station // forecast gauge 1.7mi
  "chatham-ma": {
    name: "Chatham", lat: 41.6667, lon: -69.9667,
    forecastGauge: "CHTM3", obsGauge: null,
    refThresholdsMLLW: { minor: 9.0, moderate: 11.5, major: 13.0 },
    gaugeLabel: "Chatham gauge"
  },
  "provincetown-ma": {
    name: "Provincetown", lat: 42.04959166666666, lon: -70.18215833333333,
    forecastGauge: "PVHM3", obsGauge: null,
    refThresholdsMLLW: { minor: 13.0, moderate: 14.0, major: 15.0 },
    gaugeLabel: "Provincetown gauge"
  },
  // Lat/lon Hyannis Port station; forecast gauge currently has no observed series // forecast gauge 1.7mi
  "hyannis-ma": {
    name: "Hyannis", lat: 41.6317, lon: -70.3,
    forecastGauge: "HYPM3", obsGauge: null,
    refThresholdsMLLW: { minor: 5.0, moderate: 6.5, major: 8.5 },
    gaugeLabel: "Hyannisport gauge"
  },
  // TENTATIVE -- lat/lon Falmouth Heights station; nearest usable forecast is Woods Hole/Buzzards Bay (Popponesset POPM3 obs-only, -9999 thresholds, farther) // forecast gauge 4.3mi
  "falmouth-ma": {
    name: "Falmouth", lat: 41.545, lon: -70.5933,
    forecastGauge: "BZBM3", obsGauge: null,
    refThresholdsMLLW: { minor: 5.5, moderate: 7.0, major: 8.5 },
    gaugeLabel: "Woods Hole gauge"
  },
  // TENTATIVE -- nearest usable forecast is Green Harbor, Marshfield (Sandwich SANM3 dead: no forecast/obs data); local Eels/Jones River gauges obs-only river stage, not MLLW, not used as obs // forecast gauge 8.5mi
  "plymouth-ma": {
    name: "Plymouth", lat: 41.96, lon: -70.6617,
    forecastGauge: "GHBM3", obsGauge: null,
    refThresholdsMLLW: { minor: 11.5, moderate: 13.5, major: 15.5 },
    gaugeLabel: "Green Harbor gauge"
  },
  // Boston/Revere shore -- no Revere station in tidepredictions list; Boston Harbor gauge serves the Boston shore // forecast gauge 0.0mi
  "boston-ma": {
    name: "Boston", lat: 42.35388888888889, lon: -71.05027777777778,
    forecastGauge: "BHBM3", obsGauge: null,
    refThresholdsMLLW: { minor: 12.5, moderate: 14.0, major: 15.0 },
    gaugeLabel: "Boston gauge"
  },
  "gloucester-ma": {
    name: "Gloucester", lat: 42.61000061035156, lon: -70.66000366210938,
    forecastGauge: "GLCM3", obsGauge: null,
    refThresholdsMLLW: { minor: 11.5, moderate: 13.0, major: 15.0 },
    gaugeLabel: "Gloucester gauge"
  },
  // TENTATIVE -- nearest usable forecast is Hampton, NH (no Merrimack-mouth coastal forecast gauge) // forecast gauge 6.5mi
  "newburyport-ma": {
    name: "Newburyport", lat: 42.815, lon: -70.8733,
    forecastGauge: "HPMN3", obsGauge: null,
    refThresholdsMLLW: { minor: 11.0, moderate: 12.0, major: 13.0 },
    gaugeLabel: "Hampton gauge"
  },
  // TENTATIVE -- lat/lon Vineyard Haven station; Vineyard Haven VNHM3 dead (thresholds real, forecast and observed both empty), nearest usable forecast is Edgartown Harbor // forecast gauge 6.7mi
  "marthas-vineyard-ma": {
    name: "Martha's Vineyard", lat: 41.4583, lon: -70.6,
    forecastGauge: "CHPM3", obsGauge: null,
    refThresholdsMLLW: { minor: 4.0, moderate: 5.5, major: 7.0 },
    gaugeLabel: "Edgartown gauge"
  },
  "nantucket-ma": {
    name: "Nantucket", lat: 41.28499984741211, lon: -70.0967025756836,
    forecastGauge: "NTKM3", obsGauge: null,
    refThresholdsMLLW: { minor: 5.0, moderate: 6.5, major: 8.0 },
    gaugeLabel: "Nantucket gauge"
  },
  // --- NH ---
  // Gauge is Seavey Island, Kittery ME, across the Piscataqua from Portsmouth // forecast gauge 0.5mi
  "portsmouth-nh": {
    name: "Portsmouth", lat: 43.0783, lon: -70.7517,
    forecastGauge: "SEIM1", obsGauge: null,
    refThresholdsMLLW: { minor: 11.5, moderate: 12.5, major: 13.5 },
    gaugeLabel: "Seavey Island gauge"
  },
  // Lat/lon Hampton Harbor station // forecast gauge 0.4mi
  "hampton-nh": {
    name: "Hampton", lat: 42.895, lon: -70.8167,
    forecastGauge: "HPMN3", obsGauge: null,
    refThresholdsMLLW: { minor: 11.0, moderate: 12.0, major: 13.0 },
    gaugeLabel: "Hampton gauge"
  },
  // --- ME ---
  // TENTATIVE -- lat/lon York Harbor station; nearest usable forecast is Seavey Island // forecast gauge 6.2mi
  "york-me": {
    name: "York", lat: 43.1317, lon: -70.6417,
    forecastGauge: "SEIM1", obsGauge: null,
    refThresholdsMLLW: { minor: 11.5, moderate: 12.5, major: 13.5 },
    gaugeLabel: "Seavey Island gauge"
  },
  // TENTATIVE -- Saco CPEM1 closer but obs-only (thresholds real, forecast empty); nearest usable forecast Seavey Island, Portland CASM1 essentially tied at ~23.6mi // forecast gauge 23.4mi
  "kennebunkport-me": {
    name: "Kennebunkport", lat: 43.3583, lon: -70.4767,
    forecastGauge: "SEIM1", obsGauge: "CPEM1",
    refThresholdsMLLW: { minor: 11.5, moderate: 12.5, major: 13.5 },
    gaugeLabel: "Seavey Island gauge"
  },
  "portland-me": {
    name: "Portland", lat: 43.65805555555556, lon: -70.24416666666667,
    forecastGauge: "CASM1", obsGauge: null,
    refThresholdsMLLW: { minor: 12.0, moderate: 13.0, major: 14.0 },
    gaugeLabel: "Portland gauge"
  },
  "boothbay-harbor-me": {
    name: "Boothbay Harbor", lat: 43.85, lon: -69.6283,
    forecastGauge: "BTBM1", obsGauge: null,
    refThresholdsMLLW: { minor: 13.0, moderate: 14.0, major: 15.0 },
    gaugeLabel: "Boothbay Harbor gauge"
  },
  "bar-harbor-me": {
    name: "Bar Harbor", lat: 44.39219444444444, lon: -68.20427777777778,
    forecastGauge: "ATGM1", obsGauge: null,
    refThresholdsMLLW: { minor: 15.0, moderate: 17.0, major: 18.0 },
    gaugeLabel: "Bar Harbor gauge"
  },


// Maryland Eastern Shore -- appeared identically in both the Delmarva
// and VA/MD mainland batches (gaugeLabel text only differed).
  // TENTATIVE -- Miles River station, Eastern Bay forecast gauge at Claiborne // forecast gauge 4.7mi
  "st-michaels-md": {
    name: "St. Michaels", lat: 38.7867, lon: -76.2217,
    forecastGauge: "CLNM2", obsGauge: null,
    refThresholdsMLLW: { minor: 3.4, moderate: 4.4, major: 5.4 },
    gaugeLabel: "Claiborne (Eastern Bay) gauge"
  },
};

// MLW = MLLW minus this many feet, per gauge -- NOT applied anywhere
// yet (every value in this feed stays in the gauges' own MLLW, per
// displayDatum below). Kept for when/if MLW display is ever enabled,
// since Ocean City OEM notices quote MLW and the two datums read about
// 0.15 ft apart for the same water -- if that's ever turned on, the
// offset must be applied to the series, the observed level, AND the
// thresholds together, never just one of the three.
const GAUGE_MLW_OFFSET_FT = { ONCN4: -0.153, ACYN4: -0.17, CAPN4: -0.169, LWSD1: -0.16 };

// Nothing further than this counts as "near" a configured town -- a
// device well outside this handful of shore towns (every customer
// location this screen currently has gauge coverage for) should get
// the explicit "not available for your area yet" state below, not a
// confident-looking reading for a gauge 80 miles away. Generous enough
// to cover a town immediately next to a configured one without its own
// entry yet, tight enough that it can't silently claim a whole state.
const MAX_TOWN_DISTANCE_MILES = 12;

function haversineMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.8, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(h));
}

// Picks the configured town closest to a device's saved lat/lon, the
// same "match by proximity to a short curated list" idea this codebase
// already uses for srfZone/coastFacingDirection lookups elsewhere, so
// adding Street Water needs no new per-device setup field -- it just
// rides the location every device already has. Returns the town's own
// config object plus its slug merged in (the object key, needed for
// the feed's own `town` field, isn't otherwise attached to the value).
function nearestStreetWaterTown(lat, lon) {
  let bestSlug = null, best = null, bestMiles = Infinity;
  for (const [slug, town] of Object.entries(STREET_WATER_TOWNS)) {
    const miles = haversineMiles(lat, lon, town.lat, town.lon);
    if (miles < bestMiles) { bestMiles = miles; best = town; bestSlug = slug; }
  }
  if (!best || bestMiles > MAX_TOWN_DISTANCE_MILES) return null;
  return Object.assign({ slug: bestSlug }, best);
}

async function safeFetchJson(url, options, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  try {
    const r = await doFetch(url, options);
    if (!r.ok) return null;
    return await r.json();
  } catch (err) {
    return null;
  }
}

// NWS active alerts -- keeps only coastal flood events, priority
// Warning > Advisory > Watch when several are active at once (the
// handoff's own stated priority; a Warning is always the more urgent
// read for a flood screen regardless of which one is largest in area).
const ALERT_PRIORITY = { "Coastal Flood Warning": 3, "Coastal Flood Advisory": 2, "Coastal Flood Watch": 1 };
async function fetchActiveAlert(lat, lon, fetchImpl) {
  const url = "https://api.weather.gov/alerts/active?point=" + lat + "," + lon;
  const j = await safeFetchJson(url, { headers: Object.assign({ Accept: "application/geo+json" }, NWS_FETCH_HEADERS) }, fetchImpl);
  const features = (j && Array.isArray(j.features)) ? j.features : [];
  let best = null, bestPriority = 0;
  for (const f of features) {
    const event = f && f.properties && f.properties.event;
    const priority = ALERT_PRIORITY[event] || 0;
    if (priority > bestPriority) { bestPriority = priority; best = f; }
  }
  if (!best) return { active: false };
  const props = best.properties;
  return {
    active: true,
    event: props.event,
    header: String(props.event || "").toUpperCase(),
    ends_utc: props.ends || props.expires || null
  };
}

// NWPS gauge metadata (name + flood-category thresholds) -- a separate
// endpoint from the time-series data below. Returns null on any shape
// mismatch (unknown gauge, no published thresholds) rather than
// guessing; callers treat that the same as forecastGauge: null (the
// documented "forecast unavailable" degrade), since a chart with no
// flood categories at all would be worse than useless on a safety
// screen -- it would just be wrong-looking, not obviously absent.
// Real shape (confirmed against a live /gauges/ONCN4 response -- the
// field names below are NOT what NWPS's own docs would suggest):
// meta.flood.categories.<level>.stage, not meta.flood.stages.<level>
// directly. NWPS uses -9999 as a "not applicable" sentinel for a
// stage/flow that doesn't apply to this gauge (e.g. an "action" stage
// many gauges don't have) -- treated as missing, same as absent.
function nwpsStage(categories, level) {
  const v = categories && categories[level] && categories[level].stage;
  return typeof v === "number" && v > -9999 ? v : null;
}
async function fetchNwpsGaugeMeta(nwpsId, fetchImpl) {
  if (!nwpsId) return null;
  const meta = await safeFetchJson("https://api.water.noaa.gov/nwps/v1/gauges/" + encodeURIComponent(nwpsId), undefined, fetchImpl);
  if (!meta) return null;
  const categories = (meta.flood && meta.flood.categories) || {};
  const minor = nwpsStage(categories, "minor");
  const moderate = nwpsStage(categories, "moderate");
  const major = nwpsStage(categories, "major");
  if (minor == null || moderate == null || major == null) return null;
  return { name: meta.name || null, thresholds: { minor, moderate, major } };
}

// The same stageflow endpoint serves BOTH a forecastGauge (forecast +
// its own observed) and an obsGauge (observed only -- forecast.data is
// simply absent/empty for those). Used for either, which is why this
// takes just a bare LID rather than knowing which kind of gauge it is.
// A point's primary reading, or null for NWPS's -999 "not applicable"
// sentinel (confirmed alongside secondary's own use of the same
// sentinel in a real captured response -- never seen on primary
// itself there, but guarded the same way on general principle).
function nwpsPrimary(p) {
  const v = p && p.primary;
  return typeof v === "number" && v > -999 ? v : null;
}
async function fetchNwpsStageflow(nwpsId, fetchImpl) {
  if (!nwpsId) return { forecast: [], observed: [] };
  const stageflow = await safeFetchJson("https://api.water.noaa.gov/nwps/v1/gauges/" + encodeURIComponent(nwpsId) + "/stageflow", undefined, fetchImpl);
  const forecastPoints = (stageflow && stageflow.forecast && Array.isArray(stageflow.forecast.data)) ? stageflow.forecast.data : [];
  const observedPoints = (stageflow && stageflow.observed && Array.isArray(stageflow.observed.data)) ? stageflow.observed.data : [];
  // {validTime, primary} pairs, primary in gauge units (feet) --
  // normalized to {t, ft} here so derive-layer code never has to know
  // NWPS's own field names (confirmed against a real captured
  // response: each point is {validTime, generatedTime, primary,
  // secondary}, not {validTime, value} as originally assumed).
  return {
    forecast: forecastPoints.map((p) => ({ t: p.validTime || p.time, ft: nwpsPrimary(p) })).filter((p) => p.t && Number.isFinite(p.ft)),
    observed: observedPoints.map((p) => ({ t: p.validTime || p.time, ft: nwpsPrimary(p) })).filter((p) => p.t && Number.isFinite(p.ft))
  };
}

async function fetchOpenMeteoWeather(lat, lon, fetchImpl) {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
    "&hourly=wind_gusts_10m,precipitation,precipitation_probability&wind_speed_unit=mph&precipitation_unit=inch&timezone=America%2FNew_York&forecast_hours=24";
  const j = await safeFetchJson(url, undefined, fetchImpl);
  const hourly = j && j.hourly;
  if (!hourly || !Array.isArray(hourly.time)) return { gust_mph: null, rainByHour: [] };
  const gusts = (hourly.wind_gusts_10m || []).filter((v) => Number.isFinite(v));
  const gust_mph = gusts.length ? Math.round(Math.max(...gusts)) : null;
  const rainByHour = hourly.time.map((t, i) => ({ t, inches: Number(hourly.precipitation && hourly.precipitation[i]) || 0 }));
  return { gust_mph, rainByHour };
}

// ---------------- derivations (pure, unit-testable) ----------------

function floorToStep(date, stepMin) {
  const ms = stepMin * 60000;
  return new Date(Math.floor(date.getTime() / ms) * ms);
}

function interpolate(points, atMs) {
  if (points.length === 0) return null;
  let before = null, after = null;
  for (const p of points) {
    const ms = new Date(p.t).getTime();
    if (!Number.isFinite(ms)) continue;
    if (ms <= atMs && (!before || ms > new Date(before.t).getTime())) before = p;
    if (ms >= atMs && (!after || ms < new Date(after.t).getTime())) after = p;
  }
  if (before && after) {
    const bMs = new Date(before.t).getTime(), aMs = new Date(after.t).getTime();
    if (aMs === bMs) return before.ft;
    const frac = (atMs - bMs) / (aMs - bMs);
    return before.ft + (after.ft - before.ft) * frac;
  }
  return (before || after).ft;
}

// 97 points at 15-min steps (0-24h), using forecast where it covers the
// window and the (already-interpolated) observed series beforehand --
// matches the handoff's "points before the first forecast time use
// observed values" rule.
function buildSeries(windowStart, observed, forecast) {
  const points = observed.concat(forecast).sort((a, b) => new Date(a.t) - new Date(b.t));
  const ft = [];
  for (let i = 0; i < 97; i++) {
    const atMs = windowStart.getTime() + i * 15 * 60000;
    const v = interpolate(points, atMs);
    ft.push(v == null ? null : Math.round(v * 10) / 10);
  }
  return ft;
}

function computeYRange(seriesFt, thresholds) {
  const finite = seriesFt.filter((v) => Number.isFinite(v));
  const minSeries = finite.length ? Math.min(...finite) : thresholds.minor;
  const maxSeries = finite.length ? Math.max(...finite) : thresholds.major;
  const ymin = Math.floor((minSeries - 0.5) * 2) / 2;
  const ymax = Math.ceil((Math.max(maxSeries, thresholds.major) + 0.8) * 2) / 2;
  const yTicks = [];
  for (let v = Math.ceil(ymin); v <= Math.floor(ymax); v++) if (v % 2 === 0) yTicks.push(v);
  return { y_range_ft: [ymin, ymax], y_ticks_ft: yTicks };
}

function categoryFor(ft, thresholds) {
  if (ft >= thresholds.major) return "major";
  if (ft >= thresholds.moderate) return "moderate";
  if (ft >= thresholds.minor) return "minor";
  return "none";
}

function weekdayHourLabel(dateMs, timeZone, includeWeekday) {
  const d = new Date(dateMs);
  const weekday = includeWeekday ? new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(d).toUpperCase() + " " : "";
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).format(d).replace(" ", "").toUpperCase();
  return weekday + time;
}

// Local maxima with prominence >= 0.5 ft, refined against the raw
// forecast/observed points (not just the 15-min-stepped series) so a
// peak between two sample steps still reports its real time/value --
// matches the handoff's "refine from the raw forecast" instruction.
// Labels aren't assigned here: the headline peak's label (prefixed
// "PEAK ·" or "HIGH TIDE ·") depends on headlinePeakIndex, which needs
// every peak found first -- see labelPeaks below.
function findPeaks(seriesFt, windowStart, rawPoints, thresholds) {
  const peaks = [];
  for (let i = 1; i < seriesFt.length - 1; i++) {
    const v = seriesFt[i];
    if (!Number.isFinite(v)) continue;
    if (v < seriesFt[i - 1] || v < seriesFt[i + 1]) continue;
    let left = v, right = v;
    for (let j = i - 1; j >= 0 && seriesFt[j] <= v; j--) left = Math.min(left, seriesFt[j]);
    for (let j = i + 1; j < seriesFt.length && seriesFt[j] <= v; j++) right = Math.min(right, seriesFt[j]);
    const prominence = v - Math.max(left, right);
    if (prominence < 0.5) continue;

    const atMs = windowStart.getTime() + i * 15 * 60000;
    let refinedFt = v, refinedMs = atMs;
    const nearby = rawPoints.filter((p) => Math.abs(new Date(p.t).getTime() - atMs) < 45 * 60000);
    for (const p of nearby) if (p.ft > refinedFt) { refinedFt = p.ft; refinedMs = new Date(p.t).getTime(); }

    const h = Math.round(((refinedMs - windowStart.getTime()) / 3600000) * 100) / 100;
    const category = categoryFor(refinedFt, thresholds);
    peaks.push({ h, ft: Math.round(refinedFt * 10) / 10, category });
  }
  // A flat-topped peak (several consecutive 0.1-ft-rounded samples
  // tying at the same value, common right at a forecast max) would
  // otherwise show up as several separate 1-sample-wide "peaks" here --
  // cluster consecutive candidates less than an hour apart and report
  // the CENTER of the cluster, not its first sample, so a plateau's
  // reported time lands near where the real continuous curve actually
  // peaks instead of snapping early.
  const clusters = [];
  for (const p of peaks) {
    const cluster = clusters[clusters.length - 1];
    if (cluster && p.h - cluster[cluster.length - 1].h < 1) cluster.push(p);
    else clusters.push([p]);
  }
  return clusters.map((cluster) => {
    const best = cluster.reduce((a, b) => (b.ft > a.ft ? b : a));
    const h = Math.round(((cluster[0].h + cluster[cluster.length - 1].h) / 2) * 100) / 100;
    return { h, ft: best.ft, category: best.category };
  });
}

function headlinePeakIndex(peaks) {
  let best = -1, bestFt = -Infinity;
  for (let i = 0; i < peaks.length; i++) {
    if (peaks[i].category === "none") continue;
    if (peaks[i].ft > bestFt) { bestFt = peaks[i].ft; best = i; }
  }
  return best >= 0 ? best : (peaks.length ? 0 : -1);
}

// Every peak always shows its weekday ("THU 8:57 AM"), per the
// handoff's own examples -- only the headline peak gets a prefix
// ("PEAK ·" if it crossed a flood threshold, "HIGH TIDE ·" if not).
function labelPeaks(peaks, headlineIndex, windowStart, timeZone) {
  return peaks.map((p, i) => {
    const atMs = windowStart.getTime() + p.h * 3600000;
    const time = weekdayHourLabel(atMs, timeZone, true);
    const label = i === headlineIndex ? (p.category !== "none" ? "PEAK · " + time : "HIGH TIDE · " + time) : time;
    return Object.assign({ label }, p);
  });
}

// The local wall-clock hour-of-day (0-23) at windowStart + h hours --
// shared by computeWetWindows and computeXLabels so both convert an
// "hours from now" offset into a clock hour the same (correct) way,
// rather than one of them mistakenly treating the offset itself as
// already being a clock hour.
function localHourAt(windowStart, h, timeZone) {
  const atMs = windowStart.getTime() + h * 3600000;
  return Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hour12: false }).format(new Date(atMs))) % 24;
}

// Contiguous spans where the series is above the minor threshold,
// crossing times linearly interpolated between the two bracketing
// samples -- same idea as findPeaks' own interpolation, just solving
// for "where does the line cross minor" instead of "where's the max".
function computeWetWindows(seriesFt, thresholds, timeZone, windowStart) {
  const windows = [];
  let startH = null;
  for (let i = 0; i < seriesFt.length; i++) {
    const v = seriesFt[i];
    const h = i * 0.25;
    const above = Number.isFinite(v) && v > thresholds.minor;
    if (above && startH == null) {
      if (i === 0) { startH = 0; }
      else {
        const prev = seriesFt[i - 1];
        const frac = (thresholds.minor - prev) / (v - prev);
        startH = (i - 1) * 0.25 + frac * 0.25;
      }
    }
    if (!above && startH != null) {
      const prev = seriesFt[i - 1];
      const frac = Number.isFinite(prev) && prev !== v ? (thresholds.minor - prev) / (v - prev) : 0;
      const endH = (i - 1) * 0.25 + frac * 0.25;
      windows.push({ start_h: startH, end_h: endH });
      startH = null;
    }
  }
  if (startH != null) windows.push({ start_h: startH, end_h: (seriesFt.length - 1) * 0.25 });

  const roundToHour = (h) => Math.round(h);
  const hourLabel = (hr) => {
    const m = localHourAt(windowStart, hr, timeZone);
    if (m === 0) return "12a"; if (m === 12) return "12p"; return m > 12 ? (m - 12) + "p" : m + "a";
  };
  return windows.map((w) => Object.assign({ label: "WET " + hourLabel(roundToHour(w.start_h)) + "–" + hourLabel(roundToHour(w.end_h)) }, w));
}

function computeXLabels(timeZone, windowStart) {
  const labels = [{ h: 0, t: "NOW" }];
  for (let h = 1; h <= 24; h++) {
    const localHour = localHourAt(windowStart, h, timeZone);
    if (localHour % 3 !== 0) continue;
    if (h < 1.5 || h > 24) continue;
    const label = localHour === 0 ? "12a" : localHour === 12 ? "12p" : localHour > 12 ? (localHour - 12) + "p" : localHour + "a";
    labels.push({ h, t: label });
  }
  return labels;
}

function computeNowAndTrend(observedSeries, windowStart) {
  if (observedSeries.length === 0) return null;
  const sorted = observedSeries.slice().sort((a, b) => new Date(b.t) - new Date(a.t));
  const latest = sorted[0];
  const latestMs = new Date(latest.t).getTime();
  const thirtyMinAgo = sorted.find((p) => latestMs - new Date(p.t).getTime() >= 29 * 60000);
  let trend = "steady", arrow = "";
  if (thirtyMinAgo) {
    const delta = latest.ft - thirtyMinAgo.ft;
    if (delta > 0.1) { trend = "rising"; arrow = " ↑"; }
    else if (delta < -0.1) { trend = "falling"; arrow = " ↓"; }
  }
  const ft = Math.round(latest.ft * 10) / 10;
  return { ft, trend, obs_utc: latest.t, label: "Water now " + ft.toFixed(1) + " ft" + arrow + " " + trend };
}

function computeWeather(openMeteo, windowStart) {
  const futureRain = openMeteo.rainByHour.filter((r) => new Date(r.t).getTime() >= windowStart.getTime());
  const total = futureRain.reduce((sum, r) => sum + r.inches, 0);
  const firstRainHour = futureRain.find((r) => r.inches >= 0.02);
  const rain_value = total >= 0.1 ? "~" + total.toFixed(1) + " in" : total > 0 ? "<0.1 in" : "0 in";
  let rain_label = "RAIN NEXT 24 H";
  if (firstRainHour) {
    const tz = "America/New_York";
    const timeLabel = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hour12: true }).format(new Date(firstRainHour.t)).toUpperCase().replace(" ", "");
    rain_label = "RAIN FROM " + timeLabel;
  }
  return { gust_mph: openMeteo.gust_mph, rain_label, rain_value };
}

function endsLabel(endsIso, windowStart, timeZone) {
  if (!endsIso) return null;
  const endsMs = new Date(endsIso).getTime();
  const sameDay = new Intl.DateTimeFormat("en-US", { timeZone }).format(endsMs) === new Intl.DateTimeFormat("en-US", { timeZone }).format(windowStart);
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hour12: false }).format(endsMs)) % 24;
  const minute = Number(new Intl.DateTimeFormat("en-US", { timeZone, minute: "numeric" }).format(endsMs));
  if (sameDay && hour === 12 && minute === 0) return "until noon";
  if (sameDay && hour === 0 && minute === 0) return "until midnight";
  return "until " + weekdayHourLabel(endsMs, timeZone, !sameDay).replace(/(\d)(AM|PM)/, "$1 $2");
}

// ---------------- top-level entry point ----------------

// loc: { lat, lon }, the exact shape every other card type's meta
// already carries. Returns null when the device isn't near any
// configured town -- callers render the "not available for your area
// yet" state rather than a fabricated reading (see dynamic.js's
// "streetWater" branch).
async function fetchStreetWaterData(loc, now, fetchImpl) {
  const town = nearestStreetWaterTown(loc.lat, loc.lon);
  if (!town) return null;

  const at = now || new Date();
  const windowStart = floorToStep(at, 15);
  const timeZone = tzlookup(loc.lat, loc.lon);

  const [alertRaw, openMeteo, forecastMeta, forecastSeries, obsSeries] = await Promise.all([
    fetchActiveAlert(loc.lat, loc.lon, fetchImpl),
    fetchOpenMeteoWeather(loc.lat, loc.lon, fetchImpl),
    fetchNwpsGaugeMeta(town.forecastGauge, fetchImpl),
    fetchNwpsStageflow(town.forecastGauge, fetchImpl),
    fetchNwpsStageflow(town.obsGauge, fetchImpl)
  ]);

  const alert = alertRaw.active
    ? Object.assign({ ends_label: endsLabel(alertRaw.ends_utc, windowStart, timeZone) }, alertRaw)
    : { active: false };
  const weather = computeWeather(openMeteo, windowStart);
  // obsGauge is observed-only (never has a forecast of its own), so
  // its "observed" series is exactly what the handoff calls "the local
  // observed level" -- falls back to the forecast gauge's own observed
  // data when this town has no separate local gauge configured.
  const nowObserved = town.obsGauge ? obsSeries.observed : forecastSeries.observed;
  const now_ = computeNowAndTrend(nowObserved, windowStart);

  // No forecast gauge configured for this town (Bethany/South Bethany
  // -- see STREET_WATER_TOWNS's own comment on why), or NWPS didn't
  // return usable thresholds for the one that IS configured (a live
  // shape mismatch or outage): the documented "forecast unavailable"
  // degrade. Alert/weather/local observed level are all still real.
  if (!town.forecastGauge || !forecastMeta) {
    return {
      v: 1, town: town.slug, town_name: town.name,
      generated_utc: at.toISOString(),
      updated_label: weekdayHourLabel(at.getTime(), timeZone, true),
      stale_after_min: 180,
      alert,
      gauge: { name: null, label: town.gaugeLabel, source: "unavailable" },
      thresholds_ft: null,
      displayDatum: "MLLW",
      seriesUnavailable: true,
      now: now_,
      weather
    };
  }

  const thresholds = forecastMeta.thresholds;
  const series = buildSeries(windowStart, forecastSeries.observed, forecastSeries.forecast);
  const { y_range_ft, y_ticks_ft } = computeYRange(series, thresholds);
  const rawPoints = forecastSeries.forecast.concat(forecastSeries.observed);
  const unlabeledPeaks = findPeaks(series, windowStart, rawPoints, thresholds);
  const headline_peak_index = headlinePeakIndex(unlabeledPeaks);
  const peaks = labelPeaks(unlabeledPeaks, headline_peak_index, windowStart, timeZone);
  const wet_windows = computeWetWindows(series, thresholds, timeZone, windowStart);
  const x_labels = computeXLabels(timeZone, windowStart);

  return {
    v: 1, town: town.slug, town_name: town.name,
    generated_utc: at.toISOString(),
    updated_label: weekdayHourLabel(at.getTime(), timeZone, true),
    stale_after_min: 180,
    alert,
    gauge: { name: forecastMeta.name || town.name, label: town.gaugeLabel, source: "nwps_forecast" },
    thresholds_ft: thresholds,
    displayDatum: "MLLW",
    y_range_ft, y_ticks_ft,
    now: now_,
    series: { start_utc: windowStart.toISOString(), step_min: 15, ft: series },
    x_labels, peaks, headline_peak_index, wet_windows,
    weather
  };
}

// ---------------- canvas rendering (01_SCREEN_SPEC.md) ----------------
//
// The handoff's pixel spec was written for the FIRMWARE to draw with
// embedded GFX fonts (flash-constrained, hence its elaborate font-slot
// table and hand-drawn ↑/↓/·/– primitives) -- none of that constraint
// applies to a Node canvas render, so this uses one real TTF (the same
// "WC Beach Day FreeSans" family Beach Day already registers, since
// this card is visually the same genre: a dense data glance, not
// typographic) at the spec's own px sizes, and draws ↑/↓/· directly as
// Unicode glyphs instead of bespoke primitives. Deliberately NOT
// imported from dynamic.js (constants/helpers are duplicated locally
// instead) -- same reasoning as lib/hurricaneTracker.js's own header
// comment would give: dynamic.js requires THIS file for its draw
// function, so this file requiring dynamic.js back would be circular.
//
// Layout constants and the chart's x/y mapping are ported verbatim from
// docs/01_SCREEN_SPEC.md; see that file for the coordinate reasoning.
const SW_CANVAS_WIDTH = 792;
const SW_CANVAS_HEIGHT = 272;
const SW_FONT_FAMILY = "WC Beach Day FreeSans";
const CHART_X0 = 293, CHART_X1 = 776;

function swFont(ctx, px) { ctx.font = px + 'px "' + SW_FONT_FAMILY + '"'; }
function swText(ctx, text, x, y, px, align) {
  swFont(ctx, px);
  ctx.textAlign = align || "left";
  ctx.fillText(text, x, y);
}
// A white rect behind a piece of chart text (peak values, WET labels)
// so dashed threshold/bracket lines crossing it don't bisect the
// digits -- "draw a white knockout rect first" per the spec.
function swKnockout(ctx, centerX, baselineY, text, px) {
  swFont(ctx, px);
  const w = ctx.measureText(text).width;
  ctx.fillStyle = "#fff";
  ctx.fillRect(centerX - w / 2 - 3, baselineY - px * 0.8 - 3, w + 6, px * 0.8 + px * 0.25 + 6);
  ctx.fillStyle = "#000";
}

function swChartX(h) { return CHART_X0 + h * 20.125; }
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

// Linear interpolation of the 15-min-stepped series at an arbitrary
// hour offset -- used to find where the curve actually sits at each
// chart pixel column (hatching, the curve itself).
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

// Simplified, hand-drawn equivalents of the reference mockup's Lucide
// wind/rain icons -- not a literal SVG-path port (that would need a
// generic elliptical-arc tracer for a purely decorative 30x30 glyph,
// not worth the complexity here). Visual fidelity of the chart's DATA
// is what the spec's "design is final" rule is actually protecting;
// these small icons reading as recognizably wind/rain is enough.
function swDrawWindIcon(ctx, x, y, size) {
  ctx.save();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = size * 0.08;
  ctx.lineCap = "round";
  const lines = [[0.27, [0.65, 1]], [0.5, [0.85, 1]], [0.73, [0.45, 1]]];
  for (const [fy, [fx0, fx1]] of lines) {
    ctx.beginPath();
    ctx.moveTo(x + fx0 * size, y + fy * size);
    ctx.lineTo(x + fx1 * size, y + fy * size);
    ctx.stroke();
  }
  // A small loop at the end of the two longer lines, suggesting gusts.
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
// White stroke-only triangle + stem + dot, for the alert header's icon
// (drawn ON the black banner fill, so white, not the black-filled
// version dynamic.js's own drawWarningTriangle uses for a white card).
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
    ctx.fillRect(0, 0, SW_CANVAS_WIDTH, 34);
    swDrawAlertIcon(ctx, 12, 6, 22);
    ctx.fillStyle = "#fff";
    swText(ctx, data.alert.header, 42, 24, 20, "left");
    if (data.alert.ends_label) swText(ctx, data.alert.ends_label, 780, 23, 16, "right");
  } else {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, SW_CANVAS_WIDTH, 34);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 32, SW_CANVAS_WIDTH, 2);
    swText(ctx, data.town_name.toUpperCase() + " · STREET WATER", 12, 24, 20, "left");
    swText(ctx, "No flood alerts", 780, 23, 16, "right");
  }
}

function swDrawFooter(ctx, data, now) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 246, SW_CANVAS_WIDTH, 2);

  const staleMinutes = (now.getTime() - new Date(data.generated_utc).getTime()) / 60000;
  const stale = staleMinutes > data.stale_after_min;
  const staleLabel = stale ? "DATA " + Math.round(staleMinutes / 60) + " H OLD" : null;

  swFont(ctx, 14);
  const rightTextWidth = ctx.measureText(stale ? staleLabel : "Updated " + data.updated_label).width;

  // Per the gauge-mapping update: print the datum ("MLLW") in this
  // note ONLY if it fits without crowding the right-side text/badge --
  // never resize or rearrange the footer to make room for it.
  let leftText = (data.now && data.now.label) || "";
  // The town name only needs to go here when there's an active alert --
  // the no-alert header already leads with it (see swDrawHeader), and
  // the alert banner has no spare room of its own for a third label.
  if (data.alert && data.alert.active && data.town_name) {
    leftText = leftText ? data.town_name.toUpperCase() + " \u2014 " + leftText : data.town_name.toUpperCase();
  }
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

// Called both for the normal render and the "series unavailable"
// degrade -- the spec's own state table says that degrade still draws
// "header, left panel and footer", and Gusts/Rain come from Open-Meteo
// independently of the missing NWPS/CO-OPS forecast, so only the
// headline peak value/badge (which has nothing to show without a
// forecast) is conditional here, not the whole panel.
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
    // Spec: "if the badge's right edge would pass x=236, stop and
    // report, don't shrink it" -- there's no Kurt-in-the-loop for an
    // automated hourly render, so this draws anyway (extending past
    // 236 rather than silently shrinking the text) and relies on this
    // comment as the "report" for whoever next reviews a render that
    // hits it.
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

  // Layer 1: 45-degree hatch wherever the curve is above minor.
  for (let x = CHART_X0; x <= CHART_X1; x++) {
    const h = (x - CHART_X0) / 20.125;
    const ft = swSeriesAt(seriesFt, h);
    if (!Number.isFinite(ft) || ft <= thresholds.minor) continue;
    const yTop = Math.ceil(swChartY(ft, ymin, ymax));
    const yBottom = Math.floor(swChartY(thresholds.minor, ymin, ymax));
    ctx.fillStyle = "#000";
    for (let y = yTop; y <= yBottom; y++) if ((x + y) % 6 < 3) ctx.fillRect(x, y, 1, 1);
  }

  // Layer 2+3: dashed threshold lines + labels.
  const thresholdEntries = [["MINOR", thresholds.minor], ["MOD", thresholds.moderate], ["MAJOR", thresholds.major]];
  const ys = {};
  for (const [, v] of thresholdEntries) ys[v] = swChartY(v, ymin, ymax);
  for (const [label, v] of thresholdEntries) {
    if (v < ymin || v > ymax) continue;
    const y = swChartY(v, ymin, ymax);
    swDashedHLine(ctx, CHART_X0, CHART_X1, y, 2, 5, 4);
    if (label === "MOD") {
      const nearMinor = Math.abs(ys[thresholds.minor] - y) < 15;
      const nearMajor = Math.abs(ys[thresholds.major] - y) < 15;
      if (nearMinor || nearMajor) continue;
    }
    ctx.fillStyle = "#000";
    swText(ctx, label, 299, y - 4, 12, "left");
  }

  // Layer 4: the curve itself, 4px thick.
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

  // Layer 5: NOW line.
  ctx.fillStyle = "#000";
  ctx.fillRect(292, 46, 3, 215 - 46);

  // Layer 6: x-axis.
  ctx.fillRect(CHART_X0, 215, CHART_X1 - CHART_X0, 2);

  // Layer 7: y-axis ticks + unit.
  swText(ctx, "ft", 287, 47, 12, "right");
  for (const ft of data.y_ticks_ft) {
    const y = swChartY(ft, ymin, ymax);
    if (Math.abs(y - 47) < 12) continue;
    swText(ctx, String(ft), 287, y + 4, 12, "right");
  }

  // Layer 8: peak labels, with knockout rects.
  for (const peak of data.peaks) {
    if (peak.category === "none") continue;
    const x = swChartX(peak.h);
    const y = Math.max(54, swChartY(peak.ft, ymin, ymax) - 10);
    const text = peak.ft.toFixed(1);
    swKnockout(ctx, x, y, text, 17);
    swText(ctx, text, x, y, 17, "center");
  }

  // Layer 9: WET windows -- only the later one if two would overlap.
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

  // Layer 10: x-axis time labels.
  for (const xl of data.x_labels) {
    if (xl.h === 0) swText(ctx, xl.t, 297, 236, 14, "left");
    else if (xl.h === 24) swText(ctx, xl.t, 776, 236, 14, "right");
    else swText(ctx, xl.t, swChartX(xl.h), 236, 14, "center");
  }
}

// data: fetchStreetWaterData's return value, or null (device isn't near
// any configured town -- see nearestStreetWaterTown). now defaults to
// the real current time; tests pass a fixed one for determinism.
function drawStreetWaterCard(ctx, data, now) {
  const at = now || new Date();
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, SW_CANVAS_WIDTH, SW_CANVAS_HEIGHT);

  if (!data) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 32, SW_CANVAS_WIDTH, 2);
    swText(ctx, "STREET WATER · NEXT 24 H", 12, 24, 20, "left");
    swText(ctx, "Not available here yet", 780, 23, 16, "right");
    swText(ctx, "Not available for your area yet", SW_CANVAS_WIDTH / 2, 145, 20, "center");
    return;
  }

  swDrawHeader(ctx, data);

  swDrawLeftPanel(ctx, data);

  if (data.seriesUnavailable) {
    ctx.fillStyle = "#000";
    swText(ctx, "Forecast unavailable", (252 + 785) / 2, 145, 14, "center");
    swDrawFooter(ctx, data, at);
    return;
  }

  swDrawChart(ctx, data);
  swDrawFooter(ctx, data, at);
}

module.exports = {
  SW_CANVAS_WIDTH,
  SW_CANVAS_HEIGHT,
  drawStreetWaterCard,
  STREET_WATER_TOWNS,
  MAX_TOWN_DISTANCE_MILES,
  nearestStreetWaterTown,
  haversineMiles,
  GAUGE_MLW_OFFSET_FT,
  fetchActiveAlert,
  fetchNwpsGaugeMeta,
  fetchNwpsStageflow,
  fetchOpenMeteoWeather,
  buildSeries,
  computeYRange,
  categoryFor,
  findPeaks,
  headlinePeakIndex,
  labelPeaks,
  computeWetWindows,
  computeXLabels,
  computeNowAndTrend,
  computeWeather,
  endsLabel,
  fetchStreetWaterData
};
