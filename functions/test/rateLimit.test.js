"use strict";

// Exercises checkRateLimit (lib/rateLimit.js) against a fully in-memory fake
// Storage bucket -- same fake-bucket convention as orchestration.test.js etc.

const assert = require("assert");
const { checkRateLimit } = require("../lib/rateLimit");

function makeFakeBucket(initialFiles) {
  const store = new Map(Object.entries(initialFiles || {}));
  function fileHandle(path) {
    return {
      path,
      async download() {
        if (!store.has(path)) {
          const err = new Error("not found");
          err.code = 404;
          throw err;
        }
        return [store.get(path)];
      },
      async save(buffer) {
        store.set(path, buffer);
      }
    };
  }
  return { file: fileHandle, _store: store };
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
  await test("allows the first request for a brand-new key (no stored file yet)", async () => {
    const bucket = makeFakeBucket({});
    const result = await checkRateLimit(bucket, "k1", { max: 3, windowMs: 60000, now: 1000 });
    assert.strictEqual(result.allowed, true);
  });

  await test("allows up to max requests within the window, then blocks the next one", async () => {
    const bucket = makeFakeBucket({});
    const opts = { max: 3, windowMs: 60000 };
    assert.strictEqual((await checkRateLimit(bucket, "k2", { ...opts, now: 0 })).allowed, true);
    assert.strictEqual((await checkRateLimit(bucket, "k2", { ...opts, now: 10 })).allowed, true);
    assert.strictEqual((await checkRateLimit(bucket, "k2", { ...opts, now: 20 })).allowed, true);
    const fourth = await checkRateLimit(bucket, "k2", { ...opts, now: 30 });
    assert.strictEqual(fourth.allowed, false);
    assert.ok(fourth.retryAfterMs > 0);
  });

  await test("resets the count once the window has elapsed", async () => {
    const bucket = makeFakeBucket({});
    const opts = { max: 1, windowMs: 1000 };
    assert.strictEqual((await checkRateLimit(bucket, "k3", { ...opts, now: 0 })).allowed, true);
    assert.strictEqual((await checkRateLimit(bucket, "k3", { ...opts, now: 500 })).allowed, false);
    assert.strictEqual((await checkRateLimit(bucket, "k3", { ...opts, now: 1000 })).allowed, true);
  });

  await test("tracks separate keys independently", async () => {
    const bucket = makeFakeBucket({});
    const opts = { max: 1, windowMs: 60000 };
    assert.strictEqual((await checkRateLimit(bucket, "a", { ...opts, now: 0 })).allowed, true);
    assert.strictEqual((await checkRateLimit(bucket, "b", { ...opts, now: 0 })).allowed, true);
    assert.strictEqual((await checkRateLimit(bucket, "a", { ...opts, now: 1 })).allowed, false);
  });

  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})();
