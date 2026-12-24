"use strict";

// A simple Storage-backed fixed-window rate limiter -- this project has no
// Firestore and no in-memory store shared across instances (each Cloud
// Functions instance is its own process, and can be cold-started at any
// time), so Storage is the only place a counter can live long enough to be
// useful. Used by inkBlotProxyHandler (functions/index.js) to cap how many
// billable Vertex AI calls one caller can trigger -- NOT a precise/atomic
// limiter: concurrent requests from the same key within the same window can
// both read the same count before either writes it back, so a determined
// caller could exceed `max` by a small margin. That's an acceptable
// trade-off for a cost ceiling (vs. a hard security boundary), not worth a
// real locking scheme here.
async function checkRateLimit(bucket, key, { max, windowMs, now }) {
  const path = "rateLimits/" + key + ".json";
  const file = bucket.file(path);

  let state = null;
  try {
    const [buf] = await file.download();
    state = JSON.parse(buf.toString("utf8"));
  } catch (err) {
    if (err.code !== 404) throw err;
  }

  if (!state || now - state.windowStart >= windowMs) {
    state = { windowStart: now, count: 0 };
  }

  if (state.count >= max) {
    return { allowed: false, retryAfterMs: state.windowStart + windowMs - now };
  }

  state.count += 1;
  await file.save(Buffer.from(JSON.stringify(state)), { contentType: "application/json" });
  return { allowed: true };
}

module.exports = { checkRateLimit };
