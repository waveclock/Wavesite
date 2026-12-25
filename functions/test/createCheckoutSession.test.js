"use strict";

// Exercises the real production checkout handlers directly (fake req/res,
// injected Stripe calls) -- no live Stripe call needed. These mirror
// createTestCheckoutSession/testCheckoutSessionStatus/
// updateTestCheckoutIntentMetadata exactly, except gated on
// STRIPE_LIVE_SECRET_KEY (sk_live_) instead of STRIPE_TEST_SECRET_KEY
// (sk_test_) -- see that comment in index.js for why they're kept as
// fully separate handlers rather than one shared implementation.

const assert = require("assert");
const {
  createCheckoutSessionHandler,
  checkoutSessionStatusHandler,
  updateCheckoutIntentMetadataHandler
} = require("../index.js")._internal;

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
  const originalKey = process.env.STRIPE_LIVE_SECRET_KEY;

  await test("createCheckoutSession rejects a non-POST request", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("GET", {});
    const res = fakeRes();
    await createCheckoutSessionHandler(req, res, async () => { throw new Error("should never be called"); });
    assert.strictEqual(res.statusCode, 405);
  });

  await test("createCheckoutSession refuses to run with no secret key configured", async () => {
    delete process.env.STRIPE_LIVE_SECRET_KEY;
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    let called = false;
    await createCheckoutSessionHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(called, false, "must never create a Checkout Session with no key configured");
  });

  await test("createCheckoutSession refuses to run with a test secret key, even if one were ever set here by mistake", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_test_shouldneverrunwiththis";
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    let called = false;
    await createCheckoutSessionHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(called, false, "must never create a Checkout Session with a non-live key");
  });

  await test("creates a $114 session for the standard stand, referencing the real Waveclock product", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    let seenParams = null;
    await createCheckoutSessionHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "cs_fake_secret", id: "cs_fake_id", payment_intent: "pi_fake_id" };
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(seenParams.line_items[0].price_data.unit_amount, 11400);
    assert.strictEqual(seenParams.line_items[0].price_data.product, "prod_Vlava2Fmoc7hwz");
    assert.strictEqual(seenParams.line_items[0].price_data.product_data, undefined, "live sessions reference the real product, not an ad hoc inline one");
    assert.deepStrictEqual(seenParams.automatic_tax, { enabled: true });
    assert.strictEqual(seenParams.allow_promotion_codes, true, "must accept promo codes the same way the live Payment Link does");
    assert.deepStrictEqual(seenParams.allowed_payment_method_types, ["card"]);
    assert.ok(seenParams.return_url.includes("index.html"), "the real checkout's return_url must point back at index.html, not the test preview page");
  });

  await test("creates a $114 session for a personalized stand -- same price as standard, no surcharge", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("POST", { stand_option: "personalized", stand_text: "Test", stand_color: "Navy", text_color: "White" });
    const res = fakeRes();
    let seenParams = null;
    await createCheckoutSessionHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "cs_fake_secret", id: "cs_fake_id", payment_intent: "pi_fake_id" };
    });
    assert.strictEqual(seenParams.line_items[0].price_data.unit_amount, 11400);
  });

  await test("createCheckoutSession returns 502 when Stripe's own call fails", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    await createCheckoutSessionHandler(req, res, async () => { throw new Error("stripe is down"); });
    assert.strictEqual(res.statusCode, 502);
  });

  await test("checkoutSessionStatus rejects a malformed session id", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("GET", {}, { session_id: "not-a-session-id" });
    const res = fakeRes();
    let called = false;
    await checkoutSessionStatusHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(called, false);
  });

  await test("checkoutSessionStatus refuses to run with no secret key configured", async () => {
    delete process.env.STRIPE_LIVE_SECRET_KEY;
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    let called = false;
    await checkoutSessionStatusHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(called, false);
  });

  await test("checkoutSessionStatus returns the session's status and payment_status", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    let seenId = null;
    await checkoutSessionStatusHandler(req, res, async (id) => {
      seenId = id;
      return { status: "complete", payment_status: "paid", payment_intent: "pi_abc123" };
    });
    assert.strictEqual(seenId, "cs_abc123");
    assert.strictEqual(res.body.status, "complete");
    assert.strictEqual(res.body.paymentStatus, "paid");
    assert.strictEqual(res.body.paymentIntentId, "pi_abc123");
  });

  await test("checkoutSessionStatus adds Google Customer Reviews fields only once a session is actually paid", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    await checkoutSessionStatusHandler(req, res, async () => {
      return {
        id: "cs_abc123",
        status: "complete",
        payment_status: "paid",
        payment_intent: "pi_abc123",
        created: Math.floor(new Date("2026-01-05T12:00:00.000Z").getTime() / 1000), // a Monday
        customer_details: { email: "buyer@example.com" }
      };
    });
    assert.strictEqual(res.body.orderId, "pi_abc123");
    assert.strictEqual(res.body.customerEmail, "buyer@example.com");
    assert.strictEqual(res.body.deliveryCountry, "US");
    // 4 handling + 4 transit = 8 business days from Mon Jan 5 2026, skipping
    // the two weekends in between -> Thu Jan 15 2026.
    assert.strictEqual(res.body.estimatedDeliveryDate, "2026-01-15");
  });

  await test("checkoutSessionStatus omits Google Customer Reviews fields for an unpaid or incomplete session", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    await checkoutSessionStatusHandler(req, res, async () => {
      return { id: "cs_abc123", status: "open", payment_status: "unpaid", payment_intent: null, customer_details: { email: "buyer@example.com" } };
    });
    assert.strictEqual(res.body.orderId, undefined);
    assert.strictEqual(res.body.customerEmail, undefined);
    assert.strictEqual(res.body.deliveryCountry, undefined);
    assert.strictEqual(res.body.estimatedDeliveryDate, undefined);
  });

  await test("checkoutSessionStatus falls back to the session id as the order id if there's no payment intent yet", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    await checkoutSessionStatusHandler(req, res, async () => {
      return { id: "cs_abc123", status: "complete", payment_status: "paid", payment_intent: null, created: Math.floor(Date.now() / 1000), customer_details: { email: "buyer@example.com" } };
    });
    assert.strictEqual(res.body.orderId, "cs_abc123");
  });

  await test("checkoutSessionStatus reports a null customerEmail rather than throwing if customer_details is missing", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    await checkoutSessionStatusHandler(req, res, async () => {
      return { id: "cs_abc123", status: "complete", payment_status: "paid", payment_intent: "pi_abc123", created: Math.floor(Date.now() / 1000) };
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.customerEmail, null);
  });

  await test("checkoutSessionStatus passes through a null payment_intent (deferred until tax can be computed)", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("GET", {}, { session_id: "cs_abc123" });
    const res = fakeRes();
    await checkoutSessionStatusHandler(req, res, async () => {
      return { status: "open", payment_status: "unpaid", payment_intent: null };
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.paymentIntentId, null);
  });

  await test("updateCheckoutIntentMetadata rejects a missing or malformed payment_intent_id", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    for (const body of [{}, { payment_intent_id: "" }, { payment_intent_id: "not-a-real-id" }]) {
      const req = fakeReq("POST", body);
      const res = fakeRes();
      let called = false;
      await updateCheckoutIntentMetadataHandler(req, res, async () => { called = true; });
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(called, false);
    }
  });

  await test("updateCheckoutIntentMetadata refuses to run with a test secret key", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_test_shouldneverrunwiththis";
    const req = fakeReq("POST", { payment_intent_id: "pi_fake123", stand_option: "standard" });
    const res = fakeRes();
    let called = false;
    await updateCheckoutIntentMetadataHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(called, false);
  });

  await test("updateCheckoutIntentMetadata updates the given PaymentIntent's metadata", async () => {
    process.env.STRIPE_LIVE_SECRET_KEY = "sk_live_fake";
    const req = fakeReq("POST", { payment_intent_id: "pi_fake123", stand_option: "personalized", stand_text: "The Smith Family", stand_color: "Navy", text_color: "White" });
    const res = fakeRes();
    let seenId = null, seenParams = null;
    await updateCheckoutIntentMetadataHandler(req, res, async (id, params) => {
      seenId = id;
      seenParams = params;
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(seenId, "pi_fake123");
    assert.strictEqual(seenParams.metadata.stand_text, "The Smith Family");
  });

  if (originalKey === undefined) {
    delete process.env.STRIPE_LIVE_SECRET_KEY;
  } else {
    process.env.STRIPE_LIVE_SECRET_KEY = originalKey;
  }

  console.log(passed + " passed, " + failed + " failed");
  if (failed > 0) process.exitCode = 1;
})();
