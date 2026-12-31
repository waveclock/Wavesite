// Fixes srfProductPrefix getting permanently stuck at "none" --
// location/index.html only ever tries the live NWS "most recent SRF
// product" lookup ONCE, at setup time (see its own fetchSrfProductPrefix
// comment). If that one attempt lands in a gap -- the office's Surf Zone
// Forecast is seasonal (e.g. kphi/PHI only issues one in beach season),
// or NWS's API just hiccups right then -- the location is saved with
// "none" and never rechecked, even once a real product exists again.
// This retries every locations/{id}.json record currently stuck on
// "none" and writes back whatever it finds.
//
// device-status/{id}.json is deliberately left alone here: it's
// firmware-owned (written by the device itself, not this site -- see its
// own comment in index.js/settings/index.html), and will pick up the
// corrected value the next time that device's regular check-in reads
// locations/ for itself, same as any other settings change propagates.
"use strict";

const LOCATIONS_PREFIX = "locations/";

async function readJson(bucket, path) {
  try {
    const [buf] = await bucket.file(path).download();
    return JSON.parse(buf.toString("utf8"));
  } catch (err) {
    return null; // missing or malformed -- same as "nothing on file" everywhere else this pattern is used
  }
}

// Mirrors location/index.html's own fetchSrfProductPrefix exactly (same
// NWS Products API endpoint, same "most recent product wins" logic) --
// kept in lockstep with that client-side copy rather than shared, since
// one runs in a browser and the other in a Cloud Function.
async function fetchSrfProductPrefix(officeId, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  const resp = await doFetch("https://api.weather.gov/products/types/SRF/locations/" + officeId);
  if (!resp.ok) throw new Error("NWS SRF product lookup failed: " + resp.status);
  const data = await resp.json();
  const products = data["@graph"] || [];
  const wmoId = products.length && products[0].wmoCollectiveId;
  if (!wmoId) throw new Error("No Surf Zone Forecast product found for office " + officeId);
  return String(wmoId).toLowerCase();
}

function needsBackfill(loc) {
  return !!(loc && loc.srfOffice && (!loc.srfProductPrefix || String(loc.srfProductPrefix).toLowerCase() === "none"));
}

async function backfillSrfProductPrefixes(bucket, fetchImpl) {
  const [files] = await bucket.getFiles({ prefix: LOCATIONS_PREFIX });
  let checked = 0, fixed = 0, stillMissing = 0;
  for (const file of files) {
    if (!file.name.endsWith(".json")) continue;
    const loc = await readJson(bucket, file.name);
    if (!needsBackfill(loc)) continue;
    checked++;
    try {
      const prefix = await fetchSrfProductPrefix(loc.srfOffice.slice(1).toUpperCase(), fetchImpl);
      loc.srfProductPrefix = prefix;
      await file.save(JSON.stringify(loc), { contentType: "application/json" });
      fixed++;
    } catch (err) {
      stillMissing++;
    }
  }
  return { checked, fixed, stillMissing };
}

module.exports = { fetchSrfProductPrefix, needsBackfill, backfillSrfProductPrefixes };
