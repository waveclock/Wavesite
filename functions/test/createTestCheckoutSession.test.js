"use strict";

// Exercises createTestCheckoutSessionHandler and testCheckoutSessionStatusHandler
// directly (fake req/res, injected Stripe calls) -- no live Stripe call needed.
// These back checkout-preview.html's Checkout-Sessions-based rewrite, which
// replaced the bare PaymentIntent + Elements flow because the real production
// checkout (the live Payment Link) has Stripe Tax enabled, and Stripe Tax
// isn't available through a hand-rolled PaymentIntent integration.

const assert = require("assert");
const { createTestCheckoutSessionHandler, testCheckoutSessionStatusHandler } = require("../index.js")._internal;

function fakeReq(method, body, query) {
  return { method, body, query: query || {}, get: () => "https://waveclock.net" };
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

  await test("createTestCheckoutSession rejects a non-POST request", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("GET", {});
    const res = fakeRes();
    await createTestCheckoutSessionHandler(req, res, async () => { throw new Error("should never be called"); });
    assert.strictEqual(res.statusCode, 405);
  });

  await test("createTestCheckoutSession refuses to run with no secret key configured", async () => {
    delete process.env.STRIPE_TEST_SECRET_KEY;
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    let called = false;
    await createTestCheckoutSessionHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(called, false, "must never create a Checkout Session with no key configured");
  });

  await test("createTestCheckoutSession refuses to run with a live secret key, even if one were ever set here by mistake", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_live_shouldneverrunwiththis";
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    let called = false;
    await createTestCheckoutSessionHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(called, false, "must never create a Checkout Session with a non-test key");
  });

  await test("creates a $114 elements-mode Checkout Session with tax and card-only methods", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    let seenParams = null;
    await createTestCheckoutSessionHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "cs_fake_secret", id: "cs_fake_id", payment_intent: "pi_fake_id" };
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.clientSecret, "cs_fake_secret");
    assert.strictEqual(res.body.sessionId, "cs_fake_id");
    assert.strictEqual(res.body.paymentIntentId, "pi_fake_id");
    assert.strictEqual(seenParams.ui_mode, "elements");
    assert.strictEqual(seenParams.mode, "payment");
    assert.strictEqual(seenParams.line_items[0].price_data.unit_amount, 11400);
    assert.strictEqual(seenParams.line_items[0].price_data.currency, "usd");
    assert.deepStrictEqual(seenParams.automatic_tax, { enabled: true }, "must collect sales tax the same way the live Payment Link does");
    assert.strictEqual(seenParams.allow_promotion_codes, true, "must accept promo codes the same way the live Payment Link does");
    assert.deepStrictEqual(seenParams.allowed_payment_method_types, ["card"]);
    assert.ok(seenParams.return_url.includes("{CHECKOUT_SESSION_ID}"), "return_url must carry the session-id template variable");
    assert.strictEqual(seenParams.payment_intent_data.metadata.stand_option, "standard");
  });

  await test("createTestCheckoutSession carries personalized stand metadata the same way createTestCheckoutIntent does", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", { stand_option: "personalized", stand_text: "The Smith Family", stand_style: "script", stand_color: "Navy", text_color: "White" });
    const res = fakeRes();
    let seenParams = null;
    await createTestCheckoutSessionHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "cs_fake_secret", id: "cs_fake_id", payment_intent: "pi_fake_id" };
    });
    assert.strictEqual(seenParams.payment_intent_data.metadata.stand_option, "personalized");
    assert.strictEqual(seenParams.line_items[0].price_data.unit_amount, 11400, "personalized stand costs the same as standard, no surcharge");
    assert.strictEqual(seenParams.payment_intent_data.metadata.stand_text, "The Smith Family");
    assert.strictEqual(seenParams.payment_intent_data.metadata.stand_style, "script");
  });

  await test("createTestCheckoutSession returns 502 when Stripe's own call fails", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    await createTestCheckoutSessionHandler(req, res, async () => { throw new Error("stripe is down"); });
    assert.strictEqual(res.statusCode, 502);
  });

  await test("testCheckoutSessionStatus rejects a malformed session id", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("GET", {}, { session_id: "not-a-session-id" });
    const res = fakeRes();
    let called = false;
    await testCheckoutSessionStatusHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(called, false);
  });

  await test("testCheckoutSessionStatus refuses to run with no secret key configured", async () => {
    delete process.env.STRIPE_TEST_SECRET_KEY;
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    let called = false;
    await testCheckoutSessionStatusHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(called, false);
  });

  await test("testCheckoutSessionStatus returns the session's status and payment_status", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    let seenId = null;
    await testCheckoutSessionStatusHandler(req, res, async (id) => {
      seenId = id;
      return { status: "complete", payment_status: "paid", payment_intent: "pi_abc123" };
    });
    assert.strictEqual(seenId, "cs_abc123");
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "complete");
    assert.strictEqual(res.body.paymentStatus, "paid");
    assert.strictEqual(res.body.paymentIntentId, "pi_abc123");
  });

  await test("testCheckoutSessionStatus adds Google Customer Reviews fields only once a session is actually paid", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    await testCheckoutSessionStatusHandler(req, res, async () => {
      return {
        id: "cs_abc123",
        status: "complete",
        payment_status: "paid",
        payment_intent: "pi_abc123",
        created: Math.floor(new Date("2026-01-05T12:00:00.000Z").getTime() / 1000),
        customer_details: { email: "buyer@example.com" }
      };
    });
    assert.strictEqual(res.body.orderId, "pi_abc123");
    assert.strictEqual(res.body.customerEmail, "buyer@example.com");
    assert.strictEqual(res.body.deliveryCountry, "US");
    assert.strictEqual(res.body.estimatedDeliveryDate, "2026-01-15");
  });

  await test("testCheckoutSessionStatus omits Google Customer Reviews fields for an unpaid session", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    await testCheckoutSessionStatusHandler(req, res, async () => {
      return { id: "cs_abc123", status: "open", payment_status: "unpaid", payment_intent: null };
    });
    assert.strictEqual(res.body.orderId, undefined);
    assert.strictEqual(res.body.estimatedDeliveryDate, undefined);
  });

  await test("testCheckoutSessionStatus passes through a null payment_intent (deferred until tax can be computed)", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    await testCheckoutSessionStatusHandler(req, res, async () => {
      return { status: "open", payment_status: "unpaid", payment_intent: null };
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.paymentIntentId, null);
  });

  await test("testCheckoutSessionStatus returns 502 when Stripe's own call fails", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    await testCheckoutSessionStatusHandler(req, res, async () => { throw new Error("stripe is down"); });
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
