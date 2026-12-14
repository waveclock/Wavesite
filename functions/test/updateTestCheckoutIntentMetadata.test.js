"use strict";

// Exercises updateTestCheckoutIntentMetadataHandler directly (fake
// req/res, injected PaymentIntent updater) -- no live Stripe call needed.
// This handler lets checkout-preview.html keep the SAME PaymentIntent
// (and its already-mounted Apple Pay / Google Pay button) across every
// personalization change, instead of tearing the button down and
// remounting it on every keystroke -- see that comment in index.js. Uses
// the same sanitizeStandMetadata logic as createTestCheckoutIntent, so
// most of what's worth testing here specifically is the PaymentIntent id
// validation and the sk_test_-only guard.

const assert = require("assert");
const { updateTestCheckoutIntentMetadataHandler } = require("../index.js")._internal;

function fakeReq(method, body) {
  return { method, body };
}

function fakeRes() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; }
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
  const originalKey = process.env.STRIPE_TEST_SECRET_KEY;

  await test("rejects a non-POST request", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("GET", {});
    const res = fakeRes();
    await updateTestCheckoutIntentMetadataHandler(req, res, async () => { throw new Error("should never be called"); });
    assert.strictEqual(res.statusCode, 405);
  });

  await test("refuses to run with no secret key configured", async () => {
    delete process.env.STRIPE_TEST_SECRET_KEY;
    const req = fakeReq("POST", { payment_intent_id: "pi_fake", stand_option: "standard" });
    const res = fakeRes();
    let called = false;
    await updateTestCheckoutIntentMetadataHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(called, false, "must never update a PaymentIntent with no key configured");
  });

  await test("refuses to run with a live secret key, even if one were ever set here by mistake", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_live_shouldneverrunwiththis";
    const req = fakeReq("POST", { payment_intent_id: "pi_fake", stand_option: "standard" });
    const res = fakeRes();
    let called = false;
    await updateTestCheckoutIntentMetadataHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(called, false, "must never update a PaymentIntent with a non-test key");
  });

  await test("rejects a missing or malformed payment_intent_id", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    for (const body of [{}, { payment_intent_id: "" }, { payment_intent_id: "not-a-real-id" }, { payment_intent_id: 12345 }]) {
      const req = fakeReq("POST", body);
      const res = fakeRes();
      let called = false;
      await updateTestCheckoutIntentMetadataHandler(req, res, async () => { called = true; });
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(called, false, "must never call Stripe without a real-looking PaymentIntent id");
    }
  });

  await test("updates the given PaymentIntent's metadata with the sanitized stand fields", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", {
      payment_intent_id: "pi_fake123",
      stand_option: "personalized",
      stand_text: "The Smith Family",
      stand_style: "script",
      stand_color: "Navy",
      text_color: "White"
    });
    const res = fakeRes();
    let seenId = null, seenParams = null;
    await updateTestCheckoutIntentMetadataHandler(req, res, async (id, params) => {
      seenId = id;
      seenParams = params;
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(seenId, "pi_fake123");
    assert.strictEqual(seenParams.metadata.stand_option, "personalized");
    assert.strictEqual(seenParams.metadata.stand_text, "The Smith Family");
    assert.strictEqual(seenParams.metadata.stand_style, "script");
    assert.strictEqual(seenParams.metadata.stand_color, "Navy");
    assert.strictEqual(seenParams.metadata.text_color, "White");
  });

  await test("returns 502 when Stripe's own call fails", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", { payment_intent_id: "pi_fake123", stand_option: "standard" });
    const res = fakeRes();
    await updateTestCheckoutIntentMetadataHandler(req, res, async () => { throw new Error("stripe is down"); });
    assert.strictEqual(res.statusCode, 502);
  });

  if (originalKey === undefined) {
    delete process.env.STRIPE_TEST_SECRET_KEY;
  } else {
    process.env.STRIPE_TEST_SECRET_KEY = originalKey;
  }

  console.log(passed + " passed, " + failed + " failed");
  if (failed > 0) process.exitCode = 1;
})();
