// ============================================================================
// The "pick -> set up -> done" custom-screen flow. See index.html's top
// comment for how this replaced the original single-page editor (now
// archived at ../design-v1-archive/index.html). Reads and writes the
// exact same Storage paths the original editor used, and reuses its
// rendering code via ./renderers.js (hand-copied here, not imported,
// since this codebase has no shared build step between static pages).
// "Draw your own" doesn't reimplement the canvas editor either -- it's
// its own hand-copied standalone page, draw.html, rather than a tab out
// to the archived original.
// ============================================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getStorage, ref, uploadBytes, deleteObject } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
import * as R from "./renderers.js";
import { LOCAL_INFO_CARDS, buildLocalInfoMeta, drawLoadingCard as drawLocalInfoLoadingCard } from "./local-info-cards.js";

const firebaseConfig = {
  apiKey: "AIzaSyCm6S3mhAmLobxa5ID3uW6IUJTBcwK_zwM",
  authDomain: "waveclock.firebaseapp.com",
  projectId: "waveclock",
  storageBucket: "waveclock.firebasestorage.app",
  messagingSenderId: "668302334840",
  appId: "1:668302334840:web:6a18ae2df23455e9dc468d"
};
const app = initializeApp(firebaseConfig);
const storage = getStorage(app);

const params = new URLSearchParams(window.location.search);
const deviceId = params.get("id");

const deviceTagEl = document.getElementById("deviceTag");
const backToManageLink = document.getElementById("backToManageLink");
const appEl = document.getElementById("app");

if (backToManageLink) backToManageLink.href = "../manage/?id=" + encodeURIComponent(deviceId || "");

// ================= Generic Storage helpers (same paths/shapes as
// design-v1-archive/index.html -- see screenDesignPaths there for the full
// reasoning on why screen 1 dual-writes a legacy unsuffixed path). =====

function screenDesignPaths(screenNum, suffix) {
  if (screenNum === 1) return ["designs/" + deviceId + suffix, "designs/" + deviceId + "_1" + suffix];
  return ["designs/" + deviceId + "_" + screenNum + suffix];
}

async function uploadToScreenPaths(screenNum, suffix, blob) {
  const paths = screenDesignPaths(screenNum, suffix);
  await uploadBytes(ref(storage, paths[0]), blob);
  for (const path of paths.slice(1)) {
    try {
      await uploadBytes(ref(storage, path), blob);
    } catch (err) {
      console.error("Couldn't write the new multi-screen path " + path + ":", err);
    }
  }
}

// These two files are only ever read back as a web preview thumbnail or
// redrawn stretched to R.CANVAS_WIDTH/HEIGHT (see fetchExistingBaseImage's
// two callers) -- never at native resolution -- so halving the pixel
// dimensions before encoding keeps them comfortably under Firebase
// Storage's public-upload size limit for a highly detailed or heavily
// zoomed photo, without the physical clock (which reads the separately
// uploaded, full-resolution .bin) ever seeing the difference.
function toPreviewPngBlob(sourceCanvas) {
  const small = document.createElement("canvas");
  small.width = Math.round(sourceCanvas.width / 2);
  small.height = Math.round(sourceCanvas.height / 2);
  small.getContext("2d").drawImage(sourceCanvas, 0, 0, small.width, small.height);
  return new Promise((resolve) => small.toBlob(resolve, "image/png"));
}

async function deleteFromScreenPaths(screenNum, suffix) {
  await Promise.all(screenDesignPaths(screenNum, suffix).map((path) => deleteObject(ref(storage, path)).catch(() => {})));
}

function primaryPreviewPath(screenNum) {
  return screenNum === 1 ? ("designs/" + deviceId + ".png") : ("designs/" + deviceId + "_" + screenNum + ".png");
}

function primaryDynamicMetaPath(screenNum) {
  return screenNum === 1 ? ("designs/" + deviceId + "-dynamic.json") : ("designs/" + deviceId + "_" + screenNum + "-dynamic.json");
}

function primaryBasePngPath(screenNum) {
  return screenNum === 1 ? ("designs/" + deviceId + "-base.png") : ("designs/" + deviceId + "_" + screenNum + "-base.png");
}

// The countdown photo/icon is composited into the "-base.png" layer at
// publish time and never kept anywhere else -- a caller that re-publishes
// without a freshly picked photo (Home's "Send now", or re-entering the
// setup step without changing the photo) fetches that same base image
// back and reuses it as-is, instead of silently publishing over it with
// a blank background.
async function fetchExistingBaseImage(screenNum) {
  try {
    const path = encodeURIComponent(primaryBasePngPath(screenNum));
    const url = "https://firebasestorage.googleapis.com/v0/b/" + firebaseConfig.storageBucket + "/o/" + path + "?alt=media";
    const resp = await R.withTimeout(fetch(url), 10000);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = URL.createObjectURL(blob);
    });
  } catch (err) {
    console.error("Couldn't fetch the existing base image for slot " + screenNum + ":", err);
    return null;
  }
}

// wrapMaxWidth is always saved as whichever of countdownTextLayout(true/
// false)'s two fixed widths was in effect when a countdown was last
// published -- comparing against the "had a photo or icon" one tells us
// that without needing a dedicated field of its own.
function countdownHadPhotoOrIcon(meta) {
  return !!meta && typeof meta.wrapMaxWidth === "number" && meta.wrapMaxWidth === countdownTextLayout(true).maxWidth;
}

// Mirrors settings/index.html's own defaults exactly -- see
// design-v1-archive/index.html's identical SETTINGS_DEFAULTS for why every one of
// these fields must always be present (the firmware's parser rejects the
// WHOLE payload otherwise, not just whatever's missing).
const SETTINGS_DEFAULTS = {
  cycleMode: "1MIN",
  showWaveForecast: true,
  showWeatherForecast: true,
  showBeach: true,
  showLifeguard: true,
  showCustomScreen: true,
  showCustomScreen1: true,
  showCustomScreen2: true,
  showCustomScreen3: false,
  sunsetAllDay: false,
  sunsetReminder: "NONE"
};

async function fetchSettings() {
  try {
    return await R.fetchJsonFromStorage("settings/" + deviceId + ".json", 12000);
  } catch (err) {
    console.error("Couldn't load settings (using defaults):", err);
    return null;
  }
}

async function updateSettingsField(field, value, currentSettingsCache) {
  let current = currentSettingsCache;
  if (!current) {
    try {
      current = await R.fetchJsonFromStorage("settings/" + deviceId + ".json", 12000);
    } catch (err) {
      console.error("Couldn't read existing settings before updating " + field + ":", err);
    }
  }
  const payload = Object.assign({}, SETTINGS_DEFAULTS, current || {}, { [field]: value });
  payload.showCustomScreen = payload.showCustomScreen1;
  const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
  await uploadBytes(ref(storage, "settings/" + deviceId + ".json"), blob);
  return payload;
}

function rotationField(screenNum) {
  return "showCustomScreen" + screenNum;
}

// ================= Lightweight analytics -- own storage path, fully
// decoupled from settings/{id}.json so a new field here can never make
// the firmware reject that file (see updateSettingsField's own warning).
// One small JSON file per event rather than a read-modify-write log, so
// concurrent events from the same device never race each other. =====

async function logFunnelEvent(event, extra) {
  if (!deviceId) return;
  try {
    const payload = Object.assign({ event, at: new Date().toISOString() }, extra || {});
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    await uploadBytes(ref(storage, "analytics/" + deviceId + "/" + Date.now() + "-" + event + ".json"), blob);
  } catch (err) {
    console.error("Couldn't log funnel event " + event + " (non-critical):", err);
  }
}

async function markHasCustomScreen() {
  if (!deviceId) return;
  try {
    const path = "analytics/" + deviceId + "-flags.json";
    let current = null;
    try { current = await R.fetchJsonFromStorage(path, 8000); } catch (err) { /* treat as none yet */ }
    if (current && current.hasCustomScreen) return; // already recorded
    const payload = Object.assign({}, current || {}, { hasCustomScreen: true, firstCustomScreenAt: (current && current.firstCustomScreenAt) || new Date().toISOString() });
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    await uploadBytes(ref(storage, path), blob);
  } catch (err) {
    console.error("Couldn't record hasCustomScreen flag (non-critical):", err);
  }
}

// ================= Screen-type registry =================
// One entry per quick-pick option. `availableIf(ctx)` gates by device
// (e.g. Ocean City-only), `needsSetup` drives whether it gets a wizard
// step, `thumb(ctx2d, w, h)` draws a small STATIC illustrative icon for
// the pick/swap grids (no live data fetch there -- see the Setup step
// and Home view for the real, live-data preview once a type is actually
// chosen). Adding another quick-pick type later means adding one more
// entry here, per the handoff doc's own ask.
const REGISTRY = [
  {
    id: "beachBuddy", name: "Beach Buddy", category: "sky",
    description: "A character that changes with the tide & weather",
    needsSetup: false, availableIf: () => true,
    thumb: imageThumb("beachBuddy")
  },
  {
    id: "countdown", name: "Big day countdown", category: "photos",
    description: "Summer, a trip, a birthday — with your own photo",
    needsSetup: true, setupKind: "countdown", availableIf: () => true,
    thumb: imageThumb("countdown")
  },
  {
    id: "team", name: "Your team's next game", category: "sports",
    description: "Days to kickoff or first pitch, then game details",
    needsSetup: true, setupKind: "team", availableIf: () => true,
    thumb: imageThumb("team")
  },
  {
    id: "ocnjEvents", name: "Ocean City this week", category: "local",
    description: "Boardwalk & town events, updated daily",
    needsSetup: false, badgeExtra: "Ocean City clocks only",
    availableIf: (device) => isOceanCityDevice(device),
    thumb: imageThumb("ocnjEvents")
  },
  {
    id: "tideTimeline", name: "Sun, Moon & Tide", category: "sky",
    description: "Today's sunrise, moon phase & tides on one timeline",
    needsSetup: true, setupKind: "tideTimeline", availableIf: () => true,
    thumb: imageThumb("tideTimeline")
  },
  {
    id: "uploadPhoto", name: "Upload a photo", category: "photos",
    description: "Turn a photo into line art for the display",
    needsSetup: true, setupKind: "uploadPhoto", availableIf: () => true,
    thumb: imageThumb("uploadPhoto")
  },
  {
    id: "drawOwn", name: "Draw your own", category: "photos",
    description: "Sketch, add text, or turn a photo into line art",
    needsSetup: true, setupKind: "external", availableIf: () => true,
    thumb: imageThumb("drawOwn")
  },
  {
    id: "browseMore", name: "Other screen options",
    description: "Headlines, local info, more sports & more",
    needsSetup: true, setupKind: "browseGallery", availableIf: () => true,
    thumb: drawOtherScreensThumb
  }
];

function registryById(id) { return REGISTRY.find((r) => r.id === id) || null; }

// Setup kinds that hand off elsewhere instead of finishing inside the
// wizard itself -- always sorted to the end of setupQueue (see onPickNext).
const LAST_SETUP_IDS = ["drawOwn", "browseMore"];

// ================= Real-screen preview images =================
// Beach Buddy, Team, and Sun/Moon/Tide's grid thumbnails are actual
// captured renders of those cards (792x272, same as the real panel) --
// swapped in for the earlier hand-drawn placeholder icons so the pick
// and swap-gallery grids show customers what they'll really get.
const PREVIEW_IMAGES = {};
function preloadPreviewImage(key, src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { PREVIEW_IMAGES[key] = img; resolve(); };
    img.onerror = () => resolve(); // thumbnail just stays blank -- never blocks the page on a missing asset
    img.src = src;
  });
}
function imageThumb(key) {
  return (ctx, w, h) => {
    const img = PREVIEW_IMAGES[key];
    if (img) ctx.drawImage(img, 0, 0, w, h);
  };
}

// "Other screen options" represents the whole gallery (headlines, local
// info, more sports...), not one specific screen -- a banner + a handful
// of small representative icons instead of a captured real-screen render.
function drawOtherScreensThumb(ctx, w, h) {
  const bannerH = Math.round(h * 0.42);
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, bannerH);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
  ctx.font = Math.round(h * 0.16) + "px 'Bungee', sans-serif";
  ctx.fillText("MORE SCREENS", w / 2, bannerH / 2 + Math.round(h * 0.055));

  const icons = [drawOtherScreensNewsIcon, drawOtherScreensBallIcon, drawOtherScreensFlagIcon, drawOtherScreensWaveIcon];
  const colW = w / icons.length;
  const iconY = bannerH + (h - bannerH) / 2;
  ctx.fillStyle = "#000";
  ctx.strokeStyle = "#000";
  icons.forEach((draw, i) => draw(ctx, colW * i + colW / 2, iconY, h));
}
function drawOtherScreensNewsIcon(ctx, cx, cy, h) {
  const s = h * 0.1;
  ctx.lineWidth = Math.max(1.5, h * 0.02);
  ctx.strokeRect(cx - s, cy - s * 0.8, s * 2, s * 1.6);
  [-0.35, 0, 0.35].forEach((f) => {
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.6, cy + s * f);
    ctx.lineTo(cx + s * 0.6, cy + s * f);
    ctx.stroke();
  });
}
function drawOtherScreensBallIcon(ctx, cx, cy, h) {
  const r = h * 0.11;
  ctx.lineWidth = Math.max(1.5, h * 0.018);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r); ctx.stroke();
}
function drawOtherScreensFlagIcon(ctx, cx, cy, h) {
  const w = h * 0.16, fh = h * 0.12;
  ctx.lineWidth = Math.max(1.5, h * 0.018);
  ctx.beginPath(); ctx.moveTo(cx - w / 2, cy - fh); ctx.lineTo(cx - w / 2, cy + fh); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, cy - fh);
  ctx.lineTo(cx + w / 2, cy - fh * 0.6);
  ctx.lineTo(cx - w / 2, cy - fh * 0.2);
  ctx.closePath();
  ctx.fill();
}
function drawOtherScreensWaveIcon(ctx, cx, cy, h) {
  const w = h * 0.22;
  ctx.lineWidth = Math.max(1.5, h * 0.02);
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, cy + h * 0.03);
  ctx.quadraticCurveTo(cx - w / 4, cy - h * 0.06, cx, cy + h * 0.03);
  ctx.quadraticCurveTo(cx + w / 4, cy + h * 0.1, cx + w / 2, cy + h * 0.03);
  ctx.stroke();
}

function isOceanCityDevice(device) {
  const name = device && device.location && device.location.name;
  return !!(name && /ocean city/i.test(name));
}

function defaultSuggestionIds(device) {
  return ["beachBuddy", "team", isOceanCityDevice(device) ? "ocnjEvents" : "tideTimeline"];
}

// ================= App state =================
const state = {
  deviceId,
  location: null, // {lat, lon, stationId, name} or null
  settings: null,
  slots: [null, { dynamicMeta: null, hasPng: false, pngUrl: null }, { dynamicMeta: null, hasPng: false, pngUrl: null }, { dynamicMeta: null, hasPng: false, pngUrl: null }],
  view: "loading", // loading | pick | setup | home | gallery
  pickSelections: [], // ordered array of registry ids, max 3
  setupQueue: [], // array of registry ids needing setup, in slot order
  setupIndex: 0,
  setupAnswers: {}, // id -> answer data
  gallerySlot: null, // which slot number the gallery is replacing
  galleryFilter: "all",
  // Replacing or editing ONE slot (Swap screen / Edit) no longer writes
  // to the server the moment that flow finishes -- it computes the new
  // design and stashes it here instead, so Home can show it as a
  // pending preview and the person can look at everything together
  // before one real "Save changes" commits it all. Keyed by slot number
  // (1-3): { entryId, dynamicMeta, full, base } (full/base are the same
  // canvases finishPublish would otherwise upload). The very first
  // "Pick 3 screens" wizard is NOT staged -- it already defers to one
  // combined send at its own final step, so it keeps publishing
  // immediately there, same as always.
  stagedSlots: {},
  // Pending settings.json field changes (currently just the per-slot
  // rotation toggles) not yet written to the server -- same staging
  // idea as stagedSlots, committed together by the same Save action.
  stagedSettings: {},
  // Set around a single-slot publish call so finishPublish below knows
  // to stage instead of upload, and which registry id it's staging for.
  stagingMode: false,
  stagingEntryId: null
};

function hasPendingChanges() {
  return Object.keys(state.stagedSlots).length > 0 || Object.keys(state.stagedSettings).length > 0;
}

function deviceCtx() { return { location: state.location, settings: state.settings }; }

// ================= Boot =================
async function loadSlotState(screenNum) {
  const slot = { dynamicMeta: null, hasPng: false, pngUrl: null };
  try {
    slot.dynamicMeta = await R.fetchJsonFromStorage(primaryDynamicMetaPath(screenNum), 10000);
  } catch (err) {
    console.error("Couldn't check slot " + screenNum + "'s dynamic meta:", err);
  }
  try {
    const path = encodeURIComponent(primaryPreviewPath(screenNum));
    // Cache-busted -- re-reading this same path right after a save just
    // overwrote it can otherwise return a stale cached copy from the
    // browser or Google's own CDN in front of Storage's public download
    // URLs, showing the old image as if the save hadn't taken effect.
    const url = "https://firebasestorage.googleapis.com/v0/b/" + firebaseConfig.storageBucket + "/o/" + path + "?alt=media&_cb=" + Date.now();
    const resp = await R.withTimeout(fetch(url), 10000);
    if (resp.ok) {
      const blob = await resp.blob();
      slot.hasPng = true;
      slot.pngUrl = URL.createObjectURL(blob);
    }
  } catch (err) {
    console.error("Couldn't load slot " + screenNum + "'s preview image:", err);
  }
  return slot;
}

// ================= draw.html handoff =================
// draw.html's own "Select as screen N" button stages its result the same
// way everything else here does, but it's a separate page load with no
// shared in-memory state -- it hands its result off via sessionStorage
// instead (one tab, one trip, never meant to outlive this visit) and this
// page picks it up on the next boot().
function drawHandoffKey(slotNum) {
  return "wc_draw_stage_" + deviceId + "_" + slotNum;
}

function loadImageToCanvas(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
      canvas.getContext("2d").drawImage(img, 0, 0);
      resolve(canvas);
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

async function consumeDrawHandoffs() {
  for (const slotNum of [1, 2, 3]) {
    const key = drawHandoffKey(slotNum);
    const raw = sessionStorage.getItem(key);
    if (!raw) continue;
    sessionStorage.removeItem(key);
    try {
      const payload = JSON.parse(raw);
      const full = await loadImageToCanvas(payload.previewDataUrl);
      // previewDataUrl already has any inversion baked into its pixels for
      // display -- but packing needs the RAW canvas plus an explicit
      // inverted flag (see finishPublish's packSource comment), so only
      // when actually inverted is a second, non-flipped copy sent along;
      // otherwise the two are pixel-identical and `full` doubles as both.
      const packSourceCanvas = payload.packSourceDataUrl ? await loadImageToCanvas(payload.packSourceDataUrl) : full;
      const base = payload.baseDataUrl ? await loadImageToCanvas(payload.baseDataUrl) : null;
      state.stagedSlots[slotNum] = {
        entryId: null, dynamicMeta: payload.dynamicMeta || null, full, base,
        packSource: { canvas: packSourceCanvas, inverted: !!payload.inverted }
      };
      state.stagedSettings[rotationField(slotNum)] = true;
    } catch (err) {
      console.error("Couldn't load the drawing just finished for slot " + slotNum + ":", err);
    }
  }
}

async function boot() {
  if (!deviceId) {
    deviceTagEl.textContent = "No device ID found in link";
    deviceTagEl.classList.add("error");
    appEl.innerHTML = '<p class="status-msg error">This link is missing your device ID &mdash; scan the QR code on your Wave Clock to get a working link.</p>';
    return;
  }
  appEl.innerHTML = '<p class="status-msg">Loading your clock&rsquo;s screens&hellip;</p>';

  const [location, settings, slot1, slot2, slot3] = await Promise.all([
    R.resolveTideLocation(deviceId).catch((err) => { console.error("Couldn't resolve device location:", err); return null; }),
    fetchSettings(),
    loadSlotState(1), loadSlotState(2), loadSlotState(3),
    preloadPreviewImage("beachBuddy", "./previews/beach-buddy.png"),
    preloadPreviewImage("team", "./previews/team.png"),
    preloadPreviewImage("tideTimeline", "./previews/tide-timeline.png"),
    preloadPreviewImage("uploadPhoto", "./previews/upload-photo.png"),
    preloadPreviewImage("countdown", "./previews/countdown.png"),
    preloadPreviewImage("ocnjEvents", "./previews/ocnj-events.png"),
    preloadPreviewImage("drawOwn", "./previews/draw-own.png")
  ]);
  state.location = location;
  state.settings = settings;
  state.slots = [null, slot1, slot2, slot3];
  await consumeDrawHandoffs();

  logFunnelEvent("page_opened");

  const forcedView = params.get("view");
  const hasAnyScreen = [1, 2, 3].some((n) => state.slots[n].hasPng);
  if (forcedView === "pick" || !hasAnyScreen) {
    state.pickSelections = defaultSuggestionIds(deviceCtx()).filter((id) => {
      const entry = registryById(id);
      return entry && entry.availableIf(deviceCtx());
    });
    setView("pick");
  } else {
    setView("home");
  }
}

// ================= Router =================
function setView(view) {
  state.view = view;
  render();
}

function render() {
  // Setup is the only view tied to one specific slot -- its own
  // renderSetup() fills this back in with which one. Cleared here first
  // so it doesn't linger from a previous Setup step after navigating
  // away from it.
  deviceTagEl.textContent = "";
  if (state.view === "pick") return renderPick();
  if (state.view === "setup") return renderSetup();
  if (state.view === "home") return renderHome();
  if (state.view === "gallery") return renderGallery();
}

// ================= Shared thumbnail helper =================
function paintThumb(canvas, entry) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  if (entry && entry.thumb) {
    try { entry.thumb(ctx, w, h); } catch (err) { console.error("Thumbnail draw failed for " + entry.id + ":", err); }
  }
}

function paintAllThumbs(root) {
  root.querySelectorAll("canvas[data-thumb]").forEach((canvas) => {
    const entry = registryById(canvas.dataset.thumb);
    paintThumb(canvas, entry);
  });
}

// ================= Pick view =================
function pickSlotNumber(id) {
  const idx = state.pickSelections.indexOf(id);
  return idx === -1 ? null : idx + 1;
}

function togglePick(id) {
  const entry = registryById(id);
  if (!entry) return;
  const idx = state.pickSelections.indexOf(id);
  if (idx !== -1) {
    state.pickSelections.splice(idx, 1);
  } else if (state.pickSelections.length < 3) {
    state.pickSelections.push(id);
  } else {
    // 4th tap: replace the last pick, per the handoff's own call on that
    // ambiguity ("replace the last pick, or show 'Pick up to 3' -- do
    // something clear"), rather than silently doing nothing.
    state.pickSelections.pop();
    state.pickSelections.push(id);
  }
  renderPick();
}

function renderPick() {
  const device = deviceCtx();
  const pickable = REGISTRY.filter((r) => r.availableIf(device));

  const locationLine = state.location && state.location.name
    ? "Showing screens for " + state.location.name
    : "Set a device location (see Manage) to unlock local screens";

  const cardsHtml = pickable.map((entry) => {
    const slotNum = pickSlotNumber(entry.id);
    const selected = slotNum !== null;
    const badgeHtml = selected ? '<span class="slot-badge">' + slotNum + "</span>" : "";
    const dashedCls = entry.dashed ? " dashed" : "";
    const previewHtml = entry.dashed
      ? '<div class="dashed-icon" style="height:56px;display:flex;align-items:center;justify-content:center;"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l4-1 11-11-3-3L5 16l-1 4z"/><path d="M14 7l3 3"/></svg></div>'
      : '<div class="pick-preview"><canvas data-thumb="' + entry.id + '" width="300" height="103"></canvas></div>';
    const badgeLine = entry.badgeExtra
      ? '<span class="pick-card-badge oc">' + entry.badgeExtra + "</span>"
      : (entry.needsSetup
        ? '<span class="pick-card-badge setup">● Quick setup</span>'
        : '<span class="pick-card-badge ready">✓ No setup needed</span>');
    return '<button type="button" class="pick-card' + dashedCls + (selected ? " selected" : "") + '" data-pick="' + entry.id + '">'
      + badgeHtml + previewHtml
      + '<span class="pick-card-title">' + entry.name + "</span>"
      + '<span class="pick-card-desc">' + entry.description + "</span>"
      + badgeLine
      + "</button>";
  }).join("");

  const pickedCount = state.pickSelections.length;
  const needsSetupCount = state.pickSelections.filter((id) => registryById(id) && registryById(id).needsSetup).length;
  const nextLabel = pickedCount < 3
    ? pickedCount + " of 3 picked"
    : (needsSetupCount === 0 ? "Send to my clock" : pickedCount + " of 3 picked · " + needsSetupCount + " need a quick setup → Next: set them up");

  appEl.innerHTML = ''
    + '<h1 class="v2-title">Pick 3 screens for your clock</h1>'
    + '<p class="v2-subtitle">They take turns on the display and update themselves.</p>'
    + '<div class="loc-row"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>' + locationLine + "</div>"
    + '<div class="pick-grid">' + cardsHtml + "</div>"
    + '<div class="sticky-bar">'
    + '<span class="sticky-bar-note">' + nextLabel + "</span>"
    + '<div class="sticky-bar-row"><button type="button" class="big-btn" id="pickNextBtn"' + (pickedCount < 3 ? " disabled" : "") + ">"
    + (needsSetupCount === 0 && pickedCount === 3 ? "Send to my clock" : "Next: set them up →")
    + "</button></div>"
    + "</div>";

  paintAllThumbs(appEl);

  appEl.querySelectorAll("[data-pick]").forEach((btn) => {
    btn.addEventListener("click", () => togglePick(btn.dataset.pick));
  });
  const nextBtn = document.getElementById("pickNextBtn");
  if (nextBtn) nextBtn.addEventListener("click", onPickNext);
}

function onPickNext() {
  if (state.pickSelections.length < 3) return;
  logFunnelEvent("pick_step_completed", { picks: state.pickSelections.slice() });
  state.setupQueue = state.pickSelections.filter((id) => registryById(id) && registryById(id).needsSetup);
  // "Draw your own" and "Other screen options" always go last: neither
  // finishes inside this wizard the normal way (one hands off to its own
  // standalone page, see renderExternalStep; the other opens the gallery
  // itself, see renderBrowseGalleryStep), so everything else should be
  // set up and sent first.
  state.setupQueue.sort((a, b) => (LAST_SETUP_IDS.includes(a) ? 1 : 0) - (LAST_SETUP_IDS.includes(b) ? 1 : 0));
  state.setupIndex = 0;
  state.setupAnswers = {};
  if (state.setupQueue.length === 0) {
    sendAllPicksToClock();
  } else {
    setView("setup");
  }
}

// Writes every picked, zero-setup screen straight to its slot (slot order
// = pick order) and jumps to Home -- the "N = 0" skip-setup path.
async function sendAllPicksToClock() {
  appEl.innerHTML = '<p class="status-msg">Sending to your clock&hellip;</p>';
  for (let i = 0; i < state.pickSelections.length; i++) {
    const slotNum = i + 1;
    try {
      await publishRegistryChoice(registryById(state.pickSelections[i]), slotNum, null);
    } catch (err) {
      console.error("Couldn't publish slot " + slotNum + ":", err);
    }
  }
  logFunnelEvent("sent_to_clock", { picks: state.pickSelections.slice() });
  await markHasCustomScreen();
  for (let i = 0; i < 3; i++) state.slots[i + 1] = await loadSlotState(i + 1);
  setView("home");
}

// ================= Shared small drawing helper (not worth a round trip
// to the fork for one 10-line function -- copied verbatim from
// design-v1-archive/index.html's own drawText). =================
function drawTextObj(ctx, content, obj) {
  ctx.font = "bold " + obj.size + "px " + obj.font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (obj.outline) {
    ctx.strokeStyle = "#000";
    ctx.lineWidth = Math.max(1, obj.size * 0.07);
    ctx.strokeText(content, obj.x, obj.y);
  } else {
    ctx.fillStyle = "#000";
    ctx.fillText(content, obj.x, obj.y);
  }
}

// Greedy word-wrap at `maxWidth`, measured at `font`/`size`. A single
// word wider than maxWidth on its own still gets its own line (never
// split mid-word).
// Mirrors functions/lib/dynamic.js's own wrapToLines exactly (greedy
// word-wrap, folding anything past `maxLines` into that last line with
// an ellipsis via R.truncateToFitClient) -- this is the live preview
// for what the daily backend regen will redraw the same way every day
// from the `wrap`/`wrapMaxWidth` this publishes into dynamicMeta, so
// the two must stay in lockstep or the preview would lie about what
// tomorrow's auto-refresh actually looks like.
function wrapTextLines(ctx, text, font, size, maxWidth, maxLines) {
  ctx.font = "bold " + size + "px " + font;
  const words = text.split(" ");
  const lines = [];
  let current = "";
  for (const word of words) {
    const test = current ? current + " " + word : word;
    if (!current || ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines - 1);
  const rest = lines.slice(maxLines - 1).join(" ");
  kept.push(R.truncateToFitClient(ctx, rest, maxWidth));
  return kept;
}

// Draws the countdown's text either as one line (obj.wrap falsy -- the
// original behavior) or word-wrapped across as many lines as it takes,
// centered as a block around obj.x/obj.y. `wrapMaxWidth` is only used
// in wrap mode.
function drawCountdownText(ctx, content, obj, wrapMaxWidth) {
  if (!obj.wrap) { drawTextObj(ctx, content, obj); return; }
  const lines = wrapTextLines(ctx, content, obj.font, obj.size, wrapMaxWidth, 3);
  const lineHeight = obj.size * 1.15;
  let y = obj.y - (lineHeight * (lines.length - 1)) / 2;
  for (const line of lines) {
    drawTextObj(ctx, line, Object.assign({}, obj, { y }));
    y += lineHeight;
  }
}

// The on-canvas bounding box of the countdown text as currently drawn
// (single line or wrapped) -- used both to hit-test a drag/pinch
// gesture and, in wrap mode, to know the tallest extent for that.
function countdownTextBounds(ctx, content, obj, wrapMaxWidth) {
  const pad = 14;
  if (!obj.wrap) {
    ctx.font = "bold " + obj.size + "px " + obj.font;
    const w = ctx.measureText(content).width;
    return { x: obj.x - w / 2 - pad, y: obj.y - obj.size / 2 - pad, w: w + pad * 2, h: obj.size + pad * 2 };
  }
  const lines = wrapTextLines(ctx, content, obj.font, obj.size, wrapMaxWidth, 3);
  const lineHeight = obj.size * 1.15;
  const totalHeight = lineHeight * lines.length;
  const maxLineWidth = Math.max.apply(null, lines.map((l) => ctx.measureText(l).width));
  return { x: obj.x - maxLineWidth / 2 - pad, y: obj.y - totalHeight / 2 - pad, w: maxLineWidth + pad * 2, h: totalHeight + pad * 2 };
}

function fitFontSize(ctx, text, family, maxWidth, maxSize, minSize) {
  for (let size = maxSize; size > minSize; size -= 2) {
    ctx.font = "bold " + size + "px " + family;
    if (ctx.measureText(text).width <= maxWidth) return size;
  }
  return minSize;
}

function blankCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  return c;
}

// Scales `srcCanvas` to fit within `box` (preserving aspect ratio,
// centered) and draws it onto ctx -- shared by the Countdown photo box
// and the standalone Upload Photo screen's full-canvas placement.
function drawContain(ctx, srcCanvas, box) {
  const scale = Math.min(box.w / srcCanvas.width, box.h / srcCanvas.height);
  const w = srcCanvas.width * scale, h = srcCanvas.height * scale;
  const x = box.x + (box.w - w) / 2, y = box.y + (box.h - h) / 2;
  ctx.drawImage(srcCanvas, x, y, w, h);
}

// ================= Photo resize/reposition =================
// A transform is {scale, offsetX, offsetY}: scale is a multiplier on
// top of the box's own natural "contain" fit (1 = fits the box exactly,
// 2 = twice that size), offsetX/offsetY are canvas-unit pixel shifts
// from the box's center. Drawing always clips to the box, so dragging
// or zooming never spills content outside it.
function defaultPhotoTransform() { return { scale: 1, offsetX: 0, offsetY: 0 }; }

// `box` only sets the DEFAULT placement (its height sets the default
// fill-to-height scale, its center is where offsetX/offsetY=0 sits) --
// it does not confine where the photo can be dragged to afterward.
// Fits to the box's HEIGHT, not "contain": the default (scale 1) always
// fills the box top to bottom with no vertical margin, cropping the
// sides instead if the photo's wider than the box.
function photoTransformedBounds(srcCanvas, box, transform) {
  const t = transform || defaultPhotoTransform();
  const fitScale = box.h / srcCanvas.height;
  const scale = fitScale * (t.scale || 1);
  const w = srcCanvas.width * scale, h = srcCanvas.height * scale;
  const cx = box.x + box.w / 2 + (t.offsetX || 0);
  const cy = box.y + box.h / 2 + (t.offsetY || 0);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

// `clipBox` (default: `box` itself) is only what gets clipped to when
// DRAWING -- pass the full canvas here to let a photo be dragged
// anywhere on the panel instead of being boxed into its starting spot.
function drawPhotoTransformed(ctx, srcCanvas, box, transform, clipBox) {
  const bounds = photoTransformedBounds(srcCanvas, box, transform);
  const clip = clipBox || box;
  ctx.save();
  ctx.beginPath();
  ctx.rect(clip.x, clip.y, clip.w, clip.h);
  ctx.clip();
  ctx.drawImage(srcCanvas, bounds.x, bounds.y, bounds.w, bounds.h);
  ctx.restore();
}

// Low-level one/two-finger gesture primitive shared by the photo and
// countdown-text drag handlers below: one pointer pans (reports CSS-
// pixel deltas, pre-scaled to canvas units), a second pointer switches
// to pinch-zoom (reports a distance ratio since the last move), and
// dropping back to one finger resumes panning from wherever it is.
// `hitTest(xCanvasUnits, yCanvasUnits)` gates where the FIRST pointer
// of a fresh gesture may start -- a second finger joining an
// already-active gesture is accepted unconditionally (same as a real
// pinch, where the second finger doesn't need to land on the object).
// Several of these can be attached to the same canvas at once (one per
// draggable thing on it); each tracks its own pointers independently,
// so whichever one's hitTest matches a given pointerdown is the only
// one that responds to it.
function attachPanPinchGesture(canvas, hitTest, handlers) {
  const pointers = new Map(); // pointerId -> last {x, y} in CSS px
  let mode = null; // "pan" | "pinch"
  let panLastX = 0, panLastY = 0;
  let pinchLastDist = 0;
  canvas.style.touchAction = "none";

  function scaleFactor() { return canvas.width / canvas.getBoundingClientRect().width; }

  function toCanvasXY(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const sf = scaleFactor();
    return { x: (clientX - rect.left) * sf, y: (clientY - rect.top) * sf };
  }

  function pinchDistance() {
    const pts = Array.from(pointers.values());
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  function down(evt) {
    if (pointers.size === 0) {
      const { x, y } = toCanvasXY(evt.clientX, evt.clientY);
      if (!hitTest(x, y)) return;
    }
    pointers.set(evt.pointerId, { x: evt.clientX, y: evt.clientY });
    try { canvas.setPointerCapture(evt.pointerId); } catch (err) { /* not capturable -- still track the pointer */ }
    if (pointers.size === 1) {
      mode = "pan";
      panLastX = evt.clientX; panLastY = evt.clientY;
    } else if (pointers.size === 2) {
      mode = "pinch";
      pinchLastDist = pinchDistance();
    }
  }

  function move(evt) {
    if (!pointers.has(evt.pointerId)) return;
    pointers.set(evt.pointerId, { x: evt.clientX, y: evt.clientY });
    if (mode === "pan" && pointers.size === 1) {
      const sf = scaleFactor();
      handlers.onPan((evt.clientX - panLastX) * sf, (evt.clientY - panLastY) * sf);
      panLastX = evt.clientX; panLastY = evt.clientY;
    } else if (mode === "pinch" && pointers.size === 2) {
      const dist = pinchDistance();
      if (pinchLastDist > 0) handlers.onPinch(dist / pinchLastDist);
      pinchLastDist = dist;
    }
  }

  function up(evt) {
    pointers.delete(evt.pointerId);
    try { canvas.releasePointerCapture(evt.pointerId); } catch (err) { /* already released */ }
    if (pointers.size === 1) {
      mode = "pan";
      const remaining = Array.from(pointers.values())[0];
      panLastX = remaining.x; panLastY = remaining.y;
    } else if (pointers.size === 0) {
      mode = null;
    }
  }

  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
}

// Drags/pinches a photo within `box` (a fixed box, or a function
// returning one, for a region whose extent can change) -- updates
// `transform.offsetX/offsetY/scale`, the same shape drawPhotoTransformed
// reads.
function attachPhotoDrag(canvas, transform, onChange, hitBox) {
  attachPanPinchGesture(canvas, (x, y) => {
    if (!hitBox) return true;
    const box = typeof hitBox === "function" ? hitBox() : hitBox;
    if (!box) return false;
    return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  }, {
    onPan: (dx, dy) => {
      transform.offsetX = (transform.offsetX || 0) + dx;
      transform.offsetY = (transform.offsetY || 0) + dy;
      onChange();
    },
    onPinch: (ratio) => {
      transform.scale = Math.max(0.4, Math.min(3, (transform.scale || 1) * ratio));
      onChange();
    }
  });
}

// Drags/pinches the countdown text itself -- `hitTest` is given in
// canvas units (see textHitBox below, which measures the text's actual
// current bounding box since that changes with font/size/content).
// Updates `textState.x/y` (dragging) and `textState.size` (pinching),
// clamped to the same 14-100px range the text-size slider allows.
function attachTextDrag(canvas, textState, hitTest, onChange) {
  attachPanPinchGesture(canvas, hitTest, {
    onPan: (dx, dy) => {
      textState.x += dx;
      textState.y += dy;
      onChange();
    },
    onPinch: (ratio) => {
      textState.size = Math.max(14, Math.min(100, Math.round(textState.size * ratio)));
      onChange();
    }
  });
}

function opaqueCopy(canvas) {
  const out = blankCanvas(canvas.width, canvas.height);
  out.getContext("2d").drawImage(canvas, 0, 0);
  return out;
}

// Both styles are pure/instant (no network) -- safe to compute eagerly
// for the style-picker modal the moment a photo is selected.
function computeNormalStyle(work, workW, workH) {
  const imgData = work.getContext("2d").getImageData(0, 0, workW, workH).data;
  const gray = R.toGrayscale(imgData, workW, workH);
  const bits = R.ditherAtkinson(gray, workW, workH);
  return opaqueCopy(R.ditherToCanvas(bits, workW, workH));
}

function computeSketchStyle(work, workW, workH) {
  const imgData = work.getContext("2d").getImageData(0, 0, workW, workH).data;
  const gray = R.toGrayscale(imgData, workW, workH);
  const blurred = R.gaussianBlur(gray, workW, workH);
  const { magnitude, direction } = R.sobelGradients(blurred, workW, workH);
  const suppressed = R.nonMaxSuppression(magnitude, direction, workW, workH);
  const sortedValues = R.sortedEdgeStrengths(suppressed);
  const { high, low } = R.thresholdsForSensitivity(sortedValues, 50);
  const edges = R.dilateEdges(R.hysteresis(suppressed, workW, workH, high, low), workW, workH);
  return opaqueCopy(R.edgesToCanvas(edges, workW, workH));
}

// Costs a real Imagen call -- only ever fired once per selected photo
// (from the style-picker modal below), never pre-fetched speculatively.
async function computeInkBlotStyle(work) {
  const dataUrl = work.toDataURL("image/png");
  const blob = await R.fetchInkBlotArt(dataUrl);
  const aiImg = await R.loadImageFromBlob(blob);
  const { canvas: aiWork, workW: aiW, workH: aiH } = R.drawToWorkingCanvas(aiImg);
  const imgData = aiWork.getContext("2d").getImageData(0, 0, aiW, aiH).data;
  const gray = R.toGrayscale(imgData, aiW, aiH);
  const bits = R.ditherAtkinson(gray, aiW, aiH);
  return opaqueCopy(R.ditherToCanvas(bits, aiW, aiH));
}

// ================= Photo style-picker modal =================
// Shown right after a photo is chosen (Upload Photo step, and
// Countdown's optional photo) so the person picks a style by actually
// seeing it applied to THEIR photo, left to right: Normal, AI Ink Blot,
// Sketch -- rather than guessing from a style name beforehand.
function openPhotoStyleModal(img, onChoose) {
  const { canvas: work, workW, workH } = R.drawToWorkingCanvas(img);
  const normalCanvas = computeNormalStyle(work, workW, workH);
  const sketchCanvas = computeSketchStyle(work, workW, workH);

  const overlay = document.createElement("div");
  overlay.className = "photo-style-overlay";
  overlay.innerHTML = ''
    + '<div class="photo-style-modal">'
    + '<h2 class="photo-style-title">Choose a style</h2>'
    + '<p class="photo-style-sub">Tap the one you like — this is your actual photo.</p>'
    + '<div class="photo-style-grid">'
    + '<button type="button" class="photo-style-option ready" data-style="normal"><canvas width="' + workW + '" height="' + workH + '"></canvas><span class="name">Normal</span></button>'
    + '<button type="button" class="photo-style-option" data-style="inkblot" disabled><canvas width="' + workW + '" height="' + workH + '"></canvas><span class="name">AI Ink Blot</span><span class="spinner">Generating…</span></button>'
    + '<button type="button" class="photo-style-option ready" data-style="sketch"><canvas width="' + workW + '" height="' + workH + '"></canvas><span class="name">Sketch</span></button>'
    + "</div>"
    + '<button type="button" class="ghost-btn photo-style-cancel" id="photoStyleCancelBtn">Cancel</button>'
    + "</div>";
  document.body.appendChild(overlay);

  const panels = {};
  overlay.querySelectorAll(".photo-style-option").forEach((btn) => { panels[btn.dataset.style] = btn; });
  panels.normal.querySelector("canvas").getContext("2d").drawImage(normalCanvas, 0, 0);
  panels.sketch.querySelector("canvas").getContext("2d").drawImage(sketchCanvas, 0, 0);

  function close() { overlay.remove(); }

  panels.normal.addEventListener("click", () => { onChoose(normalCanvas, "normal"); close(); });
  panels.sketch.addEventListener("click", () => { onChoose(sketchCanvas, "sketch"); close(); });
  overlay.querySelector("#photoStyleCancelBtn").addEventListener("click", close);
  overlay.addEventListener("click", (evt) => { if (evt.target === overlay) close(); });

  computeInkBlotStyle(work).then((inkCanvas) => {
    if (!overlay.isConnected) return; // modal already closed/choice made
    panels.inkblot.querySelector("canvas").getContext("2d").drawImage(inkCanvas, 0, 0);
    panels.inkblot.disabled = false;
    panels.inkblot.classList.add("ready");
    panels.inkblot.querySelector(".spinner").textContent = "";
    panels.inkblot.addEventListener("click", () => { onChoose(inkCanvas, "inkblot"); close(); });
  }).catch((err) => {
    console.error("Couldn't generate ink blot art:", err);
    if (!overlay.isConnected) return;
    panels.inkblot.querySelector(".spinner").textContent = "Couldn't generate — try again later";
  });
}

// ================= Setup wizard =================
const CD_PHOTO_BOX = { x: 40, y: 26, w: 210, h: 220 };
const UP_PHOTO_BOX = { x: 20, y: 10, w: R.CANVAS_WIDTH - 40, h: R.CANVAS_HEIGHT - 20 };
const FULL_CANVAS_BOX = { x: 0, y: 0, w: R.CANVAS_WIDTH, h: R.CANVAS_HEIGHT };
const CD_FONT = "'Bungee', sans-serif";
const CD_FONT_KEY = "block";

// Mirrors design-v1-archive/index.html's own Serif/Block/Pixel countdown font
// buttons exactly (same font families and outline-vs-fill choice per
// style) so a countdown made here looks the same as one made in the
// full editor.
const FONT_OPTIONS = [
  { key: "serif", label: "Serif", font: "Georgia, serif", outline: false },
  { key: "block", label: "Block", font: "'Bungee', sans-serif", outline: true },
  { key: "pixel", label: "Pixel", font: "'Press Start 2P', monospace", outline: false }
];
function fontOptionFor(key) { return FONT_OPTIONS.find((f) => f.key === key) || FONT_OPTIONS[1]; }

function countdownTextLayout(hasPhoto) {
  return hasPhoto
    ? { x: CD_PHOTO_BOX.x + CD_PHOTO_BOX.w + (R.CANVAS_WIDTH - CD_PHOTO_BOX.x - CD_PHOTO_BOX.w) / 2, y: R.CANVAS_HEIGHT / 2, maxWidth: R.CANVAS_WIDTH - CD_PHOTO_BOX.x - CD_PHOTO_BOX.w - 60 }
    : { x: R.CANVAS_WIDTH / 2, y: R.CANVAS_HEIGHT / 2, maxWidth: R.CANVAS_WIDTH - 80 };
}

// The countdown text's position/size/font, auto-placed once (and
// re-placed if a photo is added/removed, since that changes the
// available space) but otherwise left exactly where the person drags
// or resizes it to. `existingFontKey`, when given, keeps their chosen
// font across a re-layout instead of resetting it to the default.
function defaultCountdownTextState(ctx, answer, existingFontKey, existingWrap) {
  const hasPhoto = !!(answer.photoCanvas || answer.iconName || answer.hadPhotoOrIcon || answer.existingBaseImage);
  const layout = countdownTextLayout(hasPhoto);
  const fontOpt = fontOptionFor(existingFontKey || CD_FONT_KEY);
  const text = R.formatCountdownText(R.daysUntil(answer.date || nextOccurrenceOf(6, 21)), answer.label);
  const size = fitFontSize(ctx, text, fontOpt.font, layout.maxWidth, 64, 22);
  return { x: layout.x, y: layout.y, size, fontKey: fontOpt.key, font: fontOpt.font, outline: fontOpt.outline, wrap: !!existingWrap };
}

const COUNTDOWN_PRESETS = [
  { key: "summer", label: "☀ Summer", impliedLabel: "Summer at the shore", impliedDate: () => nextOccurrenceOf(6, 21) },
  { key: "vacation", label: "Vacation", impliedLabel: "Vacation", impliedDate: () => null },
  { key: "birthday", label: "Birthday", impliedLabel: "Birthday", impliedDate: () => null },
  { key: "holiday", label: "Holiday", impliedLabel: "The Holidays", impliedDate: () => nextOccurrenceOf(12, 25) },
  { key: "other", label: "Something else", impliedLabel: "", impliedDate: () => null }
];

function nextOccurrenceOf(month1to12, day) {
  const now = new Date();
  let year = now.getFullYear();
  const todayUTC = Date.UTC(year, now.getMonth(), now.getDate());
  let target = Date.UTC(year, month1to12 - 1, day);
  if (target < todayUTC) target = Date.UTC(year + 1, month1to12 - 1, day);
  const d = new Date(target);
  const yyyy = d.getUTCFullYear(), mm = String(d.getUTCMonth() + 1).padStart(2, "0"), dd = String(d.getUTCDate()).padStart(2, "0");
  return yyyy + "-" + mm + "-" + dd;
}

function currentSetupEntry() { return registryById(state.setupQueue[state.setupIndex]); }

// The last step's own button used to always say "Send to my clock" and
// publish immediately -- single-slot Swap/Edit now only stages the
// result for review on Home instead, so its own final step reads as a
// plain selection ("Select as screen N") rather than implying it's
// already been sent. The very first "Pick 3 screens" wizard still
// really does send the moment ITS final step finishes, so it keeps the
// original wording.
function finishStepLabel(isLast, nextLabel) {
  if (!isLast) return nextLabel;
  return state.setupSingleSlot ? ("Select as screen " + state.setupSingleSlot) : "Send to my clock ✓";
}

function renderSetup() {
  const entry = currentSetupEntry();
  if (!entry) { setView("home"); return; }
  const total = state.setupQueue.length;
  const stepNum = state.setupIndex + 1;
  const isLast = stepNum === total;
  deviceTagEl.textContent = "Slot " + currentSlotNumberForSetupId(entry.id);

  appEl.innerHTML = ''
    + '<div class="setup-head"><a href="#" class="back-link" id="setupBackLink">← Back</a><span class="setup-step-label">SETUP ' + stepNum + " OF " + total + "</span></div>"
    + '<div class="progress-rail"><div class="progress-rail-fill" style="width:' + Math.round((stepNum / total) * 100) + '%"></div></div>'
    + '<div id="setupBody"></div>';

  document.getElementById("setupBackLink").addEventListener("click", (evt) => {
    evt.preventDefault();
    if (state.setupIndex > 0) { state.setupIndex--; renderSetup(); }
    else if (state.setupSingleSlot) { setView("home"); }
    else { setView("pick"); }
  });

  const body = document.getElementById("setupBody");
  if (entry.setupKind === "countdown") renderCountdownStep(body, entry, isLast);
  else if (entry.setupKind === "team") renderTeamStep(body, entry, isLast);
  else if (entry.setupKind === "uploadPhoto") renderUploadPhotoStep(body, entry, isLast);
  else if (entry.setupKind === "tideTimeline") renderTideTimelineStep(body, entry, isLast);
  else if (entry.setupKind === "browseGallery") renderBrowseGalleryStep(body, entry, isLast);
  else renderExternalStep(body, entry, isLast);
}

function goToNextSetupStep() {
  if (state.setupIndex < state.setupQueue.length - 1) {
    state.setupIndex++;
    renderSetup();
  } else {
    finishSetupAndSend();
  }
}

// ---- Countdown step ----
function renderCountdownStep(body, entry, isLast) {
  const answer = state.setupAnswers.countdown || (state.setupAnswers.countdown = {
    presetKey: "summer", label: "Summer at the shore", date: nextOccurrenceOf(6, 21), photoKind: null, photoCanvas: null, iconName: null, photoTransform: defaultPhotoTransform()
  });
  if (!answer.photoTransform) answer.photoTransform = defaultPhotoTransform();

  const chipsHtml = COUNTDOWN_PRESETS.map((p) =>
    '<button type="button" class="choice-chip' + (answer.presetKey === p.key ? " active" : "") + '" data-preset="' + p.key + '">' + p.label + "</button>"
  ).join("");

  const iconRowHtml = ["sun", "wave", "star", "heart", "surfboard", "anchor"].map((name) =>
    '<button type="button" class="icon-pick-btn' + (answer.iconName === name ? " active" : "") + '" data-icon="' + name + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">' + R.svgPreview(name) + "</svg></button>"
  ).join("");

  body.innerHTML = ''
    + '<h1 class="v2-title" style="font-size:22px;">What are you counting down to?</h1>'
    + '<div class="chip-row">' + chipsHtml + "</div>"
    + '<div class="field-block"><label class="field-label" for="cdLabelInput">Label on the clock</label>'
    + '<input type="text" id="cdLabelInput" class="field-input" maxlength="26" value="' + escapeAttr(answer.label) + '"></div>'
    + '<div class="field-block"><label class="field-label" for="cdDateInput">Date</label>'
    + '<input type="date" id="cdDateInput" class="field-input" value="' + escapeAttr(answer.date || "") + '"></div>'
    + '<div class="field-block"><span class="field-label">Photo (optional)</span>'
    + '<div class="photo-row">'
    + '<button type="button" class="photo-choice-btn dashed" id="cdAddPhotoBtn">\u{1F4F7} ' + ((answer.photoCanvas || answer.existingBaseImage) ? "Change photo" : "Add a photo") + "</button>"
    + '<button type="button" class="photo-choice-btn solid" id="cdUseIconBtn">Use a beach icon</button>'
    + "</div>"
    + (answer.photoCanvas ? '<button type="button" class="ghost-btn" id="cdChangeStyleBtn" style="margin-top:8px;">Try a different style</button>' : "")
    + '<input type="file" accept="image/*" id="cdPhotoInput" style="display:none;">'
    + '<div class="icon-pick-row" id="cdIconRow" style="display:' + (answer.photoKind === "icon" ? "flex" : "none") + ';">' + iconRowHtml + "</div>"
    + '<span class="field-help">We turn your photo into black-and-white line art for the display.</span>'
    + "</div>"
    + '<div class="field-block"><span class="field-label">Text style</span>'
    + '<div class="style-row" id="cdFontRow">' + FONT_OPTIONS.map((f) => '<button type="button" class="style-btn" data-font-key="' + f.key + '">' + f.label + "</button>").join("") + "</div>"
    + '<div class="style-row" id="cdWrapRow">'
    + '<button type="button" class="style-btn" data-wrap="false">One line</button>'
    + '<button type="button" class="style-btn" data-wrap="true">Multiple lines</button>'
    + "</div>"
    + "</div>"
    + '<span class="preview-label">Preview</span>'
    + '<p class="reposition-hint">Drag the photo or the text anywhere to reposition them, or use a slider to resize.</p>'
    + '<div class="live-preview-frame draggable"><canvas id="cdPreviewCanvas" width="' + R.CANVAS_WIDTH + '" height="' + R.CANVAS_HEIGHT + '"></canvas></div>'
    + (answer.photoCanvas
      ? '<div class="resize-row"><span class="resize-label">Photo size</span><input type="range" id="cdSizeSlider" min="40" max="300" value="' + Math.round((answer.photoTransform.scale || 1) * 100) + '"><button type="button" class="ghost-btn" id="cdResetBtn">Reset</button></div>'
      : "")
    + '<div class="resize-row"><span class="resize-label">Text size</span><input type="range" id="cdTextSizeSlider" min="14" max="100" value="22"><button type="button" class="ghost-btn" id="cdTextResetBtn">Reset</button></div>'
    + '<p class="setup-status" id="cdStatus"></p>'
    + '<button type="button" class="big-btn" id="cdNextBtn">' + finishStepLabel(isLast, "Next: your team →") + "</button>";

  const cdPreviewCanvas = document.getElementById("cdPreviewCanvas");
  const cdPreviewCtx = cdPreviewCanvas.getContext("2d");

  // `hadPhotoOrIcon` (set once, synchronously, when re-entering this step
  // for an existing countdown -- see openSingleSlotEdit) decides the text
  // layout from the very first render, independent of whether
  // existingBaseImage has actually finished loading yet; that just fills
  // in which pixels show once it resolves, without the text position
  // jumping around as it arrives.
  function hasPhotoOrIcon() { return !!(answer.photoCanvas || answer.iconName || answer.hadPhotoOrIcon); }

  function ensureTextState() {
    const hasPhoto = hasPhotoOrIcon();
    if (!answer.text || answer.textHasPhotoAtCompute !== hasPhoto) {
      // Multiple lines is the default for a brand-new countdown (answer.text
      // doesn't exist yet); a re-layout triggered by adding/removing a
      // photo keeps whatever wrap choice they'd already made instead.
      answer.text = defaultCountdownTextState(cdPreviewCtx, answer, answer.text && answer.text.fontKey, answer.text ? answer.text.wrap : true);
      answer.textHasPhotoAtCompute = hasPhoto;
    }
  }

  function currentText() { return R.formatCountdownText(R.daysUntil(answer.date || nextOccurrenceOf(6, 21)), answer.label); }
  function wrapMaxWidth() { return countdownTextLayout(hasPhotoOrIcon()).maxWidth; }

  function redraw() {
    ensureTextState();
    cdPreviewCtx.fillStyle = "#fff"; cdPreviewCtx.fillRect(0, 0, R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
    if (answer.photoCanvas) {
      // Clipped to the FULL canvas, not CD_PHOTO_BOX -- the box only
      // sets where the photo starts by default; once placed it can be
      // dragged anywhere on the panel, not just within that starting spot.
      drawPhotoTransformed(cdPreviewCtx, answer.photoCanvas, CD_PHOTO_BOX, answer.photoTransform, FULL_CANVAS_BOX);
    } else if (answer.iconName) {
      cdPreviewCtx.strokeStyle = "#000"; cdPreviewCtx.lineWidth = 2; cdPreviewCtx.setLineDash([6, 4]);
      cdPreviewCtx.strokeRect(CD_PHOTO_BOX.x, CD_PHOTO_BOX.y, CD_PHOTO_BOX.w, CD_PHOTO_BOX.h);
      cdPreviewCtx.setLineDash([]);
      cdPreviewCtx.fillStyle = "#000"; cdPreviewCtx.strokeStyle = "#000";
      R.ICONS[answer.iconName](cdPreviewCtx, CD_PHOTO_BOX.x + CD_PHOTO_BOX.w / 2, CD_PHOTO_BOX.y + CD_PHOTO_BOX.h / 2, Math.min(CD_PHOTO_BOX.w, CD_PHOTO_BOX.h) * 0.7);
    } else if (answer.existingBaseImage) {
      // The existing published photo/icon, already fully composited --
      // drawn 1:1 rather than through drawPhotoTransformed/CD_PHOTO_BOX,
      // since there's no separate raw source + transform to re-apply,
      // only the final result.
      cdPreviewCtx.drawImage(answer.existingBaseImage, 0, 0, R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
    }
    drawCountdownText(cdPreviewCtx, currentText(), answer.text, wrapMaxWidth());

    const photoSlider = document.getElementById("cdSizeSlider");
    if (photoSlider && answer.photoTransform) photoSlider.value = Math.round((answer.photoTransform.scale || 1) * 100);
    document.getElementById("cdTextSizeSlider").value = answer.text.size;
    document.querySelectorAll("#cdFontRow [data-font-key]").forEach((b) => b.classList.toggle("active", b.dataset.fontKey === answer.text.fontKey));
    document.querySelectorAll("#cdWrapRow [data-wrap]").forEach((b) => b.classList.toggle("active", (b.dataset.wrap === "true") === !!answer.text.wrap));
  }
  redraw();

  attachTextDrag(cdPreviewCanvas, answer.text, (x, y) => {
    const box = countdownTextBounds(cdPreviewCtx, currentText(), answer.text, wrapMaxWidth());
    return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  }, redraw);

  document.querySelectorAll("#cdWrapRow [data-wrap]").forEach((btn) => btn.addEventListener("click", () => {
    answer.text.wrap = btn.dataset.wrap === "true";
    redraw();
  }));
  document.getElementById("cdTextSizeSlider").addEventListener("input", (evt) => {
    answer.text.size = parseInt(evt.target.value, 10);
    redraw();
  });
  document.getElementById("cdTextResetBtn").addEventListener("click", () => {
    answer.text = defaultCountdownTextState(cdPreviewCtx, answer, answer.text.fontKey, answer.text.wrap);
    redraw();
  });
  document.querySelectorAll("#cdFontRow [data-font-key]").forEach((btn) => btn.addEventListener("click", () => {
    const opt = fontOptionFor(btn.dataset.fontKey);
    answer.text.fontKey = opt.key; answer.text.font = opt.font; answer.text.outline = opt.outline;
    redraw();
  }));

  if (answer.photoCanvas) {
    attachPhotoDrag(cdPreviewCanvas, answer.photoTransform, redraw, () => photoTransformedBounds(answer.photoCanvas, CD_PHOTO_BOX, answer.photoTransform));
    document.getElementById("cdSizeSlider").addEventListener("input", (evt) => {
      answer.photoTransform.scale = parseInt(evt.target.value, 10) / 100;
      redraw();
    });
    document.getElementById("cdResetBtn").addEventListener("click", () => {
      answer.photoTransform = defaultPhotoTransform();
      document.getElementById("cdSizeSlider").value = 100;
      redraw();
    });
  }

  document.getElementById("cdLabelInput").addEventListener("input", (evt) => { answer.label = evt.target.value; redraw(); });
  document.getElementById("cdDateInput").addEventListener("input", (evt) => { answer.date = evt.target.value; redraw(); });
  body.querySelectorAll("[data-preset]").forEach((btn) => btn.addEventListener("click", () => {
    const preset = COUNTDOWN_PRESETS.find((p) => p.key === btn.dataset.preset);
    answer.presetKey = preset.key;
    if (preset.impliedLabel) { answer.label = preset.impliedLabel; document.getElementById("cdLabelInput").value = answer.label; }
    const d = preset.impliedDate();
    if (d) { answer.date = d; document.getElementById("cdDateInput").value = d; }
    body.querySelectorAll("[data-preset]").forEach((b) => b.classList.toggle("active", b === btn));
    redraw();
  }));
  document.getElementById("cdAddPhotoBtn").addEventListener("click", () => document.getElementById("cdPhotoInput").click());
  const cdChangeStyleBtn = document.getElementById("cdChangeStyleBtn");
  if (cdChangeStyleBtn) cdChangeStyleBtn.addEventListener("click", () => {
    if (!answer.sourceImg) return;
    openPhotoStyleModal(answer.sourceImg, (canvas, style) => {
      answer.photoKind = "photo"; answer.photoCanvas = canvas; answer.photoStyle = style; answer.iconName = null;
      redraw();
    });
  });
  document.getElementById("cdUseIconBtn").addEventListener("click", () => {
    answer.photoKind = "icon";
    if (!answer.iconName) answer.iconName = "sun";
    answer.photoCanvas = null;
    document.getElementById("cdIconRow").style.display = "flex";
    redraw();
  });
  body.querySelectorAll("[data-icon]").forEach((btn) => btn.addEventListener("click", () => {
    answer.iconName = btn.dataset.icon;
    body.querySelectorAll("[data-icon]").forEach((b) => b.classList.toggle("active", b === btn));
    redraw();
  }));
  document.getElementById("cdPhotoInput").addEventListener("change", (evt) => {
    const file = evt.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        answer.sourceImg = img;
        openPhotoStyleModal(img, (canvas, style) => {
          answer.photoKind = "photo";
          answer.photoCanvas = canvas;
          answer.photoStyle = style;
          answer.photoTransform = defaultPhotoTransform();
          answer.iconName = null;
          document.getElementById("cdIconRow").style.display = "none";
          renderCountdownStep(body, entry, isLast); // re-render so the "Try a different style" link appears
        });
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
    evt.target.value = "";
  });

  document.getElementById("cdNextBtn").addEventListener("click", () => {
    if (!answer.date) { document.getElementById("cdStatus").textContent = "Pick a date first."; return; }
    goToNextSetupStep();
  });
}

// ---- Team step ----
const LEAGUES = [
  { value: "baseball/mlb", label: "MLB" },
  { value: "football/nfl", label: "NFL" },
  { value: "basketball/nba", label: "NBA" },
  { value: "hockey/nhl", label: "NHL" },
  { value: "football/college-football", label: "College FB" },
  { value: "basketball/womens-college-basketball", label: "Women's CBB" }
];
// A true "nearest team" sort would need per-team venue coordinates, which
// ESPN's team-list endpoint doesn't reliably give -- this is a simple,
// honest stand-in: WaveClock's real customer base skews coastal NJ/mid-
// Atlantic, so those teams are pinned to the top; everything else stays
// alphabetical after them.
const NEARBY_TEAM_PRIORITY = {
  "baseball/mlb": ["Philadelphia Phillies", "New York Mets", "New York Yankees"],
  "football/nfl": ["Philadelphia Eagles", "New York Giants", "New York Jets"],
  "basketball/nba": ["Philadelphia 76ers", "Brooklyn Nets", "New York Knicks"],
  "hockey/nhl": ["Philadelphia Flyers", "New Jersey Devils", "New York Rangers", "New York Islanders"]
};

function sortTeamsNearbyFirst(teams, leagueValue) {
  const priority = NEARBY_TEAM_PRIORITY[leagueValue] || [];
  return teams.slice().sort((a, b) => {
    const pa = priority.indexOf(a.name), pb = priority.indexOf(b.name);
    if (pa !== -1 || pb !== -1) return (pa === -1 ? 999 : pa) - (pb === -1 ? 999 : pb);
    return a.name.localeCompare(b.name);
  });
}

function renderTeamStep(body, entry, isLast) {
  const answer = state.setupAnswers.team || (state.setupAnswers.team = { league: "", teams: [], teamId: "", teamName: "", card: null, offSeasonCard: null, previewContent: null, loading: false });

  const leagueBtnsHtml = LEAGUES.map((l) =>
    '<button type="button" class="league-btn' + (answer.league === l.value ? " active" : "") + '" data-league="' + l.value + '">' + l.label + "</button>"
  ).join("");

  body.innerHTML = ''
    + '<h1 class="v2-title" style="font-size:22px;">Your team’s next game</h1>'
    + '<div class="league-grid">' + leagueBtnsHtml + "</div>"
    + '<div class="field-block" id="teamSelectBlock" style="display:' + (answer.league ? "block" : "none") + ';">'
    + '<label class="field-label" for="teamSelect">Team</label>'
    + '<select id="teamSelect" class="field-input"><option value="">Loading teams…</option></select>'
    + '<span class="field-help">Nearby teams listed first.</span>'
    + "</div>"
    + '<span class="preview-label">Preview</span>'
    + '<div class="live-preview-frame"><canvas id="teamPreviewCanvas" width="' + R.CANVAS_WIDTH + '" height="' + R.CANVAS_HEIGHT + '"></canvas></div>'
    + '<p class="setup-status" id="teamStatus">Pick a league, then a team, to see when they play next.</p>'
    + '<button type="button" class="big-btn" id="teamNextBtn" disabled>' + finishStepLabel(isLast, "Next →") + "</button>";

  function redraw() {
    const canvas = document.getElementById("teamPreviewCanvas");
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
    if (answer.card) R.drawGameDayCardClient(ctx, answer.card);
    else if (answer.offSeasonCard) R.drawTeamOffSeasonCardClient(ctx, answer.offSeasonCard);
    else if (answer.previewContent) drawTextObj(ctx, answer.previewContent, { x: R.CANVAS_WIDTH / 2, y: R.CANVAS_HEIGHT / 2, size: 40, font: "Georgia, serif", outline: false });
  }
  redraw();

  async function pickTeam(teamId, teamName, leagueValue) {
    const [sport, league] = leagueValue.split("/");
    answer.teamId = teamId; answer.teamName = teamName; answer.card = null; answer.offSeasonCard = null;
    answer.previewContent = "LOADING…"; answer.loading = true;
    document.getElementById("teamStatus").textContent = "Loading " + teamName + "'s schedule…";
    document.getElementById("teamNextBtn").disabled = true;
    redraw();
    try {
      const { nextGame, myAbbrev, myLogo, isPreseason } = await R.fetchNextGame(sport, league, teamId);
      if (answer.teamId !== teamId) return;
      answer.previewContent = R.formatTeamText(nextGame, myAbbrev);
      if (!nextGame) {
        const myLogoCanvas = await R.fetchDitheredLogoClient(myLogo, 140);
        if (answer.teamId !== teamId) return;
        answer.offSeasonCard = { bannerTitle: myAbbrev || R.gameDayBannerTitle(sport, league), myLogo: myLogoCanvas, message: "NO UPCOMING GAMES" };
        answer.loading = false;
        document.getElementById("teamStatus").textContent = "Updates on its own once a day after you send it.";
        document.getElementById("teamNextBtn").disabled = false;
        redraw();
        return;
      }
      document.getElementById("teamStatus").textContent = "Loading the Game Day card…";
      const [myLogoCanvas, oppLogoCanvas, myRecord, oppRecord, winProbabilityPct] = await Promise.all([
        R.fetchDitheredLogoClient(myLogo, R.LOGO_SIZE),
        R.fetchDitheredLogoClient(nextGame.opponentLogo, R.LOGO_SIZE),
        R.fetchTeamRecord(sport, league, teamId),
        R.fetchTeamRecord(sport, league, nextGame.opponentTeamId),
        R.fetchWinProbability(sport, league, nextGame.eventId, nextGame.homeAway)
      ]);
      if (answer.teamId !== teamId) return;
      const vsOrAt = nextGame.homeAway === "home" ? "VS" : "@";
      const dateTimeParts = R.formatGameDateTimeParts(nextGame.gameDateISO);
      answer.sport = sport; answer.league = league;
      answer.card = {
        bannerTitle: R.gameDayBannerTitle(sport, league, isPreseason),
        headline: (myAbbrev || "") + " " + vsOrAt + " " + nextGame.opponentAbbrev,
        daysLeft: nextGame.daysLeft, daysUnit: nextGame.daysLeft === 1 ? "DAY" : "DAYS",
        venue: nextGame.venue, dateLabel: dateTimeParts ? dateTimeParts.dateLabel : null, timeLabel: dateTimeParts ? dateTimeParts.timeLabel : null,
        myLogo: myLogoCanvas, oppLogo: oppLogoCanvas, myRecord, oppRecord, winProbabilityPct
      };
      answer.loading = false;
      const winText = winProbabilityPct != null ? " Win chance " + winProbabilityPct + "%." : "";
      document.getElementById("teamStatus").textContent = "This is the real card — it updates itself daily." + winText;
      document.getElementById("teamNextBtn").disabled = false;
      redraw();
    } catch (err) {
      console.error("Couldn't load schedule for team " + teamId + ":", err);
      if (answer.teamId !== teamId) return;
      answer.previewContent = "COULDN'T LOAD SCHEDULE"; answer.card = null; answer.offSeasonCard = null; answer.loading = false;
      document.getElementById("teamStatus").textContent = "Couldn't load the schedule right now — try picking the team again.";
      redraw();
    }
  }

  async function onLeaguePick(leagueValue) {
    answer.league = leagueValue; answer.teamId = ""; answer.card = null; answer.offSeasonCard = null; answer.previewContent = null;
    body.querySelectorAll("[data-league]").forEach((b) => b.classList.toggle("active", b.dataset.league === leagueValue));
    document.getElementById("teamSelectBlock").style.display = "block";
    document.getElementById("teamNextBtn").disabled = true;
    const select = document.getElementById("teamSelect");
    select.innerHTML = '<option value="">Loading teams…</option>';
    redraw();
    const [sport, league] = leagueValue.split("/");
    try {
      const teams = sortTeamsNearbyFirst(await R.fetchLeagueTeams(sport, league), leagueValue);
      select.innerHTML = '<option value="">Choose a team…</option>' + teams.map((t) => '<option value="' + t.id + '">' + escapeHtmlLocal(t.name) + "</option>").join("");
    } catch (err) {
      console.error("Couldn't load team list:", err);
      select.innerHTML = '<option value="">Couldn’t load teams — try another league</option>';
    }
  }

  body.querySelectorAll("[data-league]").forEach((btn) => btn.addEventListener("click", () => onLeaguePick(btn.dataset.league)));
  if (answer.league) onLeaguePick(answer.league).then(() => {
    const select = document.getElementById("teamSelect");
    if (select && answer.teamId) select.value = answer.teamId;
  });

  document.getElementById("teamSelectBlock").addEventListener("change", (evt) => {
    if (evt.target.id !== "teamSelect") return;
    const teamId = evt.target.value;
    if (!teamId) return;
    const teamName = evt.target.options[evt.target.selectedIndex].textContent;
    pickTeam(teamId, teamName, answer.league);
  });

  document.getElementById("teamNextBtn").addEventListener("click", () => {
    if (!answer.teamId || answer.loading) return;
    goToNextSetupStep();
  });
}

function escapeHtmlLocal(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function escapeAttr(str) { return escapeHtmlLocal(str || ""); }

// ---- Sun, Moon & Tide step ----
// Same NOAA station list + Nominatim town search the original editor's
// "timelinePanel" uses (see design-v1-archive/index.html's fetchAllTideStations /
// haversineMilesClient), just without that panel's Leaflet map -- a plain
// search + nearest-station list is enough for this quick wizard step.
let TIDE_STATION_CACHE = null;
async function fetchAllTideStationsClient() {
  if (TIDE_STATION_CACHE) return TIDE_STATION_CACHE;
  const resp = await fetch("https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions");
  if (!resp.ok) throw new Error("NOAA station list request failed: " + resp.status);
  const data = await resp.json();
  TIDE_STATION_CACHE = data.stations || [];
  return TIDE_STATION_CACHE;
}
function haversineMilesLocal(lat1, lon1, lat2, lon2) {
  const radius = 3958.8;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return radius * 2 * Math.asin(Math.sqrt(a));
}
function formatLongDateClient(date, timeZone) {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone }).format(date);
}
// Mirrors design-v1-archive/index.html's loadTimelineLayer: fetchTideTimelineDataClient
// returns the raw tide/sun/moon data only -- townName and dateLabel (the
// card's own top banner) are computed here and merged in before drawing,
// same as the original editor's own live preview does.
function tideTimelineCardFor(data, loc) {
  return Object.assign({}, data, {
    townName: (loc.name || "").toUpperCase(),
    dateLabel: formatLongDateClient(new Date(data.dayStart), data.timeZone)
  });
}

function renderTideTimelineStep(body, entry, isLast) {
  const answer = state.setupAnswers.tideTimeline || (state.setupAnswers.tideTimeline = {
    useDeviceLocation: true, customLocation: null, townPick: null, stations: [], selectedStation: null
  });

  const deviceLocLabel = state.location && state.location.name ? state.location.name : (state.location ? "Your clock's saved location" : "Not set yet (see Manage)");

  body.innerHTML = ''
    + '<h1 class="v2-title" style="font-size:22px;">Sun, Moon &amp; Tide</h1>'
    + '<p class="v2-subtitle">Today’s sunrise, moon phase &amp; tides on one timeline.</p>'
    + '<div class="field-block">'
    + '<label class="loc-choice-row' + (answer.useDeviceLocation ? " active" : "") + '" data-loc="device">'
    + '<input type="radio" name="ttLoc" value="device"' + (answer.useDeviceLocation ? " checked" : "") + '>'
    + '<span class="loc-choice-text">Use my clock’s location<span class="sub">' + escapeHtmlLocal(deviceLocLabel) + '</span></span>'
    + '</label>'
    + '<label class="loc-choice-row' + (!answer.useDeviceLocation ? " active" : "") + '" data-loc="custom">'
    + '<input type="radio" name="ttLoc" value="custom"' + (!answer.useDeviceLocation ? " checked" : "") + '>'
    + '<span class="loc-choice-text">Pick a different location<span class="sub">A favorite town, beach, or inlet</span></span>'
    + '</label>'
    + '</div>'
    + '<div id="ttCustomPicker" style="display:' + (answer.useDeviceLocation ? "none" : "block") + ';">'
    + '<div class="field-block"><input type="text" id="ttTownSearch" class="field-input" placeholder="Town, city, or zip code…" autocomplete="off" value="' + escapeAttr(answer.townPick ? answer.townPick.displayName : "") + '"></div>'
    + '<div class="loc-search-results" id="ttSearchResults"></div>'
    + '<div class="loc-station-map" id="ttStationMap"></div>'
    + '<div id="ttStationList"></div>'
    + '</div>'
    + '<span class="preview-label">Preview</span>'
    + '<div class="live-preview-frame"><canvas id="ttPreviewCanvas" width="' + R.CANVAS_WIDTH + '" height="' + R.CANVAS_HEIGHT + '"></canvas></div>'
    + '<p class="setup-status" id="ttStatus"></p>'
    + '<button type="button" class="big-btn" id="ttNextBtn" disabled>' + finishStepLabel(isLast, "Next →") + "</button>";

  function ttEffectiveLocation() {
    return answer.useDeviceLocation ? state.location : answer.customLocation;
  }

  let ttReqSeq = 0;
  async function ttRedraw() {
    const canvas = document.getElementById("ttPreviewCanvas");
    const statusEl = document.getElementById("ttStatus");
    const nextBtn = document.getElementById("ttNextBtn");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
    const loc = ttEffectiveLocation();
    if (!loc || typeof loc.lat !== "number" || !loc.stationId) {
      statusEl.textContent = answer.useDeviceLocation
        ? "Your clock doesn't have a saved location yet (see Manage) — try picking a different location instead."
        : "Search for a town above, then pick the closest tide station.";
      nextBtn.disabled = true;
      return;
    }
    statusEl.textContent = "Loading sunrise, moon phase & tides for " + (loc.name || "this location") + "…";
    nextBtn.disabled = true;
    const seq = ++ttReqSeq;
    try {
      const data = await R.fetchTideTimelineDataClient(loc.lat, loc.lon, loc.stationId);
      if (seq !== ttReqSeq) return;
      R.drawTideTimelineCardClient(ctx, tideTimelineCardFor(data, loc));
      statusEl.textContent = "This is the real card — it updates itself daily.";
      nextBtn.disabled = false;
    } catch (err) {
      if (seq !== ttReqSeq) return;
      console.error("Couldn't load Sun/Moon/Tide preview:", err);
      statusEl.textContent = "Couldn't load tide data for this location right now — you can still send it; it'll catch up on its own daily schedule.";
      nextBtn.disabled = false;
    }
  }
  ttRedraw();

  body.querySelectorAll("[data-loc]").forEach((row) => {
    row.addEventListener("click", () => {
      const useDevice = row.dataset.loc === "device";
      if (useDevice === answer.useDeviceLocation) return;
      answer.useDeviceLocation = useDevice;
      renderTideTimelineStep(body, entry, isLast);
    });
  });

  if (!answer.useDeviceLocation) {
    const searchInput = document.getElementById("ttTownSearch");
    const resultsEl = document.getElementById("ttSearchResults");
    const stationMapEl = document.getElementById("ttStationMap");
    const stationListEl = document.getElementById("ttStationList");
    let searchAbort = null;
    let searchTimer = null;
    let stationMap = null;
    let stationMarkers = [];

    function clearStationMap() {
      if (stationMap) { stationMap.remove(); stationMap = null; }
      stationMarkers = [];
      stationMapEl.style.display = "none";
    }

    // Same NOAA-station-map idea as the original editor's Timeline/Fishing
    // Spot pickers (design-v1-archive/index.html's renderTimelineStationMap) -- a
    // town marker plus one marker per nearby station, clickable either
    // here or in the list below.
    function renderStationMap() {
      clearStationMap();
      if (typeof L === "undefined" || !answer.stations.length || !answer.townPick || typeof answer.townPick.lat !== "number") return;
      try {
        stationMapEl.style.display = "block";
        stationMap = L.map(stationMapEl, { zoomControl: true, attributionControl: true }).setView([answer.townPick.lat, answer.townPick.lon], 11);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(stationMap);

        const townIcon = L.divIcon({ className: "loc-town-marker", html: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 2c-4 0-7 3-7 7 0 5 7 13 7 13s7-8 7-13c0-4-3-7-7-7z" fill="#C97456" stroke="#1F3347" stroke-width="1"/><circle cx="12" cy="9" r="2.4" fill="#fff"/></svg>', iconSize: [20, 20] });
        const stationIcon = L.divIcon({ className: "loc-station-marker", html: "<span></span>", iconSize: [12, 12] });
        const selectedIcon = L.divIcon({ className: "loc-station-marker selected", html: "<span></span>", iconSize: [16, 16] });

        const townMarker = L.marker([answer.townPick.lat, answer.townPick.lon], { icon: townIcon }).addTo(stationMap);
        stationMarkers.push(townMarker);
        answer.stations.forEach((s) => {
          const marker = L.marker([s.lat, s.lon], { icon: answer.selectedStation && answer.selectedStation.id === s.id ? selectedIcon : stationIcon }).addTo(stationMap);
          marker._stationId = s.id;
          marker.on("click", () => selectStation(s));
          stationMarkers.push(marker);
        });
      } catch (err) {
        console.error("Tide station map failed to load:", err);
        clearStationMap();
      }
    }

    function updateStationMapIcons() {
      stationMarkers.forEach((m) => {
        if (!m._stationId) return;
        const sel = !!(answer.selectedStation && m._stationId === answer.selectedStation.id);
        m.setIcon(L.divIcon({ className: "loc-station-marker" + (sel ? " selected" : ""), html: "<span></span>", iconSize: sel ? [16, 16] : [12, 12] }));
      });
    }

    function renderStationList() {
      if (!answer.stations.length) { stationListEl.innerHTML = ""; return; }
      stationListEl.innerHTML = answer.stations.map((s) =>
        '<label class="loc-station-row' + (answer.selectedStation && answer.selectedStation.id === s.id ? " selected" : "") + '" data-station-id="' + escapeAttr(String(s.id)) + '">'
        + '<input type="radio" name="ttStation"' + (answer.selectedStation && answer.selectedStation.id === s.id ? " checked" : "") + '>'
        + '<span><span class="loc-station-name">' + escapeHtmlLocal(s.name) + '</span><span class="loc-station-meta">Station ' + escapeHtmlLocal(String(s.id)) + " · " + s.distance.toFixed(1) + " mi away</span></span>"
        + "</label>"
      ).join("");
      stationListEl.querySelectorAll("[data-station-id]").forEach((row) => {
        row.addEventListener("click", () => {
          const s = answer.stations.find((st) => String(st.id) === row.dataset.stationId);
          if (s) selectStation(s);
        });
      });
    }

    function selectStation(s) {
      answer.selectedStation = s;
      answer.customLocation = { lat: s.lat, lon: s.lon, stationId: s.id, name: (answer.townPick && answer.townPick.name) || s.name };
      renderStationList();
      updateStationMapIcons();
      ttRedraw();
    }

    renderStationList();
    renderStationMap();

    async function loadStationsFor(town) {
      document.getElementById("ttStatus").textContent = "Finding nearby tide stations…";
      try {
        const all = await fetchAllTideStationsClient();
        answer.stations = all
          .map((s) => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lng !== undefined ? s.lng : s.lon }))
          .map((s) => Object.assign(s, { distance: haversineMilesLocal(town.lat, town.lon, s.lat, s.lon) }))
          .filter((s) => s.distance <= 100)
          .sort((a, b) => a.distance - b.distance)
          .slice(0, 8);
        answer.selectedStation = null;
        answer.customLocation = null;
        renderStationList();
        renderStationMap();
        document.getElementById("ttStatus").textContent = answer.stations.length ? "Pick the closest tide station." : "No tide stations found within 100 miles of that spot.";
        ttRedraw();
      } catch (err) {
        console.error("Couldn't load nearby tide stations:", err);
        document.getElementById("ttStatus").textContent = "Couldn't load nearby tide stations right now.";
      }
    }

    searchInput.addEventListener("input", () => {
      const q = searchInput.value.trim();
      clearTimeout(searchTimer);
      if (q.length < 3) { resultsEl.innerHTML = ""; return; }
      searchTimer = setTimeout(() => runSearch(q), 350);
    });

    async function runSearch(q) {
      if (searchAbort) searchAbort.abort();
      searchAbort = new AbortController();
      resultsEl.innerHTML = '<div class="loc-search-result-row">Searching…</div>';
      try {
        const resp = await fetch(
          "https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=us&addressdetails=1&limit=6&q=" + encodeURIComponent(q),
          { signal: searchAbort.signal }
        );
        const results = await resp.json();
        resultsEl.innerHTML = "";
        if (!results.length) { resultsEl.innerHTML = '<div class="loc-search-result-row">No matches</div>'; return; }
        results.forEach((r) => {
          const row = document.createElement("div");
          row.className = "loc-search-result-row";
          row.textContent = r.display_name;
          row.addEventListener("click", () => {
            resultsEl.innerHTML = "";
            const name = (r.address && (r.address.city || r.address.town || r.address.village)) || r.name || r.display_name;
            answer.townPick = { name, displayName: r.display_name, lat: parseFloat(r.lat), lon: parseFloat(r.lon) };
            searchInput.value = r.display_name;
            loadStationsFor(answer.townPick);
          });
          resultsEl.appendChild(row);
        });
      } catch (err) {
        if (err.name === "AbortError") return;
        console.error("Town search failed:", err);
        resultsEl.innerHTML = '<div class="loc-search-result-row">Search failed — try again</div>';
      }
    }
  }

  document.getElementById("ttNextBtn").addEventListener("click", () => {
    if (document.getElementById("ttNextBtn").disabled) return;
    goToNextSetupStep();
  });
}

// ---- Upload photo step ----
// Unlike Countdown/Team (one fixed slot each), this screen is a small
// open-ended collage: any number of photos and short text labels, each
// independently draggable/resizable and selectable by tapping it, laid
// out and composited the same way "Draw your own" would, just without
// the pen/sticker tools -- unselected objects stay exactly where they
// are; only the one most recently tapped (or just added) responds to
// the next drag/pinch, same object-picking idea as hitTest below.
let upTextSerial = 0;
function newUploadTextObj(index) {
  const fontOpt = fontOptionFor(CD_FONT_KEY);
  return {
    kind: "text", _id: "t" + (++upTextSerial), content: "New text",
    x: R.CANVAS_WIDTH / 2, y: R.CANVAS_HEIGHT / 2 + index * 34,
    size: 40, fontKey: fontOpt.key, font: fontOpt.font, outline: fontOpt.outline, wrap: false
  };
}
function newUploadPhotoObj(canvas, style, sourceImg) {
  return { kind: "photo", _id: "p" + (++upTextSerial), canvas, style, sourceImg, transform: defaultPhotoTransform() };
}

function renderUploadPhotoStep(body, entry, isLast) {
  const answer = state.setupAnswers.uploadPhoto || (state.setupAnswers.uploadPhoto = { photos: [], texts: [], selectedId: null });
  if (!answer.photos) answer.photos = [];
  if (!answer.texts) answer.texts = [];
  const hasAny = answer.photos.length > 0 || answer.texts.length > 0;

  function selectedObj() {
    if (!answer.selectedId) return null;
    return answer.photos.find((p) => p._id === answer.selectedId) || answer.texts.find((t) => t._id === answer.selectedId) || null;
  }

  const selected = selectedObj();
  const selectedControlsHtml = (() => {
    if (!selected) return "";
    if (selected.kind === "photo") {
      return ''
        + '<div class="resize-row"><span class="resize-label">Size</span><input type="range" id="upSizeSlider" min="40" max="300" value="' + Math.round((selected.transform.scale || 1) * 100) + '"><button type="button" class="ghost-btn" id="upResetBtn">Reset</button></div>'
        + '<div class="photo-row"><button type="button" class="ghost-btn" id="upChangeStyleBtn">Try a different style</button><button type="button" class="ghost-btn" id="upRemoveBtn">Remove</button></div>';
    }
    return ''
      + '<div class="field-block"><input type="text" id="upTextContentInput" class="field-input" maxlength="40" value="' + escapeAttr(selected.content) + '"></div>'
      + '<div class="style-row" id="upTextFontRow">' + FONT_OPTIONS.map((f) => '<button type="button" class="style-btn' + (selected.fontKey === f.key ? " active" : "") + '" data-font-key="' + f.key + '">' + f.label + "</button>").join("") + "</div>"
      + '<div class="resize-row"><span class="resize-label">Size</span><input type="range" id="upSizeSlider" min="14" max="100" value="' + selected.size + '"><button type="button" class="ghost-btn" id="upRemoveBtn">Remove</button></div>';
  })();

  body.innerHTML = ''
    + '<h1 class="v2-title" style="font-size:22px;">Upload a photo</h1>'
    + '<p class="v2-subtitle">Add one or more photos and bits of text, then arrange them however you like.</p>'
    + '<input type="file" accept="image/*" id="upPhotoInput" style="display:none;">'
    + '<div class="photo-row">'
    + '<button type="button" class="photo-choice-btn dashed" id="upAddPhotoBtn">\u{1F4F7} Add a photo</button>'
    + '<button type="button" class="photo-choice-btn solid" id="upAddTextBtn">T Add text</button>'
    + "</div>"
    + '<span class="preview-label">Preview</span>'
    + (hasAny ? '<p class="reposition-hint">Tap something to select it, then drag to move or pinch to resize.</p>' : "")
    + '<div class="live-preview-frame' + (hasAny ? " draggable" : "") + '"><canvas id="upPreviewCanvas" width="' + R.CANVAS_WIDTH + '" height="' + R.CANVAS_HEIGHT + '"></canvas></div>'
    + selectedControlsHtml
    + '<p class="setup-status" id="upStatus">' + (hasAny ? "" : "Add a photo or some text to get started.") + '</p>'
    + '<button type="button" class="big-btn" id="upNextBtn"' + (hasAny ? "" : " disabled") + '>' + finishStepLabel(isLast, "Next →") + "</button>";

  const upPreviewCanvas = document.getElementById("upPreviewCanvas");
  const upCtx = upPreviewCanvas.getContext("2d");

  function objBounds(obj) {
    return obj.kind === "photo" ? photoTransformedBounds(obj.canvas, UP_PHOTO_BOX, obj.transform) : countdownTextBounds(upCtx, obj.content, obj, 0);
  }

  function redraw() {
    upCtx.fillStyle = "#fff"; upCtx.fillRect(0, 0, R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
    answer.photos.forEach((p) => drawPhotoTransformed(upCtx, p.canvas, UP_PHOTO_BOX, p.transform, FULL_CANVAS_BOX));
    answer.texts.forEach((t) => drawCountdownText(upCtx, t.content, t, 0));
    const sel = selectedObj();
    if (sel) {
      const b = objBounds(sel);
      upCtx.save();
      upCtx.strokeStyle = "#2C4A63"; upCtx.lineWidth = 2; upCtx.setLineDash([6, 4]);
      upCtx.strokeRect(b.x, b.y, b.w, b.h);
      upCtx.restore();
    }
    const slider = document.getElementById("upSizeSlider");
    if (slider && sel) slider.value = sel.kind === "photo" ? Math.round((sel.transform.scale || 1) * 100) : sel.size;
  }
  redraw();

  function select(id) {
    answer.selectedId = id;
    renderUploadPhotoStep(body, entry, isLast);
  }

  function hitObjectAt(x, y) {
    const all = answer.photos.concat(answer.texts); // texts drawn last -> on top -> check them first
    for (let i = all.length - 1; i >= 0; i--) {
      const b = objBounds(all[i]);
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return all[i];
    }
    return null;
  }

  // Dragging/pinching always acts on whichever object is ALREADY
  // selected -- hitTest only gates whether this gesture may start (must
  // begin within the selected object's own bounds), it never changes
  // the selection itself. Changing the selection happens separately,
  // below, on a plain tap (pointerdown+up with barely any movement)
  // instead: re-rendering from inside this gesture's own hitTest would
  // replace the very canvas element it's running on mid-gesture.
  attachPanPinchGesture(upPreviewCanvas, (x, y) => {
    const obj = selectedObj();
    if (!obj) return false;
    const b = objBounds(obj);
    return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  }, {
    onPan: (dx, dy) => {
      const obj = selectedObj();
      if (!obj) return;
      if (obj.kind === "photo") { obj.transform.offsetX = (obj.transform.offsetX || 0) + dx; obj.transform.offsetY = (obj.transform.offsetY || 0) + dy; }
      else { obj.x += dx; obj.y += dy; }
      redraw();
    },
    onPinch: (ratio) => {
      const obj = selectedObj();
      if (!obj) return;
      if (obj.kind === "photo") obj.transform.scale = Math.max(0.4, Math.min(3, (obj.transform.scale || 1) * ratio));
      else obj.size = Math.max(14, Math.min(100, Math.round(obj.size * ratio)));
      redraw();
    }
  });

  // Separate, lightweight tap-to-select -- tracks its own down point so
  // it only fires for a real tap (little to no movement since
  // pointerdown), not the tail end of a drag that happened to end over
  // a different object.
  let tapDown = null;
  upPreviewCanvas.addEventListener("pointerdown", (evt) => {
    tapDown = { x: evt.clientX, y: evt.clientY, id: evt.pointerId };
  });
  upPreviewCanvas.addEventListener("pointerup", (evt) => {
    if (!tapDown || tapDown.id !== evt.pointerId) return;
    const moved = Math.hypot(evt.clientX - tapDown.x, evt.clientY - tapDown.y);
    tapDown = null;
    if (moved > 6) return;
    const rect = upPreviewCanvas.getBoundingClientRect();
    const sf = upPreviewCanvas.width / rect.width;
    const hit = hitObjectAt((evt.clientX - rect.left) * sf, (evt.clientY - rect.top) * sf);
    if (hit && hit._id !== answer.selectedId) select(hit._id);
  });

  function choosePhoto(canvas, style, sourceImg, replacingId) {
    if (replacingId) {
      const existing = answer.photos.find((p) => p._id === replacingId);
      if (existing) { existing.canvas = canvas; existing.style = style; existing.sourceImg = sourceImg; }
    } else {
      const obj = newUploadPhotoObj(canvas, style, sourceImg);
      answer.photos.push(obj);
      answer.selectedId = obj._id;
    }
    renderUploadPhotoStep(body, entry, isLast);
  }

  document.getElementById("upAddPhotoBtn").addEventListener("click", () => document.getElementById("upPhotoInput").click());
  document.getElementById("upPhotoInput").addEventListener("change", (evt) => {
    const file = evt.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => openPhotoStyleModal(img, (canvas, style) => choosePhoto(canvas, style, img, null));
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
    evt.target.value = "";
  });

  document.getElementById("upAddTextBtn").addEventListener("click", () => {
    const obj = newUploadTextObj(answer.texts.length);
    answer.texts.push(obj);
    answer.selectedId = obj._id;
    renderUploadPhotoStep(body, entry, isLast);
  });

  if (selected) {
    const upRemoveBtn = document.getElementById("upRemoveBtn");
    upRemoveBtn.addEventListener("click", () => {
      answer.photos = answer.photos.filter((p) => p._id !== selected._id);
      answer.texts = answer.texts.filter((t) => t._id !== selected._id);
      answer.selectedId = null;
      renderUploadPhotoStep(body, entry, isLast);
    });
    const upSizeSlider = document.getElementById("upSizeSlider");
    upSizeSlider.addEventListener("input", (evt) => {
      if (selected.kind === "photo") selected.transform.scale = parseInt(evt.target.value, 10) / 100;
      else selected.size = parseInt(evt.target.value, 10);
      redraw();
    });
    if (selected.kind === "photo") {
      document.getElementById("upResetBtn").addEventListener("click", () => {
        selected.transform = defaultPhotoTransform();
        upSizeSlider.value = 100;
        redraw();
      });
      document.getElementById("upChangeStyleBtn").addEventListener("click", () => {
        if (selected.sourceImg) openPhotoStyleModal(selected.sourceImg, (canvas, style) => choosePhoto(canvas, style, selected.sourceImg, selected._id));
      });
    } else {
      document.getElementById("upTextContentInput").addEventListener("input", (evt) => {
        selected.content = evt.target.value;
        redraw();
      });
      document.querySelectorAll("#upTextFontRow [data-font-key]").forEach((btn) => btn.addEventListener("click", () => {
        const opt = fontOptionFor(btn.dataset.fontKey);
        selected.fontKey = opt.key; selected.font = opt.font; selected.outline = opt.outline;
        renderUploadPhotoStep(body, entry, isLast);
      }));
    }
  }

  document.getElementById("upNextBtn").addEventListener("click", () => {
    if (!hasAny) return;
    goToNextSetupStep();
  });
}

// ---- Draw your own ----
// Not an in-wizard form like Countdown/Team/Upload Photo -- it hands off
// to draw.html, a standalone page (the same canvas editor as before,
// native to this flow rather than a tab out to a different-feeling
// site). Always the last queued step (see onPickNext's reordering), so
// by the time someone reaches it every OTHER picked slot is set up;
// this step's own job is just to send those now and then move on, same
// as any other final step would.
function renderExternalStep(body, entry, isLast) {
  const slotNum = currentSlotNumberForSetupId(entry.id);
  const editorUrl = "./draw.html?id=" + encodeURIComponent(deviceId) + "&screen=" + slotNum;
  body.innerHTML = ''
    + '<h1 class="v2-title" style="font-size:22px;">Draw your own — slot ' + slotNum + "</h1>"
    + '<p class="v2-subtitle">Opening the drawing tool&hellip;</p>';
  // No "Continue" click needed -- this step has nothing left to confirm,
  // so it heads straight into the editor itself. In the full wizard,
  // draw-your-own is always sorted to the LAST setup step (see setupQueue's
  // sort in boot()), so every other slot's answers are already collected
  // and safe to send now, before the page navigates away to draw.html.
  (async () => {
    if (!state.setupSingleSlot) {
      logFunnelEvent("setup_completed", { types: state.setupQueue.slice() });
      await publishAllQueuedPicks();
      logFunnelEvent("sent_to_clock");
      await markHasCustomScreen();
    }
    window.location.href = editorUrl;
  })();
}

// "Other screen options" is a 7th pick-card that lets one of the 3
// slots be "figure this out in the full picker" instead of a fixed
// type -- reusing the exact same gallery (and its existing single-slot
// staging via onGalleryUse/onLocalInfoCardUse) that Home's own Swap
// screen already opens, rather than building a second picker. Always
// sorted to the LAST setup step (see onPickNext), so every other
// slot's answers are already collected and safe to send now, before
// handing off to the gallery.
function renderBrowseGalleryStep(body, entry, isLast) {
  const slotNum = currentSlotNumberForSetupId(entry.id);
  body.innerHTML = ''
    + '<h1 class="v2-title" style="font-size:22px;">Other screen options — slot ' + slotNum + "</h1>"
    + '<p class="v2-subtitle">Opening the picker&hellip;</p>';
  (async () => {
    if (!state.setupSingleSlot) {
      logFunnelEvent("setup_completed", { types: state.setupQueue.slice() });
      await publishAllQueuedPicks();
      logFunnelEvent("sent_to_clock");
      await markHasCustomScreen();
    }
    openGallery(slotNum, "all");
  })();
}

function currentSlotNumberForSetupId(id) {
  if (state.setupSingleSlot) return state.setupSingleSlot;
  const idx = state.pickSelections.indexOf(id);
  return idx === -1 ? 1 : idx + 1;
}

// Publishes every picked, non-"draw your own" slot from state.pickSelections
// -- shared by finishSetupAndSend (the normal end of the wizard) and the
// "Draw your own" step's own handoff (which publishes everything ELSE
// before handing off to draw.html, since that page -- not this wizard --
// is what finishes that one slot).
async function publishAllQueuedPicks() {
  for (let i = 0; i < state.pickSelections.length; i++) {
    const id = state.pickSelections[i];
    const entry = registryById(id);
    const slotNum = i + 1;
    if (entry.setupKind === "external" || entry.setupKind === "browseGallery") continue; // handled separately -- draw.html, or the gallery itself, finishes this slot
    const answer = entry.needsSetup ? (state.setupAnswers[entry.setupKind] || state.setupAnswers[id]) : null;
    try { await publishRegistryChoice(entry, slotNum, answer); }
    catch (err) { console.error("Couldn't publish slot " + slotNum + ":", err); }
  }
}

async function finishSetupAndSend() {
  // Single-slot Swap/Edit stages the result for review on Home instead
  // of publishing it immediately -- the very first "Pick 3 screens"
  // wizard still sends everything the moment this (its own, only)
  // final step completes, same as always.
  if (state.setupSingleSlot) {
    appEl.innerHTML = '<p class="status-msg">Preparing your screen…</p>';
    logFunnelEvent("setup_completed", { types: state.setupQueue.slice() });
    const id = state.setupQueue[0];
    const entry = registryById(id);
    if (entry.setupKind !== "external") {
      state.stagingMode = true;
      state.stagingEntryId = id;
      try { await publishRegistryChoice(entry, state.setupSingleSlot, state.setupAnswers[entry.setupKind] || state.setupAnswers[id]); }
      catch (err) { console.error("Couldn't prepare slot " + state.setupSingleSlot + ":", err); }
      state.stagingMode = false;
      state.stagingEntryId = null;
    }
    state.setupSingleSlot = null;
    setView("home");
    return;
  }

  appEl.innerHTML = '<p class="status-msg">Sending to your clock…</p>';
  logFunnelEvent("setup_completed", { types: state.setupQueue.slice() });
  await publishAllQueuedPicks();
  logFunnelEvent("sent_to_clock");
  await markHasCustomScreen();
  for (let i = 0; i < 3; i++) state.slots[i + 1] = await loadSlotState(i + 1);
  setView("home");
}

// ================= Publish dispatch =================
async function publishRegistryChoice(entry, slotNum, answer) {
  if (!entry) return;
  if (entry.id === "beachBuddy") return publishBeachBuddy(slotNum);
  if (entry.id === "countdown") return publishCountdown(slotNum, answer);
  if (entry.id === "team") return publishTeam(slotNum, answer);
  if (entry.id === "ocnjEvents") return publishOcnjEvents(slotNum);
  if (entry.id === "tideTimeline") return publishTideTimeline(slotNum, answer);
  if (entry.id === "uploadPhoto") return publishUploadPhoto(slotNum, answer);
  // drawOwn: nothing to publish here -- the editor tab (or the person's
  // own next visit there) handles that slot's publish independently.
}

async function finishPublish(slotNum, fullCanvas, dynamicMeta, baseCanvasForDynamic, packSource) {
  if (state.stagingMode) {
    // A single-slot Swap/Edit -- stash the computed design instead of
    // uploading it; Home's own Save action is what actually writes any
    // of this, via the exact same finishPublish call (just without
    // stagingMode set), reusing these same in-memory canvases.
    state.stagedSlots[slotNum] = { entryId: state.stagingEntryId, dynamicMeta, full: fullCanvas, base: baseCanvasForDynamic, packSource };
    state.stagedSettings[rotationField(slotNum)] = true;
    return;
  }
  // packSource lets a caller (draw.html's handoff) pack a DIFFERENT,
  // non-inverted canvas with an explicit inverted flag -- R.packTo1Bit's
  // inverted-mode threshold isn't just "normal threshold on CSS-flipped
  // pixels" (it compares against the same cutoff with the opposite
  // operator, not the complementary cutoff), so baking a CSS-style
  // invert into fullCanvas first and packing it "normally" would pack
  // the wrong bits for any non-near-binary (midtone) pixel.
  const packed = packSource ? R.packTo1Bit(packSource.canvas, packSource.inverted) : R.packTo1Bit(fullCanvas);
  const binBlob = new Blob([packed], { type: "application/octet-stream" });
  await uploadToScreenPaths(slotNum, ".bin", binBlob);
  const pngBlob = await toPreviewPngBlob(fullCanvas);
  if (pngBlob) await uploadToScreenPaths(slotNum, ".png", pngBlob);
  if (dynamicMeta) {
    const baseBlob = await toPreviewPngBlob(baseCanvasForDynamic);
    if (baseBlob) await uploadToScreenPaths(slotNum, "-base.png", baseBlob);
    const metaBlob = new Blob([JSON.stringify(dynamicMeta)], { type: "application/json" });
    await uploadToScreenPaths(slotNum, "-dynamic.json", metaBlob);
  } else {
    await deleteFromScreenPaths(slotNum, "-base.png");
    await deleteFromScreenPaths(slotNum, "-dynamic.json");
  }
  try {
    state.settings = await updateSettingsField(rotationField(slotNum), true, state.settings);
  } catch (err) {
    console.error("Couldn't enable rotation for slot " + slotNum + ":", err);
  }
}

async function publishBeachBuddy(slotNum) {
  const full = blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
  const ctx = full.getContext("2d");
  const hasLoc = state.location && typeof state.location.lat === "number" && state.location.stationId;
  const dynamicMeta = {
    type: "beachBuddy",
    lat: hasLoc ? state.location.lat : null, lon: hasLoc ? state.location.lon : null, stationId: hasLoc ? state.location.stationId : null,
    x: R.CANVAS_WIDTH / 2, y: R.CANVAS_HEIGHT / 2, size: 64, fontKey: "serif", outline: false, inverted: false
  };
  if (hasLoc) {
    try {
      const data = await R.fetchTideCardDataClient(state.location.lat, state.location.lon, state.location.stationId);
      const mood = R.moodForBeachDataClient(data, new Date());
      const artCanvas = await R.fetchBeachBuddyArtClient(mood.pose, mood.props && mood.props.includes("sun"));
      if (artCanvas) R.drawBeachBuddyArtCardClient(ctx, mood, artCanvas);
      else R.drawBeachBuddyCardClient(ctx, mood);
    } catch (err) {
      console.error("Couldn't load Beach Buddy data for the initial card (will catch up on its own hourly schedule):", err);
      R.drawBeachBuddyCardClient(ctx, { pose: "lounging", headline: "BEACH BUDDY", sub: null, props: ["wave"] });
    }
  } else {
    R.drawBeachBuddyCardClient(ctx, { pose: "lounging", headline: "SET YOUR LOCATION", sub: "SEE MANAGE", props: [] });
  }
  await finishPublish(slotNum, full, dynamicMeta, blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT));
}

async function publishCountdown(slotNum, answer) {
  if (!answer || !answer.date) throw new Error("Missing countdown answer");
  const base = blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
  const baseCtx = base.getContext("2d");
  if (answer.photoCanvas) {
    drawPhotoTransformed(baseCtx, answer.photoCanvas, CD_PHOTO_BOX, answer.photoTransform, FULL_CANVAS_BOX);
  } else if (answer.iconName) {
    baseCtx.fillStyle = "#000"; baseCtx.strokeStyle = "#000";
    R.ICONS[answer.iconName](baseCtx, CD_PHOTO_BOX.x + CD_PHOTO_BOX.w / 2, CD_PHOTO_BOX.y + CD_PHOTO_BOX.h / 2, Math.min(CD_PHOTO_BOX.w, CD_PHOTO_BOX.h) * 0.7);
  } else if (answer.existingBaseImage) {
    // A caller republishing without a freshly picked photo (Home's "Send
    // now", or re-entering the setup step without changing the photo)
    // falls back to the photo/icon already published for this slot,
    // drawn 1:1, rather than silently wiping it with a blank background.
    baseCtx.drawImage(answer.existingBaseImage, 0, 0, R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
  }
  const full = blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
  const fullCtx = full.getContext("2d");
  fullCtx.drawImage(base, 0, 0);
  // answer.text carries whatever the person dragged/resized/picked a
  // font for in the live step; a caller that skips the wizard (e.g.
  // Home's "Send now", which re-publishes from saved dynamicMeta alone)
  // won't have one, so fall back to the same auto-placement the step
  // starts from.
  const textState = answer.text || defaultCountdownTextState(fullCtx, answer, null, true);
  const text = R.formatCountdownText(R.daysUntil(answer.date), answer.label);
  // Keeps the same (narrower) text column a photo/icon already implied
  // even if existingBaseImage's fetch itself failed this one time
  // (answer.hadPhotoOrIcon) -- the photo stays missing either way then,
  // but the text doesn't also jump to the wide no-photo layout.
  const hasPhoto = !!(answer.photoCanvas || answer.iconName || answer.existingBaseImage || answer.hadPhotoOrIcon);
  const wrapMaxWidth = countdownTextLayout(hasPhoto).maxWidth;
  drawCountdownText(fullCtx, text, textState, wrapMaxWidth);
  const dynamicMeta = {
    type: "countdown", targetDate: answer.date, label: answer.label || "",
    x: textState.x, y: textState.y, size: textState.size, fontKey: textState.fontKey, outline: textState.outline, inverted: false,
    // The daily Cloud Function regen job (functions/lib/dynamic.js)
    // reads these two to redraw this text wrapped the same way every
    // day -- it mirrors this file's own wrapTextLines/drawCountdownText
    // exactly, so a "Multiple lines" countdown keeps wrapping correctly
    // on every auto-refresh, not just the moment it's first sent.
    wrap: !!textState.wrap, wrapMaxWidth
  };
  await finishPublish(slotNum, full, dynamicMeta, base);
}

async function publishTeam(slotNum, answer) {
  if (!answer || !answer.teamId) throw new Error("Missing team answer");
  const full = blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
  const ctx = full.getContext("2d");
  if (answer.card) R.drawGameDayCardClient(ctx, answer.card);
  else if (answer.offSeasonCard) R.drawTeamOffSeasonCardClient(ctx, answer.offSeasonCard);
  const dynamicMeta = {
    type: "team", sport: answer.sport, league: answer.league, teamId: answer.teamId, teamName: answer.teamName,
    x: R.CANVAS_WIDTH / 2, y: R.CANVAS_HEIGHT / 2, size: 64, fontKey: "serif", outline: false, inverted: false
  };
  await finishPublish(slotNum, full, dynamicMeta, blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT));
}

async function publishOcnjEvents(slotNum) {
  const full = blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
  const ctx = full.getContext("2d");
  const hasLoc = state.location && typeof state.location.lat === "number";
  const dynamicMeta = {
    type: "ocnjEvents",
    lat: hasLoc ? state.location.lat : null, lon: hasLoc ? state.location.lon : null, stationId: hasLoc ? state.location.stationId : null,
    townName: (state.location && state.location.name) || "", srfZone: null, srfOffice: null, srfProductPrefix: null, coastFacingDirection: null,
    x: R.CANVAS_WIDTH / 2, y: R.CANVAS_HEIGHT / 2, size: 64, fontKey: "serif", outline: false, inverted: false
  };
  try {
    const data = await R.fetchOcnjEventsCardDataClient();
    R.drawOcnjEventsCardClient(ctx, data);
  } catch (err) {
    console.error("Couldn't load OC Events for the initial card (will catch up on its own daily schedule):", err);
  }
  await finishPublish(slotNum, full, dynamicMeta, blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT));
}

async function publishTideTimeline(slotNum, answer) {
  const full = blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
  const ctx = full.getContext("2d");
  const useCustom = !!(answer && answer.useDeviceLocation === false && answer.customLocation);
  const loc = useCustom ? answer.customLocation : state.location;
  const hasLoc = loc && typeof loc.lat === "number" && loc.stationId;
  const dynamicMeta = {
    type: "tideTimeline",
    lat: hasLoc ? loc.lat : null, lon: hasLoc ? loc.lon : null, stationId: hasLoc ? loc.stationId : null,
    townName: (loc && loc.name) || "", customLocation: useCustom,
    x: R.CANVAS_WIDTH / 2, y: R.CANVAS_HEIGHT / 2, size: 64, fontKey: "serif", outline: false, inverted: false
  };
  if (hasLoc) {
    try {
      const data = await R.fetchTideTimelineDataClient(loc.lat, loc.lon, loc.stationId);
      R.drawTideTimelineCardClient(ctx, tideTimelineCardFor(data, loc));
    } catch (err) {
      console.error("Couldn't load Sun/Moon/Tide for the initial card:", err);
    }
  } else {
    drawTextObj(ctx, "Set a device location to see tides (see Manage)", { x: R.CANVAS_WIDTH / 2, y: R.CANVAS_HEIGHT / 2, size: 22, font: "Georgia, serif", outline: false });
  }
  await finishPublish(slotNum, full, dynamicMeta, blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT));
}

async function publishUploadPhoto(slotNum, answer) {
  const photos = (answer && answer.photos) || [];
  const texts = (answer && answer.texts) || [];
  if (!photos.length && !texts.length) throw new Error("Missing photo/text answer");
  const full = blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
  const ctx = full.getContext("2d");
  photos.forEach((p) => drawPhotoTransformed(ctx, p.canvas, UP_PHOTO_BOX, p.transform, FULL_CANVAS_BOX));
  texts.forEach((t) => drawCountdownText(ctx, t.content, t, 0));
  await finishPublish(slotNum, full, null, null); // static-only -- no dynamic layer, no daily redraw needed
}

// ================= Home ("My 3 Custom Screens") =================
const DYNAMIC_REGISTRY_IDS = ["countdown", "team", "beachBuddy", "tideTimeline", "ocnjEvents"];

function resolveSlotDisplay(slotNum) {
  const staged = state.stagedSlots[slotNum];
  if (staged) {
    // A registry setup step (Countdown, Team, Upload Photo, ...) always
    // knows its own entryId when it stages. draw.html's handoff doesn't --
    // it hands off whatever dynamic layer (or none) the drawing had, which
    // can be a type outside this registry entirely (news/tide/localInfo),
    // so it's classified the same way an already-published slot with that
    // same dynamicMeta would be (see the fallback below).
    if (staged.entryId) return { kind: "registry", id: staged.entryId, meta: staged.dynamicMeta || {}, staged: true, stagedFullCanvas: staged.full };
    const meta = staged.dynamicMeta;
    if (!meta) return { kind: "custom", staged: true, stagedFullCanvas: staged.full };
    if (DYNAMIC_REGISTRY_IDS.includes(meta.type)) return { kind: "registry", id: meta.type, meta, staged: true, stagedFullCanvas: staged.full };
    return { kind: "otherDynamic", type: meta.type, meta, staged: true, stagedFullCanvas: staged.full };
  }
  const slot = state.slots[slotNum];
  if (!slot || !slot.hasPng) return { kind: "empty" };
  const meta = slot.dynamicMeta;
  if (!meta) return { kind: "custom" };
  if (DYNAMIC_REGISTRY_IDS.includes(meta.type)) return { kind: "registry", id: meta.type, meta };
  return { kind: "otherDynamic", type: meta.type, meta };
}

function slotRotationOn(slotNum) {
  const field = rotationField(slotNum);
  if (field in state.stagedSettings) return !!state.stagedSettings[field];
  const settings = state.settings;
  if (settings && field in settings) return !!settings[field];
  return !!SETTINGS_DEFAULTS[field];
}

function renderHome() {
  const cardsHtml = [1, 2, 3].map((slotNum) => renderSlotCardHtml(slotNum)).join("");
  const pending = hasPendingChanges();
  appEl.innerHTML = ''
    + '<h1 class="v2-title">My 3 Custom Screens</h1>'
    + '<p class="v2-subtitle">Everything here updates itself once it’s set up.</p>'
    + cardsHtml
    + '<div class="sticky-bar"><span class="sticky-bar-note" id="homeSaveNote">' + (pending ? "You have changes not sent to your clock yet" : "✓ All set — on your clock within ~5 min") + '</span>'
    + '<div class="sticky-bar-row"><button type="button" class="big-btn" id="homeSaveBtn"' + (pending ? "" : " disabled") + '>Save changes</button></div></div>';

  [1, 2, 3].forEach((slotNum) => {
    const img = document.getElementById("slotPreviewImg" + slotNum);
    const canvas = document.getElementById("slotPreviewCanvas" + slotNum);
    const display = resolveSlotDisplay(slotNum);
    if (canvas && display.kind === "empty") {
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#999"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.font = "700 14px 'Work Sans', sans-serif";
      ctx.fillText("Nothing set up yet", canvas.width / 2, canvas.height / 2);
    } else if (canvas && display.staged) {
      canvas.getContext("2d").drawImage(display.stagedFullCanvas, 0, 0);
    }
    const toggle = document.getElementById("slotToggle" + slotNum);
    if (toggle) toggle.addEventListener("change", () => onSlotToggle(slotNum, toggle.checked));
    const swapBtn = document.getElementById("slotSwapBtn" + slotNum);
    if (swapBtn) swapBtn.addEventListener("click", () => openGallery(slotNum, "all"));
    const editBtn = document.getElementById("slotEditBtn" + slotNum);
    if (editBtn) editBtn.addEventListener("click", () => openSingleSlotEdit(slotNum, display));
  });

  const homeSaveBtn = document.getElementById("homeSaveBtn");
  if (homeSaveBtn) homeSaveBtn.addEventListener("click", onSaveChanges);
}

function renderSlotCardHtml(slotNum) {
  const display = resolveSlotDisplay(slotNum);
  const entry = display.kind === "registry" ? registryById(display.id) : null;
  const title = entry ? entry.name : (display.kind === "custom" ? "Custom design" : (display.kind === "otherDynamic" ? "Local Info (" + display.type + ")" : "Nothing set up yet"));
  const desc = entry ? entry.description : (display.kind === "custom" ? "Drawn in the editor" : (display.kind === "empty" ? "Tap Change to pick one" : ""));
  const on = slotRotationOn(slotNum);
  const previewHtml = display.staged || !(state.slots[slotNum] && state.slots[slotNum].hasPng)
    ? '<canvas id="slotPreviewCanvas' + slotNum + '" width="' + R.CANVAS_WIDTH + '" height="' + R.CANVAS_HEIGHT + '"></canvas>'
    : '<img id="slotPreviewImg' + slotNum + '" src="' + state.slots[slotNum].pngUrl + '" alt="">';
  const unsavedBadge = display.staged ? '<span class="unsaved-badge">Not sent yet</span>' : "";

  let editActionHtml = "";
  if (display.kind === "registry" && display.id === "countdown") editActionHtml = '<button type="button" class="slot-action-btn filled" id="slotEditBtn' + slotNum + '">Edit date &amp; photo</button>';
  else if (display.kind === "registry" && display.id === "team") editActionHtml = '<button type="button" class="slot-action-btn filled" id="slotEditBtn' + slotNum + '">Team: ' + escapeHtmlLocal(display.meta.teamName || "change") + " ▾</button>";
  else if (display.kind === "custom") editActionHtml = '<a href="./draw.html?id=' + encodeURIComponent(deviceId) + "&screen=" + slotNum + '" class="slot-action-btn filled">Edit drawing</a>';

  return ''
    + '<div class="slot-card">'
    + '<div class="slot-card-top">'
    + '<span class="slot-num">' + slotNum + "</span>"
    + '<div class="slot-text"><div class="slot-title">' + escapeHtmlLocal(title) + unsavedBadge + '</div><div class="slot-desc">' + escapeHtmlLocal(desc) + "</div></div>"
    + '<label class="switch slot-toggle"><input type="checkbox" id="slotToggle' + slotNum + '"' + (on ? " checked" : "") + '><span class="switch-track"></span></label>'
    + "</div>"
    + '<div class="slot-preview">' + previewHtml + "</div>"
    + '<div class="slot-actions"><button type="button" class="slot-action-btn outline" id="slotSwapBtn' + slotNum + '">Change</button>' + editActionHtml + "</div>"
    + "</div>";
}

// Just updates local/pending state -- see onSaveChanges for where a
// toggle flip actually gets written.
function onSlotToggle(slotNum, checked) {
  state.stagedSettings[rotationField(slotNum)] = checked;
  const homeSaveBtn = document.getElementById("homeSaveBtn");
  const homeSaveNote = document.getElementById("homeSaveNote");
  if (homeSaveBtn) homeSaveBtn.disabled = !hasPendingChanges();
  if (homeSaveNote) homeSaveNote.textContent = hasPendingChanges() ? "You have changes not sent to your clock yet" : "✓ All set — on your clock within ~5 min";
}

async function onSaveChanges() {
  const homeSaveBtn = document.getElementById("homeSaveBtn");
  if (homeSaveBtn) { homeSaveBtn.disabled = true; homeSaveBtn.textContent = "Saving…"; }
  // Slots that fail to upload stay staged (so "Save changes" can be
  // retried for just those) instead of being silently dropped -- a
  // failure here used to only go to console.error, so the save looked
  // like it worked while the device quietly kept its old screen.
  const failedSlots = [];
  const failureDetails = [];
  const stillStaged = {};
  for (const key of Object.keys(state.stagedSlots)) {
    const slotNum = Number(key);
    const staged = state.stagedSlots[key];
    try { await finishPublish(slotNum, staged.full, staged.dynamicMeta, staged.base, staged.packSource); }
    catch (err) {
      console.error("Couldn't save slot " + slotNum + ":", err);
      failedSlots.push(slotNum);
      failureDetails.push("slot " + slotNum + ": " + ((err && err.message) || "unknown error"));
      stillStaged[slotNum] = staged;
    }
  }
  const settingsFields = Object.keys(state.stagedSettings);
  if (settingsFields.length) {
    let current = state.settings;
    for (const field of settingsFields) {
      try { current = await updateSettingsField(field, state.stagedSettings[field], current); }
      catch (err) { console.error("Couldn't save the rotation toggle for " + field + ":", err); }
    }
    state.settings = current;
  }
  logFunnelEvent("sent_to_clock", { via: "save_changes", slots: Object.keys(state.stagedSlots), failed: failedSlots });
  state.stagedSlots = stillStaged;
  state.stagedSettings = {};
  await markHasCustomScreen();
  for (let i = 0; i < 3; i++) state.slots[i + 1] = await loadSlotState(i + 1);
  setView("home");
  if (failedSlots.length) {
    const noteEl = document.getElementById("homeSaveNote");
    if (noteEl) {
      noteEl.textContent = "Couldn't save (" + failureDetails.join("; ") + ") -- try again.";
      noteEl.classList.add("error");
    }
  }
}

// Reconstructs a tideTimeline setup answer from a slot's saved dynamicMeta
// -- used by openSingleSlotEdit (re-entering the wizard) so it doesn't
// silently reset a previously-picked custom location back to the
// device's own.
function tideTimelineAnswerFromMeta(meta) {
  const isCustom = !!meta.customLocation;
  const hasLoc = isCustom && typeof meta.lat === "number" && meta.stationId;
  const loc = hasLoc ? { lat: meta.lat, lon: meta.lon, stationId: meta.stationId, name: meta.townName || "" } : null;
  return {
    useDeviceLocation: !isCustom,
    customLocation: loc,
    townPick: loc ? { name: loc.name, displayName: loc.name } : null,
    stations: loc ? [{ id: loc.stationId, name: loc.name || ("Station " + loc.stationId), lat: loc.lat, lon: loc.lon, distance: 0 }] : [],
    selectedStation: loc ? { id: loc.stationId, name: loc.name || ("Station " + loc.stationId), lat: loc.lat, lon: loc.lon, distance: 0 } : null
  };
}

function openSingleSlotEdit(slotNum, display) {
  if (display.kind !== "registry") return;
  state.setupSingleSlot = slotNum;
  state.setupQueue = [display.id];
  state.setupIndex = 0;
  state.setupAnswers = {};
  if (display.id === "countdown") {
    const fontOpt = fontOptionFor(display.meta.fontKey);
    const hadPhotoOrIcon = countdownHadPhotoOrIcon(display.meta);
    const answer = {
      presetKey: "other", label: display.meta.label || "", date: display.meta.targetDate || nextOccurrenceOf(6, 21),
      photoKind: null, photoCanvas: null, iconName: null, photoTransform: defaultPhotoTransform(),
      // The existing photo/icon isn't recoverable as an editable source
      // (never stored separately from the composited image) -- but its
      // already-composited pixels are fetched back in below and shown/
      // reused as-is unless they pick a new one, instead of silently
      // dropping it the moment they hit Send without touching the photo.
      hadPhotoOrIcon, existingBaseImage: null,
      // Restores the exact position/size/font they last picked (saved in
      // the slot's own dynamicMeta) -- re-entering this step shouldn't
      // reset a customization they already made.
      text: (typeof display.meta.x === "number" && typeof display.meta.y === "number" && typeof display.meta.size === "number")
        ? { x: display.meta.x, y: display.meta.y, size: display.meta.size, fontKey: fontOpt.key, font: fontOpt.font, outline: !!display.meta.outline, wrap: !!display.meta.wrap }
        : null,
      textHasPhotoAtCompute: hadPhotoOrIcon
    };
    state.setupAnswers.countdown = answer;
    if (hadPhotoOrIcon) {
      const staged = state.stagedSlots[slotNum];
      if (staged && staged.base) {
        // Re-editing a slot that's staged but not yet actually sent --
        // its photo/icon only exists in memory so far (nothing to fetch
        // from the server yet), reuse that same canvas directly.
        answer.existingBaseImage = staged.base;
      } else {
        fetchExistingBaseImage(slotNum).then((img) => {
          if (img && state.setupAnswers.countdown === answer && !answer.photoCanvas && !answer.iconName) {
            answer.existingBaseImage = img;
            if (state.view === "setup") renderSetup();
          }
        });
      }
    }
  } else if (display.id === "team") {
    state.setupAnswers.team = {
      league: display.meta.sport + "/" + display.meta.league, teamId: display.meta.teamId, teamName: display.meta.teamName,
      card: null, offSeasonCard: null, previewContent: null, loading: false
    };
  } else if (display.id === "tideTimeline") {
    state.setupAnswers.tideTimeline = tideTimelineAnswerFromMeta(display.meta);
  }
  setView("setup");
}

// ================= Swap gallery =================
function openGallery(slotNum, filter) {
  state.gallerySlot = slotNum;
  state.galleryFilter = filter || "all";
  setView("gallery");
}

const GALLERY_FILTERS = [
  { key: "all", label: "All" },
  { key: "photos", label: "Photos" },
  { key: "sky", label: "Sky & Tides" },
  { key: "sports", label: "Sports" },
  { key: "local", label: "Local" }
];


function renderGallery() {
  const device = deviceCtx();
  const slotNum = state.gallerySlot;
  // "Other screen options" (browseMore) only exists to hand off to THIS
  // gallery from the Pick view's own grid -- showing it again once
  // you're already here would be a pointless recursive card.
  const pickable = REGISTRY.filter((r) => r.availableIf(device) && r.id !== "browseMore")
    .filter((r) => state.galleryFilter === "all" || r.category === state.galleryFilter);

  const chipsHtml = GALLERY_FILTERS.map((f) =>
    '<button type="button" class="chip' + (state.galleryFilter === f.key ? " active" : "") + '" data-filter="' + f.key + '" style="cursor:pointer;flex-shrink:0;">' + f.label + "</button>"
  ).join("");

  const cardsHtml = pickable.map((entry) => {
    const badgeHtml = entry.badgeExtra ? '<span class="gallery-card-badge">' + entry.badgeExtra + "</span>" : "";
    return '<div class="gallery-card"><div class="gallery-card-preview"><canvas data-thumb="' + entry.id + '" width="300" height="103"></canvas></div>'
      + '<div class="gallery-card-row"><div class="gallery-card-text"><div class="gallery-card-title">' + entry.name + "</div>" + badgeHtml
      + '<div class="gallery-card-desc">' + entry.description + "</div></div>"
      + '<button type="button" class="gallery-use-btn" data-use="' + entry.id + '">Use this</button></div></div>';
  }).join("");

  // Local Info cards (Beach Flags, Live Music, Hurricane Tracker, Street
  // Water, Beach Day) used to live on a separate page
  // (local-info-gallery.html) reached only via a "More local screens"
  // bridge card -- they now show inline here, same card style as every
  // other option, so picking one is no slower than picking Beach Buddy.
  // That separate page still exists for draw.html's own "Browse Local
  // Info options" link; both pull their card list from the same shared
  // ./local-info-cards.js module.
  const showLocalCards = state.galleryFilter === "all" || state.galleryFilter === "local";
  const localCardsHtml = !showLocalCards ? "" : LOCAL_INFO_CARDS.map((card) => {
    const badgeHtml = card.badgeExtra ? '<span class="gallery-card-badge">' + card.badgeExtra + "</span>" : "";
    return '<div class="gallery-card"><div class="gallery-card-preview"><canvas id="localInfoThumb-' + card.subType + '" width="' + R.CANVAS_WIDTH + '" height="' + R.CANVAS_HEIGHT + '"></canvas></div>'
      + '<div class="gallery-card-row"><div class="gallery-card-text"><div class="gallery-card-title">' + card.title + "</div>" + badgeHtml
      + '<div class="gallery-card-desc">' + card.shortDescription + "</div></div>"
      + '<button type="button" class="gallery-use-btn" data-local-use="' + card.subType + '">Use this</button></div></div>';
  }).join("");

  const alreadyRows = [1, 2, 3].map((n) => {
    const d = resolveSlotDisplay(n);
    const label = d.kind === "registry" ? registryById(d.id).name : (d.kind === "custom" ? "Custom design" : (d.kind === "otherDynamic" ? d.type : "Not set up"));
    return '<div class="already-row"><span>' + escapeHtmlLocal(label) + '</span><span>Slot ' + n + (d.kind === "empty" ? "" : " ✓") + "</span></div>";
  }).join("");

  const titleHtml = slotNum
    ? "Pick a screen for slot " + '<span class="slot-number-badge small">' + slotNum + "</span>"
    : "Pick a screen";

  appEl.innerHTML = ''
    + '<div class="gallery-sticky-head">'
    + '<div class="gallery-sticky-top-row"><a href="#" class="back-link" id="galleryBackLink">← Back</a>'
    + '<h1 class="v2-title gallery-slot-title">' + titleHtml + '</h1></div>'
    + '<div class="gallery-chip-row">' + chipsHtml + "</div>"
    + '</div>'
    + cardsHtml + localCardsHtml
    + '<div class="already-on-label">Already on your clock</div>' + alreadyRows;

  paintAllThumbs(appEl);
  if (showLocalCards) {
    LOCAL_INFO_CARDS.forEach((card) => {
      const canvas = document.getElementById("localInfoThumb-" + card.subType);
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      drawLocalInfoLoadingCard(ctx, "Loading a live preview…");
      // state.location is already resolved once at boot() -- no need for
      // each card to resolve it again itself.
      Promise.resolve(card.load(state.location)).then((data) => {
        card.draw(ctx, data);
      }).catch((err) => {
        console.error("Couldn't load preview for " + card.subType + ":", err);
        drawLocalInfoLoadingCard(ctx, "Couldn't load a live preview right now");
      });
    });
  }

  document.getElementById("galleryBackLink").addEventListener("click", (evt) => {
    evt.preventDefault();
    setView(state.gallerySlot ? "home" : "pick");
  });
  appEl.querySelectorAll("[data-filter]").forEach((btn) => btn.addEventListener("click", () => {
    state.galleryFilter = btn.dataset.filter;
    renderGallery();
  }));
  appEl.querySelectorAll("[data-use]").forEach((btn) => btn.addEventListener("click", () => onGalleryUse(btn.dataset.use)));
  appEl.querySelectorAll("[data-local-use]").forEach((btn) => btn.addEventListener("click", () => onLocalInfoCardUse(btn.dataset.localUse)));
}

async function onGalleryUse(id) {
  const entry = registryById(id);
  if (!entry) return;
  if (!state.gallerySlot) {
    // Opened from the Pick view's "See all screens" link -- behaves like
    // tapping a card there, not an immediate publish.
    togglePick(id);
    setView("pick");
    return;
  }
  const slotNum = state.gallerySlot;
  if (entry.needsSetup) {
    state.setupSingleSlot = slotNum;
    state.setupQueue = [id];
    state.setupIndex = 0;
    state.setupAnswers = {};
    setView("setup");
    return;
  }
  appEl.innerHTML = '<p class="status-msg">Preparing your screen…</p>';
  state.stagingMode = true;
  state.stagingEntryId = id;
  try {
    await publishRegistryChoice(entry, slotNum, null);
    logFunnelEvent("setup_completed", { types: [id] });
  } catch (err) {
    console.error("Couldn't prepare slot " + slotNum + ":", err);
  }
  state.stagingMode = false;
  state.stagingEntryId = null;
  setView("home");
}

async function onLocalInfoCardUse(subType) {
  const card = LOCAL_INFO_CARDS.find((c) => c.subType === subType);
  if (!card) return;
  // Reached from the Pick view's "See all screens" link defaults to slot
  // 1 -- local-info cards aren't REGISTRY entries, so there's no
  // "add to my 3 picks, set up later" step the way onGalleryUse has for
  // those; this mirrors how local-info-gallery.html's own "Use This"
  // already defaults to screen 1 with no slot in its URL.
  const slotNum = state.gallerySlot || 1;
  appEl.innerHTML = '<p class="status-msg">Preparing your screen…</p>';
  state.stagingMode = true;
  state.stagingEntryId = null; // not a REGISTRY id -- resolveSlotDisplay classifies staged entries by dynamicMeta.type instead
  try {
    const dynamicMeta = buildLocalInfoMeta(subType, state.location);
    const full = blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT);
    const ctx = full.getContext("2d");
    try {
      const data = await card.load(state.location);
      card.draw(ctx, data);
    } catch (err) {
      // The server's own next scheduled run redraws this for real --
      // same reasoning as Beach Buddy's own fetch-failure fallback.
      console.error("Couldn't load live data for " + subType + " (staging a placeholder; it'll catch up on its own schedule):", err);
      drawLocalInfoLoadingCard(ctx, "Couldn't load a live preview right now");
    }
    await finishPublish(slotNum, full, dynamicMeta, blankCanvas(R.CANVAS_WIDTH, R.CANVAS_HEIGHT));
    logFunnelEvent("setup_completed", { types: [subType] });
  } catch (err) {
    console.error("Couldn't prepare slot " + slotNum + ":", err);
  }
  state.stagingMode = false;
  setView("home");
}

boot();
