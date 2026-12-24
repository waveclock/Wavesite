// Image generation (via Firebase AI Logic / Vertex AI, now "Gemini
// Enterprise Agent Platform") for the "Beach Buddy" dynamic layer --
// kept in its own file, separate from dynamic.js's pure rendering/
// packing logic, the same way astro.js and teamsnap.js are their own
// modules: this is the one piece of the Beach Buddy feature that makes a
// real network call and needs real GCP credentials, so it needs to be
// easy to mock out in tests without pulling the SDK into every test
// file.
"use strict";

// Confirmed LIVE against a real deployed `imagenProxy` call (2026): the
// standalone Imagen model this originally called,
// "imagen-4.0-generate-001" via `ai.models.generateImages(...)`, 404'd
// with "Publisher model ... was not found or your project does not have
// access to it" -- Model Garden search for "Imagen 4" turned up no
// standalone Imagen card at all; image generation now lives on Gemini's
// own multimodal model instead, reached through the ordinary
// `generateContent` call every other Gemini request uses, not a
// separate Imagen-specific method. "gemini-2.5-flash-image" is Model
// Garden's current Google-recommended model for this
// (nicknamed "Nano Banana" there) -- if this ever 404s the same way,
// check Model Garden's own search for "image generation" again, since
// Google has already renamed/relocated this once.
const IMAGEN_MODEL = "gemini-2.5-flash-image";

// Requesting IMAGE (and only IMAGE) output -- see generateBeachBuddyArt,
// which reads the result back off GenerateContentResponse's own `.data`
// convenience getter (the concatenation of any inline-data parts in the
// first candidate), rather than the TEXT response the same model would
// give with a plain chat-style call.
const RESPONSE_MODALITIES = ["IMAGE"];

// This model supports a real fixed set of aspect ratios ("1:1", "2:3",
// "3:2", "3:4", "4:3", "9:16", "16:9", "21:9") via `imageConfig`, none
// exactly matching the art area's own 792x224 (~3.5:1) -- the card below
// the banner (see BANNER_HEIGHT in dynamic.js). "21:9" (~2.33:1) is the
// closest available and the widest one offered, so it's the pick: a
// wide scene needs the LEAST cropping from ditheredArtCoverCanvas's
// cover-fit (which crops whatever overflows, never stretches) to fill
// the full-bleed art panel edge to edge. A live test of the earlier
// "1:1" version, composed and placed as a small centered panel, came
// back reading as a stamp-sized afterthought, not a real screen -- see
// drawBeachBuddyArtCard's own comment for the layout half of that fix.
const IMAGE_ASPECT_RATIO = "21:9";

// One fixed style prefix, unchanged across every single call -- the ONE
// thing that keeps "Buddy" reading as the same recurring character day
// to day instead of a new random illustration each time (the model has
// no built-in "same character as yesterday" memory across separate
// requests). Flat 2-color linework (no gradients/shading, which a 1-bit
// luminance threshold would mangle into noise) mirrors the same
// reasoning the design tool's own dithered-logo handling already uses
// for photographic assets, just aimed upstream at the prompt instead of
// downstream at the pixels. Explicitly asks for NO text: no current
// image model can reliably render small precise lettering, so
// drawBeachBuddyArtCard draws the real, legible headline itself
// afterward, in code, on top -- see its own comment for why that split
// is load-bearing, not optional.
//
// Rewritten AGAIN after a live test came back correctly posed and flat
// (the shading/scale fix below worked) but still only a small figure
// adrift in a wide "21:9" frame with empty white space on both sides --
// the composition wording still described a square close-up portrait,
// not the wide scene this aspect ratio actually asks for. This version
// asks for a full horizontal SCENE (Buddy plus simple beach setting)
// that reaches BOTH edges of the wide frame, rather than one centered
// figure surrounded by white -- ditheredArtCoverCanvas (dynamic.js)
// crops a wide source to fill the full-bleed art panel edge to edge, so
// empty margin here becomes empty margin on the actual screen.
//
// (Earlier still: a first live test came back tiny and shaded/scribbly
// instead of big and flat -- without explicit composition/texture
// constraints, the model is free to draw a small figure with fine
// shading detail, which is exactly what dithers into speckled noise at
// this display's resolution. This version keeps repeating the texture
// ("no shading/cross-hatching/gradients") constraint in more than one
// way, since a single mention was evidently not load-bearing enough to
// survive generation.)
//
// Rewritten a third time against a real reference image the user liked
// (a surfing Buddy in a bucket hat and sunglasses, bold outline on the
// figure but fine detailed curved linework inside the wave itself) --
// the earlier "no cross-hatching/no fine sketchy texture" wording banned
// exactly that wave texture along with the shading it was actually meant
// to prevent. The distinction that matters isn't "simple lines only" --
// it's real black linework (any thickness) vs. GRAY (halftone dots,
// smudged gradients, actual shading trying to fake a gray value), since
// only the latter dithers into noise. This version explicitly invites
// fine contrasting linework for texture (waves, hair, fabric) while
// still banning gray/gradients/halftone. Also gives Buddy one fixed
// signature outfit (bucket hat + round sunglasses) so the character
// reads as recognizably the same Buddy across different scenes and
// poses, which the model has no other memory of between calls.
//
// Rewritten a fourth time after a live "lounging" render came back as a
// chubby rounded mascot/bear-shaped character, not a stick figure --
// "a friendly, rounded human figure" was exactly specific enough to
// steer the model there. This whole feature has been a STICK FIGURE
// from its very first reference image onward (thin single-line limbs
// and torso, a simple circle head) -- that's Buddy's actual identity,
// not an incidental style choice, so this spells it out explicitly and
// says directly what to avoid (a rounded/chubby mascot body).
//
// Rewritten a fifth time comparing two live renders side by side: a
// surfing scene the user liked (bold, mostly-flat linework, only the
// wave itself carrying fine texture) against a lounging scene they
// didn't (heavy cross-hatching all over the umbrella/sand/chair, and
// Buddy's own body reading with real thickness/shading again instead
// of a clean stick figure) -- the earlier "fine contrasting linework
// for waves, water, sand" invited exactly that over-application. This
// version confines dense fine linework to wave crests specifically
// (sparingly, a few curling lines, not a fully hatched surface) and
// tells the model everything else in the scene should be bold, mostly
// flat outlines -- plus a stronger, more literal restatement of
// Buddy's stick-figure body (uniform thin line weight, no shape or
// volume at all, like a quick hand-drawn doodle).
//
// Rewritten a sixth time: the surfing (standing) pose reliably comes
// back as a clean stick figure, but the lounging (seated/reclining)
// pose keeps coming back with a filled, shirt-like torso shape again --
// a real live comparison confirmed the standing pose works while the
// same prompt's seated pose doesn't, so the model reads "reclining in
// a chair" as needing a real body shape to sit in it, previous
// "no shape/volume/shading" wording notwithstanding. This version spells
// out the actual stick-figure GEOMETRY literally (torso = one line from
// neck to hips, each limb = one line from joint to joint, small dots
// for joints, no wider shape connecting them) and explicitly says this
// holds in EVERY pose, seated or reclining included, plus explicitly
// forbids drawing any clothing on the body itself (shirt, vest, or
// otherwise) beyond the hat and sunglasses already on his head.
//
// Renamed from "Buddy" to "Jake" at the user's request (Jake being a
// stick figure is still the load-bearing part -- see the STICK FIGURE
// wording above -- "Jake" is just his name now, same as "Buddy" was).
// This only renames the CHARACTER as it's sent to Gemini in the prompt
// text below -- the feature/product name "Beach Buddy" (the toolbar
// button, panel, layer kind "beachBuddy", function names throughout
// dynamic.js/index.html/design/index.html) is intentionally left alone,
// since renaming those would touch persisted dynamic.json data on real
// devices for no benefit; "Beach Buddy" is the tool's name, not the
// character's.
//
// Rewritten a seventh time at the user's request: the character kept
// coming back with no shorts (the earlier "no clothing at all on the
// body itself" rule was blanket-banning them right along with the
// shirt/vest/filled-torso look it was actually meant to prevent), and
// separately, real renders kept adding palm trees to the background
// unprompted. This version carves out a specific exception for simple
// swim/board shorts -- still just a thin-line outline around the hips/
// upper legs, not a filled shape, so it doesn't reopen the "filled
// torso" problem the clothing ban was originally added to fix -- and
// adds an explicit "no palm trees" to the STRICT rules.
//
// Renamed back from "Jake" to "Buddy" at the user's request, now that
// this feature has a real customer-facing page (beach-buddy.html)
// naming the character -- keeping the internal prompt name in sync
// with the public one avoids the two ever quietly drifting apart. Same
// scope as the original rename: only the CHARACTER's name in the
// prompt text below, not the feature/product name "Beach Buddy"
// (already unchanged throughout).
const STYLE_PREFIX =
  "A wide horizontal beach-scene illustration starring a single recurring stick-figure cartoon character named Buddy, drawn large enough that the scene reaches both the left and right edges of the frame -- NOT a small centered figure floating in empty white space. Buddy is a classic minimalist STICK FIGURE, drawn exactly like a quick hand-drawn doodle, in EVERY pose including seated or reclining ones: a simple circle for a head, one single thin line from the neck straight down to the hips for the torso, and each arm and leg is its own single thin line from one joint to the next (small dots at the joints/hands/feet are fine) -- there is no wider shape connecting these lines, no filled torso, no shirt, no vest. Buddy DOES wear a simple pair of swim/board shorts -- just a thin-line outline around the hips and upper legs, still not a filled shape, the same thin-line treatment as the rest of his body -- but no other clothing beyond that and the hat/sunglasses on his head. NOT a rounded, chubby, or bear-like mascot body, NOT a filled-in human silhouette, NOT a body shape sitting in a chair -- even when reclining, Buddy is still just thin stick-figure lines bent at the joints. Buddy wears a floppy bucket hat and round sunglasses on that circle head -- this exact outfit every time, it's what makes Buddy recognizable as the same character scene to scene. Style: bold black ink line art, like a woodblock print or comic-strip panel, with thick, confident outlines throughout the whole scene -- clean and bold, not busy or fine. Cross-hatching and fine detail linework are used SPARINGLY and ONLY inside a wave's crest, as a handful of curling lines suggesting motion -- never densely covering an entire surface, and never on the sand, umbrella, chair, or any other prop, which stay simple bold outlines with flat solid black fills. STRICT rules, no exceptions: every mark is a real solid black line or solid black fill on a plain solid white background -- NO gray, NO gradients, and NO halftone dot/stipple shading used to fake a gray value. No color. No photographic detail. No palm trees. No text, no lettering, no words or numbers anywhere in the image. ";

// Short present-tense action fragments describing what Buddy is doing,
// keyed by the same pose names STICK_POSES uses for the procedural
// fallback (see moodForBeachData in dynamic.js) -- so a mood picked by
// real weather/tide data drives the SAME scene idea whichever renderer
// ends up drawing it.
const IMAGEN_SCENE_HINTS = {
  umbrella: "Buddy is holding a big beach umbrella overhead for shelter, smiling contentedly in the rain",
  // Rewritten at the user's request -- "leaning into the wind, bracing"
  // read as more of a grimace than a fun windy-day activity. Flying a
  // kite is the more iconic, appealing windy-beach-day scene, and it's
  // still obviously windy (a taut string, a kite tilted against the
  // gusts) without needing Buddy to look like he's struggling.
  windy: "Buddy is flying a kite on a breezy day, looking up at it with delight, the kite's string taut and the kite tilted against the wind",
  // Rewritten against the reference image (see STYLE_PREFIX's comment):
  // explicitly calls out the cresting wave's own fine curved texture
  // lines, since that's the detail the earlier wording accidentally
  // banned.
  surfing: "Buddy is crouched on a surfboard riding a cresting wave, the wave rendered with fine curved texture lines for motion and detail, arms out for balance, thrilled",
  // Rewritten again after a live call for this exact pose came back
  // safety-filtered (finishReason: IMAGE_SAFETY) -- the earlier wording
  // asked for "a small child... playing" in the same scene as Buddy,
  // which directly conflicts with defaultGenerateImpl's own
  // `personGeneration: "ALLOW_ADULT"` (deliberately excludes minors);
  // asking for a child while telling the model not to generate one is
  // exactly the kind of prompt that gets blocked outright rather than
  // silently ignored. This version keeps the same "someone's been
  // playing here" feeling (from a second reference scene the user
  // liked: beach chair, umbrella, a kid in the sand) without depicting
  // a person to do it -- a built sandcastle with a toy pail and shovel
  // reads as evidence of play on its own. This pose covers low tide AND
  // is one of a rotating set of calm-default-day variants (see
  // moodForBeachData's CALM_DAY_VARIANTS) -- nighttime gets its own
  // "stargazing" pose below, not this one.
  lounging: "Buddy is relaxing in a low beach lounge chair, shaded by a large beach umbrella, completely at ease, with a freshly-built sandcastle and a toy pail and shovel sitting in the sand nearby",
  pointing: "Buddy is standing at the shoreline pointing excitedly out at the ocean",
  standing: "Buddy is standing happily on the beach, waving",
  // Calm-water conditions (small waves, light wind -- see
  // moodForBeachData), standing upright rather than crouched like
  // surfing.
  paddleboard: "Buddy is standing upright on a long paddleboard on calm water, one arm reaching down with a paddle, gliding along peacefully",
  // Its own distinct nighttime scene -- previously nighttime shared the
  // "lounging" pose (and so its daytime beach-chair-under-an-umbrella
  // illustration) with low tide and a calm day, which read as wrong at
  // night once the cached art was reused for all three. STYLE_PREFIX's
  // own strict rules still apply here (solid black lines/fills on a
  // plain WHITE background, no gray) -- "night" is conveyed the same
  // way the procedural fallback conveys it, through the moon and stars
  // themselves, not a black sky.
  stargazing: "Buddy is lying back in a low beach lounge chair, hands behind his head, gazing up at a big bright moon and a sky full of stars, peaceful and content",
  // Added at the user's request, alongside biking/fishing/coffee below
  // and the windy-pose kite rewrite above.
  sunrise: "Buddy is sitting on the beach watching the sunrise over the ocean, peaceful and reflective, the sun just rising above the horizon",
  sunset: "Buddy is standing at the end of a bayside dock watching the sunset over the water, peaceful and content, the sun low near the horizon",
  fishing: "Buddy is fishing from the end of a wooden jetty, casting a line out into the water below, relaxed and focused",
  // The procedural fallback's own rig can't draw an actual bicycle
  // frame under Buddy (see the "biking" comment in STICK_POSES,
  // dynamic.js) -- Imagen has no such limit, so this can ask for the
  // real thing directly.
  biking: "Buddy is riding a beach cruiser bicycle along the boardwalk, one hand up waving, having a great time",
  coffee: "Buddy is sitting at a small beachside cafe table, sipping a cup of coffee and eating a donut, completely content",
  // Thanksgiving-only pose (see isThanksgiving/moodForBeachData in
  // dynamic.js) -- a beach-themed take on the holiday, not an indoor
  // dining room, to stay consistent with every other scene. Rewritten
  // at the user's request: rain falling right on top of him while he
  // eats, undeterred, rather than a clear/sunny table -- no umbrella
  // or shelter of any kind, that's the joke.
  turkey: "Buddy is sitting at a small beachside picnic table, happily eating a turkey drumstick even though it's pouring rain down right on top of him -- rain streaks visibly falling around his head and shoulders -- completely unbothered and content, with no umbrella or shelter of any kind",
  // Only fires on a genuine December rain forecast now (see
  // moodForBeachData's businessRain/isDecember branch in dynamic.js) --
  // rain streaks and a crashing wave in the background so the scene
  // actually matches "it's raining," same reasoning turkey's own comment
  // gives for Thanksgiving's rain. In practice this pose is served by a
  // hand-supplied image (functions/beachBuddyArt/christmasTree.png, see
  // getOrGenerateBeachBuddyArt in index.js) rather than this prompt --
  // this text is only the fallback if that file is ever removed, so it's
  // kept describing the same rainy scene that file shows.
  christmasTree: "Buddy is standing on a rainy beach in a bucket hat and sunglasses, pointing at a decorated Christmas tree planted in the sand beside him, a star on top and ornaments hanging from its branches, rain streaks falling around him and a big wave cresting in the background",
  // Added alongside sandcastle/beachcombing/dogwalk/bonfire below, more
  // calm-day variety for CALM_DAY_VARIANTS (same reasoning biking's own
  // comment gives for widening this rotation).
  reading: "Buddy is sitting on the beach reading an open book, completely absorbed and relaxed",
  // Distinct from "lounging"'s own sandcastle (already built, sitting
  // nearby while Buddy relaxes in a chair) -- this one is Buddy himself
  // actively building it, crouched over and patting the sand into
  // shape, a toy pail and shovel beside him.
  sandcastle: "Buddy is crouched in the sand actively building a sandcastle, patting the walls into shape, a toy pail and shovel beside him, focused and happy",
  beachcombing: "Buddy is walking along the shoreline looking down, bending to pick up a seashell, a small bag of shells in his other hand",
  dogwalk: "Buddy is walking along the beach with a small dog on a leash, both of them happy, the dog trotting along beside him",
  bonfire: "Buddy is sitting beside a small beach bonfire at dusk, warming his hands, relaxed and content, the fire's flames rendered with fine curved texture lines for motion and detail",
  // Real-forecast cold condition (see businessHoursAirTempF/the "CHILLY"
  // branch in moodForBeachData, dynamic.js) -- Buddy still has no
  // clothing beyond his signature hat/sunglasses/shorts (see
  // STYLE_PREFIX's own fixed-outfit rule above), so "bundled up" is
  // conveyed through POSTURE alone, arms wrapped around himself, not an
  // added hoodie or jacket.
  bundledUp: "Buddy is standing with his arms wrapped tightly around himself, shivering a little but smiling, clearly cold but still happy to be at the beach",
  // New Year's/July 4th fixed-date holidays (see isFixedHoliday in
  // dynamic.js) -- fireworks over the ocean, not over a city skyline, to
  // stay a beach scene like every other pose here.
  newyear: "Buddy is standing on the beach at night looking up with delight at a big firework bursting over the ocean, one arm raised, arms covered in nothing but his usual shorts -- it's a warm night",
  july4th: "Buddy is standing on the beach looking up with delight at a big firework bursting over the ocean in the evening sky, one arm raised",
  // Valentine's Day/Halloween fixed-date holidays -- same "pointing at
  // an object beside him" idea christmasTree already uses.
  valentines: "Buddy is standing on the beach pointing proudly at a big heart he's drawn in the sand beside him",
  halloween: "Buddy is standing on the beach pointing proudly at a carved jack-o-lantern sitting in the sand beside him, glowing face visible",
  // Winter (Dec/Jan/Feb) calm-day variant, alongside christmasTree above
  // -- a mug of hot cocoa, same gesture coffee/turkey already use.
  cocoa: "Buddy is sitting on the beach sipping a mug of hot cocoa with marshmallows floating on top, cozy and content"
};

// `mood.props` including "sun" (see moodForBeachData's businessHoursCloudCoverPct
// check) means the day's forecast is genuinely mostly clear -- appended
// as its own sentence, after the scene hint, so it layers onto any pose
// rather than needing its own copy of every scene's wording. Still flat
// black-and-white line art (see STYLE_PREFIX's own strict color/shading
// rules) -- "a clear blue sky" would ask for color this whole prompt
// otherwise strictly forbids, so this asks for a big bold sun drawn in
// line art instead, the same "sun" icon idea the procedural fallback
// (drawProp in dynamic.js) already draws bigger on a sunny mood.
function buildPrompt(mood) {
  const hint = IMAGEN_SCENE_HINTS[mood && mood.pose] || IMAGEN_SCENE_HINTS.standing;
  const sunny = !!(mood && mood.props && mood.props.includes("sun"));
  const sunnyClause = sunny ? " The sky is clear with no clouds at all, and a big, bold sun is drawn large in the sky." : "";
  return STYLE_PREFIX + hint + "." + sunnyClause;
}

// Bumped whenever STYLE_PREFIX/IMAGEN_SCENE_HINTS change materially
// enough that a cached image (see getOrGenerateBeachBuddyArt in
// index.js) no longer matches what this prompt would actually
// generate today -- folded into the cache's Storage path so a version
// bump naturally starts generating fresh images under a new path,
// rather than needing to hunt down and delete stale cached files by
// hand. NOT bumped for a typo fix or comment-only change -- only for a
// wording change that would visibly change the art.
//
// Bumped to 2: STYLE_PREFIX now adds shorts and forbids palm trees --
// a visible change shared across every pose, so every cache entry
// under v1 is stale relative to what this prompt generates now.
//
// Bumped to 3: the "windy" hint was rewritten from Jake leaning into
// the wind to Jake flying a kite -- an EXISTING cache key whose
// meaning visibly changed. The new sunrise/sunset/fishing/biking/
// coffee hints don't need a bump on their own (brand new keys, nothing
// cached under them yet), but shipping them in the same change as the
// windy rewrite means the version bump has to happen anyway.
//
// Bumped to 4: the character's name in the prompt reverted from "Jake"
// back to "Buddy" (see STYLE_PREFIX's own comment) -- a change to
// EVERY pose's prompt text at once, same as the v1->v2 shorts/palm-
// trees bump.
const PROMPT_VERSION = 4;

// The cache key identifying which of a small, fixed set of shared
// illustrations (see getOrGenerateBeachBuddyArt in index.js) a given
// mood maps to -- deliberately just (pose, sunny), NOT anything
// device/town-specific like lat/lon or the headline text itself, since
// the whole point of caching is that every device/town/day landing on
// the same pose+sunny combination reuses the exact same illustration,
// with only the headline drawn fresh on top. Normalizes an
// unrecognized pose to "standing" the same way buildPrompt's own hint
// lookup does, so the cache key always matches whichever hint text
// actually gets sent for a given mood -- never a mismatched pose name.
function cacheKeyForMood(mood) {
  const pose = mood && mood.pose && Object.prototype.hasOwnProperty.call(IMAGEN_SCENE_HINTS, mood.pose) ? mood.pose : "standing";
  const sunny = !!(mood && mood.props && mood.props.includes("sun"));
  return pose + (sunny ? "-sunny" : "");
}

// `generateImpl`, when given, replaces the real Vertex AI call --
// injected by tests so they never need real GCP credentials, same
// convention as `fetchImpl` throughout dynamic.js/astro.js. Takes
// `contents` (either a plain prompt string, for text-to-image, or an
// array of parts -- text plus an inlineData image, for image editing --
// both are valid shapes for @google/genai's own `contents` field) and
// returns whatever shape the real SDK call returns (a
// GenerateContentResponse-like object), so a test double can be a plain
// object literal instead of a mocked class.
//
// `imageConfig`, when given, is passed straight through as the call's
// own imageConfig (e.g. Beach Buddy's fixed aspectRatio, to always fill
// its wide banner). Omitted entirely for image-editing calls (see
// generateInkBlotArt) -- constraining the OUTPUT aspect ratio away from
// the INPUT photo's own shape would crop or letterbox someone's actual
// photo, which a generated-from-nothing illustration never has to
// worry about.
function defaultGenerateImpl(project, location, imageConfig) {
  const { GoogleGenAI } = require("@google/genai");
  // `enterprise: true`, not the older `vertexai: true` -- same
  // underlying REST API (Google renamed "Vertex AI" to "Gemini
  // Enterprise Agent Platform" partway through this SDK's life; both
  // flags route to the exact same endpoint and accept the same
  // project/location, but @google/genai's own type defs now say
  // `enterprise` is "recommended instead"). No apiKey: in this mode on a
  // Node runtime, the SDK uses Application Default Credentials -- the
  // Cloud Function's own service account, already used for everything
  // else here (Storage, Firestore-free as this project is). That service
  // account needs the IAM role granting `aiplatform.user` -- shown in
  // the Console as "Agent Platform User" (confirmed live, 2026; used to
  // be "Vertex AI User") -- and the API enabled on this project for
  // this to work -- see functions/README.md's "Beach Buddy" setup
  // section; neither of those can be done from code.
  const ai = new GoogleGenAI({ enterprise: true, project, location });
  return (contents) => ai.models.generateContent({
    model: IMAGEN_MODEL,
    contents,
    config: Object.assign(
      { responseModalities: RESPONSE_MODALITIES },
      imageConfig ? {
        imageConfig
        // personGeneration: "ALLOW_ADULT" was here (explicitly allowing
        // generation of adult-looking people, since Buddy is a
        // human-like figure) -- removed at the user's request. If
        // real calls start coming back safety-filtered again with no
        // obvious prompt-content cause (see the `lounging`/IMAGE_SAFETY
        // incident this was originally added to guard against, and to
        // fix), that field defaulting to something stricter than this
        // feature needs is the first thing to check.
      } : {}
    )
  });
}

// Generates one Buddy illustration for `mood` and returns its raw image
// bytes (PNG). Throws on ANY failure -- no image, a safety-filtered
// result, a network/auth error -- callers (renderDynamicDesign in
// dynamic.js) are expected to catch this and fall back to the
// procedural stick-figure card rather than fail the whole render, since
// unlike a genuine tide-data failure, a bad art generation is exactly
// the kind of thing that should degrade gracefully, not take the board
// down for the day.
async function generateBeachBuddyArt(mood, { project, location, generateImpl } = {}) {
  const prompt = buildPrompt(mood);
  const generate = generateImpl || defaultGenerateImpl(project, location, { aspectRatio: IMAGE_ASPECT_RATIO });
  const response = await generate(prompt);
  // `.data` is GenerateContentResponse's own convenience getter: the
  // concatenation of any inline-data parts in the response's first
  // candidate (a plain string property on the test doubles used here,
  // a real getter on the SDK's own class -- property access reads the
  // same either way).
  const base64 = response && response.data;
  if (!base64) {
    const candidate = response && response.candidates && response.candidates[0];
    const reason = candidate && candidate.finishReason;
    throw new Error("Gemini returned no image" + (reason ? " (finishReason: " + reason + ")" : ""));
  }
  return Buffer.from(base64, "base64");
}

// ================= Photo tool's "AI Ink Blot" style =================
// A single fixed prompt (never user-supplied text, only a user-supplied
// PHOTO) applied via Gemini's image-EDITING path -- the same
// generateContent call as generateBeachBuddyArt above, but `contents`
// carries an inlineData image part alongside the text part instead of
// text alone, which is what turns this into "edit this picture" rather
// than "draw something new." The design tool then runs the result
// through the exact same Atkinson dithering every other photo style
// already uses (see design/index.html's stageDither) -- this function's
// only job is the AI step, not the 1-bit-display processing after it.
const INKBLOT_PROMPT =
  "Turn this photo into a black and white ink blot illustration -- bold, expressive black ink shapes and brushstrokes on a plain white background, in the style of a Rorschach inkblot test card or a hand-painted ink wash portrait. Keep the subject and composition recognizable from the original photo, but render it entirely in solid black ink, with no color, no gray, no gradients or soft shading, and no text or lettering anywhere in the image.";

// Generates the ink-blot version of `imageBuffer` (raw bytes of a
// user-uploaded photo, any common image format) and returns the result's
// raw image bytes (PNG). Throws on ANY failure -- no image, a
// safety-filtered result, a network/auth error -- same contract as
// generateBeachBuddyArt, so callers handle both failure classes the same
// way.
async function generateInkBlotArt(imageBuffer, mimeType, { project, location, generateImpl } = {}) {
  const generate = generateImpl || defaultGenerateImpl(project, location);
  const contents = [
    { text: INKBLOT_PROMPT },
    { inlineData: { mimeType, data: imageBuffer.toString("base64") } }
  ];
  const response = await generate(contents);
  const base64 = response && response.data;
  if (!base64) {
    const candidate = response && response.candidates && response.candidates[0];
    const reason = candidate && candidate.finishReason;
    throw new Error("Gemini returned no image" + (reason ? " (finishReason: " + reason + ")" : ""));
  }
  return Buffer.from(base64, "base64");
}

module.exports = {
  IMAGEN_MODEL,
  IMAGE_ASPECT_RATIO,
  RESPONSE_MODALITIES,
  STYLE_PREFIX,
  IMAGEN_SCENE_HINTS,
  PROMPT_VERSION,
  buildPrompt,
  cacheKeyForMood,
  generateBeachBuddyArt,
  INKBLOT_PROMPT,
  generateInkBlotArt
};
