"use strict";

// Saved NOAA tide predictions, used by fetchNoaaPredictions (astro.js)
// when NOAA itself is down. Predictions are computed by NOAA well in
// advance, so a copy saved weeks ago is just as accurate for today --
// unlike a cached finished card, which would show the wrong day.
//
// One file per station + interval, overwritten in place. Two shapes:
//   { from, to, predictions }  -- NOAA's raw rows for that ISO range
//   { noData: "<message>" }    -- NOAA said this station has no such data
//
// Off until setNoaaCacheBucket is called (index.js does so only when
// deployed), so tests and scripts never touch real storage by accident.
// Every storage problem is swallowed: this must never break a card that
// would otherwise have worked.

const CACHE_PREFIX = "noaa-predictions-cache/";

let getBucket = null;
const memory = new Map(); // saves a storage read per request on a warm instance

function setNoaaCacheBucket(fn) {
  getBucket = fn;
  memory.clear();
}

function noaaCacheEnabled() {
  return !!getBucket;
}

function cachePath(stationId, interval) {
  return CACHE_PREFIX + stationId + "_" + interval + ".json";
}

async function readNoaaCache(stationId, interval) {
  if (!getBucket) return null;
  const path = cachePath(stationId, interval);
  if (memory.has(path)) return memory.get(path);
  try {
    const [buf] = await getBucket().file(path).download();
    const entry = JSON.parse(buf.toString("utf8"));
    if (!entry || !(entry.noData || Array.isArray(entry.predictions))) return null;
    memory.set(path, entry);
    return entry;
  } catch (err) {
    if (err.code !== 404) console.error("Couldn't read " + path + ":", err);
    return null;
  }
}

async function writeNoaaCache(stationId, interval, entry) {
  if (!getBucket) return;
  const path = cachePath(stationId, interval);
  try {
    await getBucket().file(path).save(JSON.stringify(entry), { contentType: "application/json", resumable: false });
    memory.set(path, entry);
  } catch (err) {
    console.error("Couldn't save " + path + ":", err);
  }
}

module.exports = { setNoaaCacheBucket, noaaCacheEnabled, readNoaaCache, writeNoaaCache, cachePath };
