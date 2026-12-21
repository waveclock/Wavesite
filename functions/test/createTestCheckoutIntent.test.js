"use strict";

// Exercises createTestCheckoutIntentHandler directly (fake req/res,
// injected PaymentIntent creator) -- no live Stripe call needed. The
// handler backs checkout-preview.html, an UNLINKED page used only to
// test the real Apple Pay / Google Pay sheet against Stripe TEST MODE.
// Field names here (stand_text, stand_lines, stand_style, stand_color,
// text_color) match Stand_live_preview_spec_121426.md exactly, since
// that's what the real print pipeline will eventually read. Most of
// what's worth testing here is the hard refusal to ever run without a
// recognizably-test secret key -- see that guard's own comment in
// index.js for why.

const assert = require("assert");
const { createTestCheckoutIntentHandler } = require("../index.js")._internal;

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
    await createTestCheckoutIntentHandler(req, res, async () => { throw new Error("should never be called"); });
    assert.strictEqual(res.statusCode, 405);
  });

  await test("refuses to run with no secret key configured", async () => {
    delete process.env.STRIPE_TEST_SECRET_KEY;
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    let called = false;
    await createTestCheckoutIntentHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(called, false, "must never create a PaymentIntent with no key configured");
  });

  await test("refuses to run with a live secret key, even if one were ever set here by mistake", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_live_shouldneverrunwiththis";
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    let called = false;
    await createTestCheckoutIntentHandler(req, res, async () => { called = true; });
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(called, false, "must never create a PaymentIntent with a non-test key");
  });

  await test("creates a $114 PaymentIntent for the standard stand", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    let seenParams = null;
    await createTestCheckoutIntentHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "pi_fake_secret" };
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.clientSecret, "pi_fake_secret");
    assert.strictEqual(seenParams.amount, 11400);
    assert.strictEqual(seenParams.currency, "usd");
    assert.deepStrictEqual(seenParams.payment_method_types, ["card"], "must restrict to card -- surfacing bank debit, Amazon Pay, Link, etc. isn't what this preview tests");
    assert.deepStrictEqual(seenParams.automatic_payment_methods, { enabled: false }, "must explicitly disable Dynamic Payment Methods -- Stripe applies it by default even with an explicit payment_method_types list");
    assert.strictEqual(seenParams.metadata.stand_option, "standard");
    assert.strictEqual(seenParams.metadata.stand_text, "");
    assert.strictEqual(seenParams.metadata.stand_lines, 0);
    assert.strictEqual(seenParams.metadata.stand_style, "");
    assert.strictEqual(seenParams.metadata.stand_color, "");
    assert.strictEqual(seenParams.metadata.text_color, "");
  });

  await test("carries personalized stand text, style, and chosen swatch colors into metadata", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", {
      stand_option: "personalized",
      stand_text: "The Smith Family",
      stand_style: "script",
      stand_color: "Navy",
      text_color: "White"
    });
    const res = fakeRes();
    let seenParams = null;
    await createTestCheckoutIntentHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "pi_fake_secret" };
    });
    assert.strictEqual(seenParams.metadata.stand_option, "personalized");
    assert.strictEqual(seenParams.metadata.stand_text, "The Smith Family");
    assert.strictEqual(seenParams.metadata.stand_lines, 1);
    assert.strictEqual(seenParams.metadata.stand_style, "script");
    assert.strictEqual(seenParams.metadata.stand_color, "Navy");
    assert.strictEqual(seenParams.metadata.text_color, "White");
  });

  await test("accepts the two newer stand styles (modern/classic) alongside the original two", async () => {
    for (const style of ["modern", "classic"]) {
      process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
      const req = fakeReq("POST", { stand_option: "personalized", stand_text: "Test", stand_style: style, stand_color: "Navy", text_color: "White" });
      const res = fakeRes();
      let seenParams = null;
      await createTestCheckoutIntentHandler(req, res, async (params) => {
        seenParams = params;
        return { client_secret: "pi_fake_secret" };
      });
      assert.strictEqual(seenParams.metadata.stand_style, style);
    }
  });

  await test("defaults style to block when none or an unrecognized one is sent", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", { stand_option: "personalized", stand_text: "Test", stand_style: "comic sans", stand_color: "Navy", text_color: "White" });
    const res = fakeRes();
    let seenParams = null;
    await createTestCheckoutIntentHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "pi_fake_secret" };
    });
    assert.strictEqual(seenParams.metadata.stand_style, "block");
  });

  await test("reports stand_lines as 2 when the text has a line break", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", { stand_option: "personalized", stand_text: "5-7 Warwick\nGreat Since 2021", stand_color: "Navy", text_color: "White" });
    const res = fakeRes();
    let seenParams = null;
    await createTestCheckoutIntentHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "pi_fake_secret" };
    });
    assert.strictEqual(seenParams.metadata.stand_lines, 2);
    assert.strictEqual(seenParams.metadata.stand_text, "5-7 Warwick\nGreat Since 2021");
  });

  await test("truncates each line to 40 characters and keeps at most 2 lines", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", {
      stand_option: "personalized",
      stand_text: "x".repeat(100) + "\n" + "y".repeat(100) + "\n" + "z".repeat(100),
      stand_color: "Navy",
      text_color: "White"
    });
    const res = fakeRes();
    let seenParams = null;
    await createTestCheckoutIntentHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "pi_fake_secret" };
    });
    const lines = seenParams.metadata.stand_text.split("\n");
    assert.strictEqual(lines.length, 2);
    assert.strictEqual(lines[0].length, 40);
    assert.strictEqual(lines[1].length, 40);
  });

  await test("falls back to Navy/White when an unrecognized color is sent -- never an open free-text relay", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", {
      stand_option: "personalized",
      stand_text: "The Smith Family",
      stand_color: "literally anything the customer typed into devtools",
      text_color: "also anything"
    });
    const res = fakeRes();
    let seenParams = null;
    await createTestCheckoutIntentHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "pi_fake_secret" };
    });
    assert.strictEqual(seenParams.metadata.stand_color, "Navy");
    assert.strictEqual(seenParams.metadata.text_color, "White");
  });

  await test("accepts each of the four swatch choices for both stand color and text color", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const colors = ["Navy", "Marine Blue", "White", "Shark Gray"];
    for (const standColor of colors) {
      for (const textColor of colors) {
        if (standColor === textColor) continue;
        const req = fakeReq("POST", { stand_option: "personalized", stand_text: "Test", stand_color: standColor, text_color: textColor });
        const res = fakeRes();
        let seenParams = null;
        await createTestCheckoutIntentHandler(req, res, async (params) => {
          seenParams = params;
          return { client_secret: "pi_fake_secret" };
        });
        assert.strictEqual(seenParams.metadata.stand_color, standColor);
        assert.strictEqual(seenParams.metadata.text_color, textColor);
      }
    }
  });

  await test("never lets stand_color and text_color match, even if the client sends the same value for both", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", { stand_option: "personalized", stand_text: "Test", stand_color: "Navy", text_color: "Navy" });
    const res = fakeRes();
    let seenParams = null;
    await createTestCheckoutIntentHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "pi_fake_secret" };
    });
    assert.notStrictEqual(seenParams.metadata.stand_color, seenParams.metadata.text_color);
  });

  await test("ignores stand text/style/colors when the standard (non-personalized) stand is chosen", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", { stand_option: "standard", stand_text: "Should be dropped", stand_style: "script", stand_color: "Navy", text_color: "White" });
    const res = fakeRes();
    let seenParams = null;
    await createTestCheckoutIntentHandler(req, res, async (params) => {
      seenParams = params;
      return { client_secret: "pi_fake_secret" };
    });
    assert.strictEqual(seenParams.metadata.stand_text, "");
    assert.strictEqual(seenParams.metadata.stand_lines, 0);
    assert.strictEqual(seenParams.metadata.stand_style, "");
    assert.strictEqual(seenParams.metadata.stand_color, "");
    assert.strictEqual(seenParams.metadata.text_color, "");
  });

  await test("returns 502 when Stripe's own call fails", async () => {
    process.env.STRIPE_TEST_SECRET_KEY = "sk_test_fake";
    const req = fakeReq("POST", { stand_option: "standard" });
    const res = fakeRes();
    await createTestCheckoutIntentHandler(req, res, async () => { throw new Error("stripe is down"); });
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
