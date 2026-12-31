"use strict";

// Exercises lib/srfProductPrefixBackfill.js directly: a fully in-memory
// fake bucket (same makeFakeBucket shape test/beachDayCache.test.js and
// others already use) plus a stubbed fetch, no live GCS or NWS calls.

const assert = require("assert");
const { fetchSrfProductPrefix, needsBackfill, backfillSrfProductPrefixes } = require("../lib/srfProductPrefixBackfill");

function makeFakeBucket(initialFiles) {
  const store = new Map(Object.entries(initialFiles || {}));
  function fileHandle(path) {
    return {
      path,
      name: path,
      async download() {
        if (!store.has(path)) {
          const err = new Error("not found");
          err.code = 404;
          throw err;
        }
        return [Buffer.from(store.get(path), "utf8")];
      },
      async save(data) { store.set(path, data); }
    };
  }
  return {
    file: fileHandle,
    async getFiles(opts) {
      const prefix = (opts && opts.prefix) || "";
      const names = Array.from(store.keys()).filter((k) => k.startsWith(prefix));
      return [names.map(fileHandle)];
    },
    _store: store
  };
}

function locationsFile(fields) {
  return JSON.stringify(fields);
}

function fakeNwsFetch(responses) {
  return async (url) => {
    const officeId = url.split("/").pop();
    const entry = responses[officeId];
    if (!entry) return { ok: true, json: async () => ({ "@graph": [] }) };
    if (entry.status) return { ok: false, status: entry.status };
    return { ok: true, json: async () => ({ "@graph": entry.wmoCollectiveId ? [{ wmoCollectiveId: entry.wmoCollectiveId }] : [] }) };
  };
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

(async () => {
  console.log("needsBackfill");
  await test("true when srfProductPrefix is the literal string 'none'", async () => {
    assert.strictEqual(needsBackfill({ srfOffice: "kphi", srfProductPrefix: "none" }), true);
  });
  await test("true when srfProductPrefix is missing entirely but srfOffice is present", async () => {
    assert.strictEqual(needsBackfill({ srfOffice: "kphi" }), true);
  });
  await test("false once srfProductPrefix is already a real value", async () => {
    assert.strictEqual(needsBackfill({ srfOffice: "kphi", srfProductPrefix: "fzus51" }), false);
  });
  await test("false with no srfOffice at all -- nothing to look up", async () => {
    assert.strictEqual(needsBackfill({ srfProductPrefix: "none" }), false);
  });
  await test("false for null/undefined input", async () => {
    assert.strictEqual(needsBackfill(null), false);
    assert.strictEqual(needsBackfill(undefined), false);
  });

  console.log("fetchSrfProductPrefix");
  await test("returns the lowercased WMO collective ID from the most recent product", async () => {
    const prefix = await fetchSrfProductPrefix("PHI", fakeNwsFetch({ PHI: { wmoCollectiveId: "FZUS51" } }));
    assert.strictEqual(prefix, "fzus51");
  });
  await test("throws when the office has no product in @graph", async () => {
    await assert.rejects(() => fetchSrfProductPrefix("PHI", fakeNwsFetch({ PHI: { wmoCollectiveId: null } })), /No Surf Zone Forecast product/);
  });
  await test("throws on a non-ok response", async () => {
    await assert.rejects(() => fetchSrfProductPrefix("PHI", fakeNwsFetch({ PHI: { status: 503 } })), /NWS SRF product lookup failed/);
  });

  console.log("backfillSrfProductPrefixes");
  await test("fixes a location stuck on 'none' once the live lookup now finds a product", async () => {
    const bucket = makeFakeBucket({
      "locations/WC-A1.json": locationsFile({ name: "AVALON", stationId: "8535375", lat: 39.10, lon: -74.71, srfZone: "NJZ024", srfOffice: "kphi", srfProductPrefix: "none" })
    });
    const result = await backfillSrfProductPrefixes(bucket, fakeNwsFetch({ PHI: { wmoCollectiveId: "FZUS51" } }));
    assert.deepStrictEqual(result, { checked: 1, fixed: 1, stillMissing: 0 });
    const updated = JSON.parse(bucket._store.get("locations/WC-A1.json"));
    assert.strictEqual(updated.srfProductPrefix, "fzus51");
    assert.strictEqual(updated.name, "AVALON", "every other field is preserved untouched");
  });

  await test("leaves a record alone (and doesn't count it) when srfProductPrefix is already real", async () => {
    const bucket = makeFakeBucket({
      "locations/WC-B1.json": locationsFile({ name: "BRIGANTINE", lat: 39.41, lon: -74.36, srfOffice: "kphi", srfProductPrefix: "fzus51" })
    });
    const result = await backfillSrfProductPrefixes(bucket, fakeNwsFetch({ PHI: { wmoCollectiveId: "FZUS51" } }));
    assert.deepStrictEqual(result, { checked: 0, fixed: 0, stillMissing: 0 });
  });

  await test("counts stillMissing, and leaves the record as 'none', when the live lookup still comes up empty", async () => {
    const bucket = makeFakeBucket({
      "locations/WC-C1.json": locationsFile({ name: "SOME TOWN", lat: 30.0, lon: -80.0, srfOffice: "kabc", srfProductPrefix: "none" })
    });
    const result = await backfillSrfProductPrefixes(bucket, fakeNwsFetch({}));
    assert.deepStrictEqual(result, { checked: 1, fixed: 0, stillMissing: 1 });
    const unchanged = JSON.parse(bucket._store.get("locations/WC-C1.json"));
    assert.strictEqual(unchanged.srfProductPrefix, "none");
  });

  await test("one failing record doesn't stop the rest of the batch from being checked", async () => {
    const bucket = makeFakeBucket({
      "locations/WC-D1.json": locationsFile({ srfOffice: "kabc", srfProductPrefix: "none" }),
      "locations/WC-D2.json": locationsFile({ srfOffice: "kphi", srfProductPrefix: "none" })
    });
    const result = await backfillSrfProductPrefixes(bucket, fakeNwsFetch({ PHI: { wmoCollectiveId: "FZUS51" } }));
    assert.deepStrictEqual(result, { checked: 2, fixed: 1, stillMissing: 1 });
  });

  await test("ignores non-.json files under locations/", async () => {
    const bucket = makeFakeBucket({
      "locations/readme.txt": "not json"
    });
    const result = await backfillSrfProductPrefixes(bucket, fakeNwsFetch({}));
    assert.deepStrictEqual(result, { checked: 0, fixed: 0, stillMissing: 0 });
  });

  console.log(passed + " passed, " + failed + " failed");
  if (failed > 0) process.exitCode = 1;
})();
