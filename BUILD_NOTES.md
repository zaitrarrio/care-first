# Build notes — CareFirst provider directory clone

## 2026-12-04 — initial build
- Scaffolded Vite 8 + React 19 + TypeScript manually (create-vite refused a
  non-empty dir); plain CSS, no Tailwind; Leaflet 1.9 + react-leaflet 5 for map view.
- Data: `scripts/build-data.mjs` groups the 7,298 flat QHP rows by NPI →
  5,641 providers, 7,298 locations; `public/providers.json` = 2,832,830 bytes
  (2.7 MB, under the 6 MB target). Languages cleaned (dedupe case-insensitively);
  plan_ids dropped to planCount + planYears.
- ZIP centroids: `scripts/fetch-zip-centroids.mjs` fetched all 18 ZIPs from
  zippopotam.us successfully (no fallback needed). Note: zippopotam's 21044
  centroid (39.2141, -76.8788) differs slightly from the live-capture geo
  (39.214717, -76.855986); the app defaults to the live-capture geo for the
  search origin and uses zippopotam centroids for distance math.
- Enrichments: `src/data/enrichments.json` holds only the two captured profiles
  (Tin M Oo 1184612889, Dushyant Viswanathan 1285897421), each with
  `"source": "live capture 2026-12-04"`. Tin M Oo's dataset rows (2 Allcare
  locations) differ in phone from the capture for Fulton (240-580-2650 in QHP
  vs 301-800-7000 captured) — both are shown as-is; the enrichment adds the
  CloseKnit Columbia location and notes the live directory listed 6 locations
  total, 3 shown.
- Deviations / deliberate omissions:
  - No react-router: state + query-string routing (simpler for static hosting).
  - No separate "Log In" flow: login buttons show an honest notice that sign-in
    is not part of this clone.
  - Helpful Links are displayed but do not navigate (destinations are outside
    the clone's scope); a note says so.
  - Filters with no underlying data (Telehealth, Office Hours, Board
    Certification, Disability Access) exist in the UI and, when applied, show a
    data notice instead of silently filtering or inventing values.
  - Map pins are placed at provider ZIP centroids, not exact addresses (the
    dataset has no lat/lng per address); the map says so.
  - Dental categories have no matching rows in this dataset (no dental
    specialties in the QHP file) except Oral Surgeon (2 rows, "ORAL SURGERY
    (DENTISTS ONLY)"); they correctly render the "0 providers found" state.
  - "Adolescent Medicine" likewise has no rows in the dataset.
  - Ratings: every card shows "Be the First to Review" except Viswanathan,
    whose 5.0 / 1 rating comes from the live capture with provenance shown.
  - Plans Accepted lists generic "CareFirst QHP plan (HIOS plan N of M)" rows
    because the source only carries raw HIOS IDs; showing the IDs verbatim
    would be noise, and inventing plan names would be fabrication.

## Verification (2026-12-04, run against the real app code)
- `npm run build` passes clean (tsc + Vite 8). Output: dist/index.html,
  dist/assets/index-*.css (30 kB), dist/assets/index-*.js (433 kB).
- `npm run preview` serves: home `?view=home` → 200, results URL → 200,
  profile URL → 200, `/providers.json` → 200 (2,832,058 B).
- Smoke test executed the app's real `applyFilters` (transpiled via tsc):
  - Primary Care within 10 mi of 21044: **851 providers** (real site showed
    1,566 — the difference is honest: QHP individual-market data only).
    Page 1 (best match = distance): Aasma M Sheikh, Abul Foyez Arifuddowla,
    Adam Lindsay Hartman, … all 1.2 mi (same ZIP centroid).
  - PC within 5 mi: 720; within 25 mi: 991 (= all PC providers in dataset).
  - CloseKnit query: 1 provider (Tin M Oo, NPI 1184612889, via enrichment).
  - All Dental: 2; Vision: 152; Urgent/Convenience Care: 8; Pharmacy: 3.
  - PC + telehealth checked: still 851, with 1 data notice (no silent filter).
  - PC + accepting + female, 10 mi: 570 (filters narrow correctly).
  - Both enriched NPIs resolve; Tin M Oo is PCP; enrichments loaded for both.
- Bundle contains "Be the First to Review" and "Unofficial clone" strings.

## 2026-12-04 — live verification + cosmetic fix
- Live browser click-through on care-first.pages.dev: landing, guest entry,
  Primary Care 21044 = 851 providers / 86 pages, profile for M Sheikh Aasma
  (NPI 1952417677) all sections rendering — no errors.
- One cosmetic note from the check: profile location line read "Columbia,MD21044"
  (likely JSX text-node spacing in the browser's text view). Hardened by rendering
  the location as a single template string in Profile.tsx; rebuilt + redeployed
  (deployment 9ebb9417), prod home re-verified 200.

## 2026-12-04 — Voice-first redesign (`voice-first` branch)

What changed:
- Default landing is now the voice-first **Care Guide** (`src/components/VoiceGuide.tsx`,
  view `voice`), in light shades of blue only (soft sky backgrounds, white cards,
  deep soft-navy text, one gentle blue accent). The classic directory is kept
  intact and reachable via "Browse the full directory" (`?view=home`) and a
  "Back to Care Guide" bar above classic views. The classic landing is still
  available at `?view=landing`.
- New pure logic: `src/lib/voice.ts` — intent parser (categories, specialist
  names, provider names, ZIPs, commands, refinements) + guided flow state machine
  (greeting -> ask care -> confirm location -> results -> follow-up) + spoken
  reply/result text in English and Spanish. No DOM/browser imports, so it is
  smoke-tested in Node: `scripts/smoke-voice.mjs` (`npm run test:voice`),
  32/32 assertions passing (intents, ES inputs, nearer -> radius 5, farther ->
  radius 25, start over, unknown input -> gentle clarification).
- New `src/lib/speech.ts` — SpeechRecognition (webkit fallback) + speechSynthesis
  wrappers with feature detection. New `src/lib/i18n.ts` — guide UI strings
  EN/ES (provider data is never translated).
- The guide MUST speak every reply out loud (the Nov 2025 prototype lesson:
  transcription-only is not conversational). Replies are queued and read one at
  a time with the matching result card highlighted; tapping the mic while it
  speaks stops it. Speaker on/off toggle in the guide header.
- One large round mic button, fixed front and centre, with idle / listening
  (pulsing ring + live interim transcript) / thinking / speaking states.
  If the browser has no SpeechRecognition, the UI says so kindly and the whole
  conversation works by typing/tapping (chips, text input, large cards).
- Voice commands supported: next/more, call, directions, nearer, farther,
  start over, help, repeat that, plus refinements (female/male provider,
  accepting new patients, speaks a language) and ZIP codes. Results are shown
  3 at a time as large friendly cards with Call / Directions / View profile.
- Restyled `src/index.css` to the light-blue theme across the whole app
  (classic Home/Results/Profile included): 18px+ type, 20-24px radii, soft
  shadows, focus-visible states, reduced-motion support. Header language menu
  now actually switches the guide language (App-level state).
- `src/App.tsx`: `voice` added to views and made the default; `index.html`
  title updated to "Care Guide — …".

Verification (2026-12-04):
- `npm run build` passes clean (tsc + Vite 8); dist JS 468.65 kB.
- `npm run preview` serves: home `?view=voice` -> 200, `/providers.json` ->
  200 (2,832,058 B). Bundle string checks all present: "Tap to talk",
  "Care Guide", "Primary care", "speechSynthesis", "webkitSpeechRecognition",
  "Be the First to Review", "Browse the full directory", "Good morning",
  "Toca para hablar"; CSS contains mic-pulse, voice-card, bubble-guide.
- Two verification gotchas worth remembering: (1) a stale preview server from
  the main clone was still holding port 4173, so the first checks hit the OLD
  bundle — always confirm the served JS hash matches the fresh dist build;
  (2) `pkill -f` with a pattern matching your own shell command kills your own
  shell — kill preview servers by PID, never by pattern.

Intentionally not voice-controlled:
- The full All Filters panel, sort/distance controls, and map view live only in
  the classic directory. The guide covers the common path (find, hear, call /
  directions, refine, start over) and links out to the full directory.
- No sign-in flow (same as main): login buttons show the honest notice.
- Helpful Links do not navigate (same as main).
- Ratings/credentials are still never invented: every card shows "Be the First
  to Review" except Dushyant Viswanathan (5.0 / 1 rating, live capture Dec 4,
  2026, provenance shown).

## Voice-flow fixes (2026-12-04)
Found by a live browser check on cared-for.pages.dev: the guide's
conversation worked but NEVER showed provider results, plus smaller bugs.
The classic directory was unaffected (851 Primary Care in 21044).

- BUG 1 (critical) — a bare "yes" at confirmLocation never ran the search.
  Cause: guideReply's "yes" turn has no search of its own, and
  VoiceGuide only called presentResults() when `turn.search` was truthy,
  so the step became 'results' with results still null and no cards ever
  rendered. Fix: `VoiceGuide.tsx` handleUserText now runs presentResults
  whenever `turn.step === 'results'`, merging
  `resolveResultsSearch(pendingRef, activeRef, turn.search)` (new pure
  helper in `voice.ts`) — a turn with no search still yields the pending
  search. The 'next' path got the same treatment: with no results on
  screen but a pending/active search, `resolveNextSearch()` returns it and
  the UI runs it instead of announcing results that don't exist.
- BUG 2 — "I need a primary care doctor in 21044" lost the care type.
  Cause: parseInput returned early on the ZIP match before categories
  were checked. Fix: `voice.ts` parseInput extracts the ZIP but keeps
  going — commands, then specialties/categories — and attaches the ZIP to
  the returned intent (`zip?: string` on Intent). VoiceGuide applies any
  carried ZIP first (validated against the 18 dataset ZIPs, navigates,
  uses the new geo/label for the rest of the turn), and a location intent
  that also carries a search confirms the new area (pending) or, if the
  location was already confirmed, presents results immediately.
- BUG 3 — speech synthesis could stall the guide forever. Cause:
  speak() advanced only on utter.onend/onerror, which headless/cloud
  Chrome often never fires, leaving the mic stuck on "Care Guide is
  speaking…". Fix: `speech.ts` speak() has a watchdog timer that fires
  onEnd exactly once after an estimated duration (words / ~2.5 per
  second + 1.5s buffer, min 3s, max 25s), cleared on real onend/onerror;
  synth.resume() is called if synth.paused before speaking; a generation
  counter invalidates stale callbacks from cancelled/superseded
  utterances. Verified no UI progression gates on speech completion:
  presentResults sets results before speakSequence; queueDone is used
  only for the call/directions actions, which intentionally speak "Calling
  now" first and are now watchdog-bounded. The watchdog itself cannot be
  tested in Node (no browser speech API) — verified by code inspection
  and by the `resume` + `2026-12-04-voice-fixes` markers in the built
  bundle; live-browser speech behaviour still needs a browser check.
- BUG 4 (minor) — after switching to Español, the mount greeting bubble
  and mic-error notes stayed in English. Fix: VoiceGuide now re-greets
  in the new language when `lang` changes after mount (useEffect on
  lang, skipping the initial mount), and mic notes are stored as a kind
  ('noMic' | 'denied') and rendered from the current language's strings
  at render time instead of a stale closure.
- Also added `VOICE_LOGIC_VERSION = '2026-12-04-voice-fixes'`, rendered
  as data-voice-logic on the guide, so a deployed bundle can be checked
  for this fix set.

Verification (2026-12-04): `npm run build` clean (dist JS 469.87 kB);
`npm run test:voice` 49 passed, 0 failed (32 existing + 17 new);
`npm run preview` on port 4174 serves voice home 200 and
/providers.json 200 (2,832,058 B), and the served JS bundle contains
the `2026-12-04-voice-fixes` marker (fresh build, not a stale server).

## Conversational assistant (2026-12-04)

The Care Guide is now a full conversational assistant, not just a guided
flow — voice + text, reachable everywhere, answering from the real data.
The guided flow (kind of care → confirm location → 3 matches read aloud)
is unchanged as the default opening; the assistant is an expansion.

What was added:

- **Persistent chat across the site** — the conversation (messages,
  current search, results on screen, last-mentioned provider) lives in a
  module session store (`src/lib/chatSession.ts`: messages, step,
  pending/active search, results, shown, lastSpoken, lastMentionedIndex,
  suggestions, greeted flag). The full-page guide
  (`src/components/VoiceGuide.tsx`) and a new floating dock
  (`src/components/AssistantDock.tsx`, rendered by `App.tsx` on every
  non-voice view: landing, home, results, profile) share it through one
  engine hook (`src/lib/useAssistantEngine.ts`, the former VoiceGuide
  logic moved out verbatim, then extended). Closing the dock or
  navigating never loses the conversation; only a page reload restarts
  it. Mic state and the speech queue stay local to whichever mount is
  active and stop on unmount.
- **Search from chat** — natural language, same search code as the
  directory (no second implementation): category, specialty, provider
  name, ZIP + radius, accepting-new-patients, gender, language. Results
  render as real provider cards inside the chat (shared
  `src/components/AssistantResultCard.tsx`, now with a visible 1/2/3
  number so "the second one" has something to point at) with a "See all
  in the directory" action that opens the classic results view with the
  same search applied (`searchRequestToDirectory` in assistant.ts maps a
  chat search onto the results URL: modal categories as
  `categoryId:itemLabel`, specialty/name as free-text query, which the
  directory's query matches against names and specialty text).
- **Navigate from chat** — "show me the map", "go to the directory",
  "see all in the directory", "open the first/second one's profile",
  "show the profile for [name]", "back to the guide", "change my
  location to [ZIP]" (existing ZIP handling), "switch to Spanish /
  English". These actually navigate via App's `navigate()` (URL state),
  not just talk about it. Navigation replies are text in the transcript;
  the spoken confirmation may be cut when the view unmounts (speech
  stops on unmount by design).
- **Query the data** — new pure answer layer `src/lib/assistant.ts`:
  counts ("how many dentists near 21044?"), phone/address/accepting
  lookups by ordinal ("the second one's phone?") or by name
  (token-scored name matching — every query token must hit, so "Tin M
  Oo" does not match every "Moore"), closest-provider comparison. Every
  number/name/phone/address comes from providers.json. Unanswerable
  questions get an honest answer: in-network status (guest never sees
  it), ratings (not in the data — "Be the First to Review", except the
  one live-captured rating, resolved by NPI from the dataset), missing
  phone numbers, unknown names (graceful fallback + offer to rephrase).
- **Inform** — site questions answered from the real scope: what the
  directory covers (5,641 providers, 7,298 locations, 18 ZIPs, last
  updated 2026-09-22), what the 40 networks mean and why guests see no
  in-network badge, how filters/sort/map work (pins at ZIP centroids),
  what "Be the First to Review" means, guest limitations, and a short
  paraphrased disclaimer (original wording — no CareFirst/Zelis text or
  logos).
- **Voice throughout** — speech recognition + spoken replies for answers,
  not just the guided flow; the speech.ts watchdog is untouched, mic
  stays big and obvious (full-size on the guide, compact in the dock),
  voice on/off toggle in both places, text input always available.
- **Conversation memory** — the engine remembers the current search, the
  last results, which provider was mentioned, and the confirmed
  location, so "call the first one", "what's the second one's phone?",
  "show me more", and "which is closest?" all resolve against the right
  context. Contextual quick-reply chips follow the last answer (next /
  call / directions / see all / nearer / farther after results; show
  them after a count; view profile / call / directions after a lookup).
- **New intents in `voice.ts`** (all checked before the generic commands
  and categories, so "how many dentists" and "is X accepting" are not
  swallowed as a category/refinement): `navigate` (map/results/directory/
  guide/profile), `count`, `lookup` (phone/address/accepting/closest),
  `about` (coverage/networks/filters/reviews/guest/disclaimer/general),
  `language`. Ordinals (`first`…`sixth`) are parsed on every intent and
  carried on commands too ("call the second one"). The guided flow and
  `guideReply` are untouched — new intents are handled by the engine
  before it.
- `VOICE_LOGIC_VERSION` bumped to `2026-12-04-assistant`, rendered as
  `data-voice-logic` on the guide and the dock panel.

Tests: `scripts/smoke-voice.mjs` now compiles `assistant.ts` as CommonJS
in a second temp tree (data.ts imports JSON, which Node ESM cannot load
without import attributes but CJS require handles; tsc does not copy
JSON, so src/data is copied into the temp tree; TS 7 removed the
`node10` moduleResolution value, so it is omitted). 126 passed, 0
failed (49 existing + 77 new): 40 new intent checks, 25 fixture
assistant checks, 8 real-dataset checks (PC 851, cardio 80, derm 42,
psychiatry 155, dental 2 within 10 mi of 21044; name lookups resolve
Tin M Oo → 1184612889 and Aasma Sheikh → 1952417677).

Verification (2026-12-04): `npm run build` clean (dist JS 504.72 kB);
`npm run test:voice` 126 passed, 0 failed; `npm run preview` on port
4175 serves voice home 200, results 200, /providers.json 200
(2,832,058 B); the served JS bundle contains the
`2026-12-04-assistant` marker plus `assistant-fab`, `Ask Care Guide`,
and `See all in the directory` (fresh build, not a stale server), and
parses cleanly under `node --check`. No new dependencies, no backend,
no dataset or palette changes. Not verified: live-browser behaviour —
voice recognition, spoken replies, the dock opening on a results page,
and the end-to-end chat flows still need a real browser check.

## Show-them fix + minors (2026-12-04)

Found by the live iPhone check of the assistant build (5 of 6 flows
passed; this was the one failure).

- **Typed "show them" after a count did nothing useful.** Repro: "how
  many dentists near 21044?" → "I found 2 Dental … Say "show them" and
  I'll list the closest ones." → "show them" → the parser fell through
  to `providerName` ("show them" as a name query), so "yes" then searched
  for it literally: 0 providers. The "Show them" button worked because
  it calls the engine directly. Fix: a new `showResults` command in
  `voice.ts` (anchored to the whole utterance — "show me dentists" still
  parses as a dental search, "show me the map" still navigates), and the
  engine runs the pending/active search for it, exactly like the button
  (`resolveNextSearch` + `presentResults`). Variants covered: "show them",
  "show me", "list them", "show me them", "muéstralos". Regression test:
  count → "show them" resolves the counted dental search and runs 2
  real providers on the dataset.
- **Double period on profile opens.** "Opening the profile for Maryland
  Sleep Doc Inc.." — org names end in a period already. New
  `endSentence()` helper in `format.ts` (appends a period only when the
  text lacks terminal punctuation), used by the three profile-open
  messages in the engine and the phone-lookup "I don't have a phone
  number listed for …" reply in `assistant.ts`. Tested in the smoke
  script via the compiled `format.js`.
- **"Back to search results" from a chat-opened profile lost the list.**
  The profile opened with the voice view's empty search state, so Back
  returned to the unfiltered directory (5,238). Fix: the engine's
  `openProfile()` now carries the chat's current search into the app
  state (`searchRequestToDirectory`), so Back returns to the list the
  chat was showing. With no chat search active the mapping is empty and
  behaviour is unchanged. Caveat: browser-back via the URL still loses
  it — profile URLs don't serialise the search; only the in-app back
  link carries it.
- **Scope wording.** The assistant said the directory covers "Howard
  County, Maryland and nearby areas — 18 ZIP codes", while the page
  footer said "Maryland, Washington, D.C., and parts of Virginia". The
  data really is 18 Howard-area ZIPs, so the footer was narrowed to
  match the data (the assistant was the honest one).

## Design fixes (2026-12-05)

Live-browser check of the overhaul found four defects; all fixed here.
`VOICE_LOGIC_VERSION` is now `2026-12-05-design-fixes`.

- **Peek card (Defect 1, the worst remaining):** the collapsed docked-chat
  peek rendered broken — the long nowrap action label ("Continue chatting
  with Care Guide", ~240px) squeezed the flex body to zero width, and the
  un-truncated name painted over the action. Fixed three ways in
  `AssistantDock.tsx` / `index.css`: the peek is now a grid with three
  fixed columns (`auto minmax(0, 1fr) auto`); name AND preview both truncate
  with an ellipsis; and the action labels are short (`Start a chat` /
  `Continue`, `Empezar un chat` / `Continuar` in `i18n.ts`) so the body
  always keeps real width. The expanded panel composer was stacked for the
  same reason: Talk on its own full-width row, text input on its own
  full-width row — the old side-by-side row squeezed the input to ~130px
  on a phone so the placeholder truncated ("Message Care G…").
- **Visible serif headline (Defect 2):** the guide H1 was `visually-hidden`.
  It is now a visible `.voice-headline` in Fraunces 600 at 32px (28px on
  phones), placed under the top bar. Copy complements the greeting instead
  of repeating it: headline "Find the right care, close to home" (the
  page's promise) vs. the greeting bubble ("I'm your Care Guide — I'm here
  to help you find a doctor, dentist, or urgent care near you…"). The
  coordinator's earlier "no big headline on first paint" reading is
  explicitly overruled by the live check.
- **Landing sparseness (Defect 3):** the footer is now compact — one-line
  disclaimer up front, the full legal text behind a "Details" disclosure
  (`Footer.tsx`, `margin-top` 56→32px, padding 36→24px) — and the guide
  shows all six starter chips on first paint instead of three, so the
  column feels complete; `.voice-page` bottom padding 64→32px.
- **Profile gaps (Defect 4):** omit-if-unknown, via new pure helpers in
  `src/lib/profileFacts.ts` (`displayGender`: only Female/Male is real —
  "Other" marks organisations, 305 records; `acceptingLabel`: only the
  three known states produce a label, 64 records have none). `Profile.tsx`
  no longer prints "Not Available" anywhere: "Languages Spoken by
  Provider" and "Cultural Competency" rows are gone, Office Languages /
  Accepting / Telehealth / Gender rows render only when known, and the
  Affiliations, Credentials, Awards, and More About accordions render only
  when they have something to show. `ProviderCard.tsx` omits the Specialty
  line when a provider has none (64 records). The Results filter-panel
  notes and the search data-notices still say a filter "is not included in
  this dataset" — those are honest explanations of filter behaviour, not
  data placeholders, so they stay.

## Design overhaul (2026-12-05)

Council of four experts + a critical reviewer; the critic attacked the
first synthesis and the revisions below are mandatory, not optional.
`VOICE_LOGIC_VERSION` is now `2026-12-05-design`. New dependencies, and
the only ones: `@fontsource-variable/fraunces` and
`@fontsource-variable/source-sans-3` (self-hosted, imported in main.tsx).

### Design system
- **Type:** Fraunces variable 600 only, `font-variation-settings: "opsz"
  auto, "SOFT" 0, "WONK" 0` (WONK off is mandatory — it reads
  playful/childish when on), for display headings at 28px+ only
  (Landing H1 40px/1.08, guide task heading, directory H1 28px/1.20,
  hero 36px, profile H1 32px/1.12). Source Sans 3 variable 400–600 for
  everything else. Fallbacks: Fraunces → Georgia, "Times New Roman",
  serif; Source Sans 3 → "Segoe UI", -apple-system, BlinkMacSystemFont,
  Roboto, "Helvetica Neue", Arial, sans-serif. Fraunces at 600 did NOT
  show vanishing hairlines here, so no Newsreader fallback was needed —
  but that was judged from the built CSS/font files only, not a live
  low-DPI render. Weight 800 banned site-wide; sans capped at 600.
  Sentence case everywhere; all-caps killed except true acronyms
  (PCP, ZIP, NPI). Scale: guide bubbles 18px/1.65, directory body
  16px/1.55, dock bubbles 16px/1.55, small/meta 15px, caption 13px,
  micro-labels 12px/600/+0.06em, buttons/chips 16px/600, inputs ≥16px
  (dock input raised 15px → 16px).
- **Palette:** page #FAF8F5 flat (no gradient wash), cards pure white,
  soft #F1F5F9, tint #EAF2FB (guide presence + active voice only), ink
  #1B2A3A, text #33475C, accent #2563A8, accent-dark #1D4E86. Gold
  deleted; ratings in ink. Card hairlines are warm-neutral #E4DED6
  (the critic caught the old cool #DCE4EC clashing with the warm page).
  Input borders #4A7FB8 (4.18:1 on white, passes 3:1). Shadows are
  neutral ink, single-direction, low opacity. No blue page background,
  no blue hero panel, no gradients anywhere. The unenforceable
  "blue at most once per viewport" rule was DROPPED; the real rule is
  blue is the single accent — primary actions and the guide's presence
  only; links use accent-dark.
- **Shape:** cards/panels 12px, inputs/selects 10px, bubbles 14px with
  one 4px corner on the speaker side, buttons 10px. 999px pills ONLY
  for chips, badges, and the EN/ES toggle (not buttons, search box,
  inputs, view toggle, location pill). The Talk button is rectangular
  10px (see below), not a pill.
- **Icons:** one `src/components/icons.tsx` — thin-stroke inline SVG,
  1.75px stroke, 24px grid, round caps/joins, currentColor, fill none
  except the star. Sound-line mark, send arrow, close X, directions
  route, call handset, person, building, search, location, menu,
  chevron, FILLED ink star (an outline star reads as "zero stars")
  with count text ("1 rating"). All emoji/dingbat/text-glyph icons
  replaced everywhere (Header, Home, Results, Profile, App notice,
  dock). Minimum rendered icon size 18px. No icon where the label
  already says it plainly.
- **Provider cards:** initial-letter circles DELETED. Replacement is a
  12px-radius soft rectangle in the soft surface with a thin-stroke
  mark — person for individuals, building for organisations — in
  muted, 20px. Never a circle, never a stock photo, never an
  illustration.
- **Map pins:** 24px, accent fill, white number at 11px/700, soft
  neutral shadow `0 1px 3px rgba(27,42,58,0.25)`, with a 44px
  transparent hit ring.

### The critic's three weakest points — and exactly how each was fixed
1. **"Talk with your guide" pill → rectangular "Talk out loud" button.**
   The 104px mic disc, red listening state, pulsing ring, breathing
   ring, and every infinite/pulsing animation are deleted. Voice is
   ONE rectangular button (10px radius, accent fill, white text, 56px
   tall) labelled "Talk out loud" with the sound-line mark on the left.
   The label itself changes with state INSIDE the button: idle "Talk
   out loud"; listening "Listening — tap to stop"; speaking "Speaking
   — tap to stop"; thinking/connecting "Connecting…" (disabled /
   aria-disabled). The full label is used in the dock too — never
   shortened to "Talk". Below it, one static status line in ink tied
   to the engine state ("I'm listening — speak now" / "I'm reading the
   results out for you"). State is label text + a tint background on
   the button container when active, never colour alone, never
   animation. On ≤480px the Talk button is a full-width row ABOVE the
   text input. The sound toggle is text-only ("Voice on"/"Voice off",
   small sound-line mark). "Microphone" now appears ONLY in the
   micDenied/noMicSupport permission copy; every other use was
   rewritten ("Tap Talk out loud…", voice.ts stop-turn line,
   geminiLive.ts internal error strings).
2. **"CG" monogram → sound-line pebble + text label.** The smiley-face
   SVG and ALL ✦ dingbats are deleted; initials are dropped entirely
   (they read as a corporate logo and break in Spanish). The guide's
   presence is ONE consistent non-face mark: a 32px soft pebble in
   #EAF2FB containing ONLY the sound-line mark in #2563A8, always
   paired with the full text label "Care Guide" (15px/600) immediately
   to its right, never the mark alone. In chat bubbles (28px) the same
   pebble with the name in the bubble header text. Language-neutral.
3. **Sticky full composer → collapsed expanding bar + visualViewport.**
   The full composer is NOT sticky on landing (the critic proved the
   keyboard math fails at 360px). It lives at the END of the
   transcript, PLUS a single collapsed 48px bar — input only,
   placeholder "Message Care Guide", no Talk button — that sticks to
   the bottom and EXPANDS to the full composer on focus/tap, lifting
   with visualViewport so it sits above the keyboard. Composer order:
   text input + Send + Talk out loud beside it (desktop) / Talk as a
   separate full-width row above the input (phone).

### Other critic-driven fixes
- **Muted contrast failure:** the council's #64748B on #FAF8F5 is
  4.49:1 — FAILS AA. Muted is now #5B6B7F: 5.14:1 on #FAF8F5, 5.45:1
  on white (computed, `scripts/contrast-check.mjs` — see table below).
- **Motion contradiction resolved:** NO infinite or pulsing animation
  anywhere, including the sound-line bars — bars are STATIC except for
  a single 140ms opacity/background transition on state change. There
  are zero `@keyframes` left in the CSS. The reduced-motion media
  query stays and covers the JS smooth-scroll paths (scrollIntoView /
  scrollTo gated on `matchMedia('(prefers-reduced-motion: reduce)')`).
- **Dock modality DECIDED — non-modal:** the dock exists so a visitor
  can keep browsing while chatting, so a focus trap would break its
  job. NO focus trap, background stays interactive and scrollable;
  focus moves into the panel on open, returns to the peek/trigger on
  close, Escape closes, panel is `role="dialog"` WITHOUT aria-modal.
  Home modals got the same treatment (Escape + explicit Close button +
  focus return, no trap) and the decision is noted here.
- **Blue-once rule dropped** (unenforceable; see Palette above).
- **Provider-circle replacement specified** (soft rectangle + person /
  building mark, see above).
- **Star filled, not outline** (see Icons above).

### Conversation first
- Landing/guide first paint on a phone, in order: (1) slim top bar —
  presence pebble + "Care Guide" + "Here to help", language toggle,
  text-only Voice on/off toggle; no hero card, no big headline, no
  tagline. (2) The opening guide bubble ALREADY in the transcript —
  the single greeting from `greetingFor()`, seeded once on mount; the
  hero's duplicate greeting is deleted, no second pre-seeded bubble.
  (3) Quiet context line under the greeting: "Your location: Columbia,
  MD 21044 — Change" (Change target ≥44px); tapping opens the ZIP
  field inline in the chat. (4) Starter chips in first-person voice
  under the greeting ("I need a dentist", "I need a doctor for a
  check-up", "I need urgent care") — QUICK_CHIPS reworded; all six
  chips are first-person and their labels still parse to the same
  categories. (5) Composer as above.
- Results as recommendations: the guide's spoken-style intro is
  already a visible guide bubble in the flow (presentResults pushes
  it); cards render directly beneath it, the count header is demoted
  to a quiet line ("851 providers found · Showing 1–3 of 851"), the
  circled index badge is removed from chat cards, "Be the First to
  Review" is removed from chat cards (it stays on the profile and
  directory card), the PCP badge becomes plain words ("Your primary
  care doctor") in chat cards, actions are Call (primary) / Directions
  (secondary) / View profile (quiet link). Follow-up after cards in
  the guide's voice with reply chips. Empty results are a guide bubble
  plus "Look farther out" / "Try something else" chips (strings moved
  into i18n.ts — they were hardcoded EN/ES in VoiceGuide.tsx).
- Dock on directory views: the closed dingbat button is replaced by a
  visible PEEK — a small card pinned bottom-right (desktop ~320px;
  mobile a full-width bottom bar): presence pebble + "Care Guide" +
  ONE line of live preview (the guide's last message, else the
  greeting), truncated to one line, updated from the session store on
  every message, plus a text button "Chat with Care Guide" /
  "Continue chatting with Care Guide". The peek IS the button that
  opens the panel. Never auto-opens on navigation.
- Copy: warm first-person guide voice; operating instructions deleted;
  suggestion/follow-up labels in person language ("Show me a few more",
  "Call the closest one", "How do I get there?", "A little closer to
  home", "I'm happy to go farther", "I'd prefer a female doctor") —
  LABELS only, the underlying parser phrases (next/call/directions/
  nearer/farther/show them/muéstralos/siguiente/llamar/direcciones/más
  cerca/más lejos) are unchanged. Honest data-scope disclosure stays
  as a quiet footnote under the composer and a short bubble after
  first results; never in the greeting. All answerAbout anchors kept
  (5,641, 2026-09-22, 40, guest, ZIP-code centers, don't need an
  account, unofficial).

### Accessibility (all implemented)
- Contrast verified by computation for every new token
  (`scripts/contrast-check.mjs`, run in CI-less verification below).
  Footer-copy opacity deleted (solid passing colour). Disabled
  buttons: no global opacity 0.5 — solid muted fill + white text +
  aria-disabled where needed. Placeholder #3D5A75 opacity 1.
  Input/card borders 3:1 for inputs.
- Focus: outline:none removed from .search-box input (the
  :focus-within ring on the container is the indicator);
  .text-input:focus ring in #1F63AD; two-layer focus (3px white
  outline + 5px ink shadow) on blue buttons (.btn-primary, .view-toggle
  active, .lang-btn active, peek, talk button). Skip link as first
  element in App.tsx targeting main; on view change focus moves to
  the view's h1 (tabIndex -1). Header menu language items get
  aria-pressed; document.documentElement.lang = lang on change.
  aria-pressed on view-toggle/qf-btn toggles. aria-labels added to
  the two Results filter inputs and the location-modal input; ZIP
  placeholder must not look like a filled value.
- Live regions: aria-live removed from the .voice-chat containers;
  interim transcript bubble aria-live="off" with its "Hearing you now"
  label moved into i18n.ts; ONLY completed guide replies are
  announced, through ONE visually hidden polite status; no
  scrollIntoView on interim updates; smooth scrolling gated on
  prefers-reduced-motion.
- Glyphs: every decorative glyph aria-hidden="true"; dock sound button
  gets an explicit aria-label + aria-pressed (title-only labelling
  removed everywhere, including the old floating button's title).
  Rating gets aria-label "Rated X out of 5 from N ratings" with the
  star hidden. Footer spans are now plain text with no underline.
  Dock panel gets a real h2; VoiceGuide h1 is a visually hidden
  task-oriented heading ("Find care near you — tell me what you
  need") while the visible "Care Guide" wordmark stays as a brand
  mark. (Consequence: the spec's "guide H1 32px" has no visible
  instance — the brief also forbids a big headline on first paint, so
  the hidden task heading wins.)
- Touch targets: every interactive element ≥44px — lang/sound buttons
  (12px 16px), .btn-sm (12px 18px), qf-btn/view-toggle/pagination/
  menu items (vertical padding ≥11px), icon-btn 44×44, both close
  buttons (44×44 inline-flex centred), clear-btn (44×44), inline
  links (padding 10px 4px + negative margin), dock quick chips (same
  padding as main chips), map pins (44px hit area; visual pin 24px
  with a transparent hit ring) + Leaflet zoom controls overridden to
  44px.
- Responsive: below 640px the dock panel becomes a full-width bottom
  sheet (left 0 right 0 bottom 0, radius 24px 24px 0 0, height 100dvh
  with 100vh fallback); header hides .header-network below 640px,
  padding 12px 16px, wordmark min-width 0; network dropdown min-width
  0 + max-width calc(100vw - 40px); .search-box input and .voice-input
  min-width 0; voice-tools stays column below 640px; overflow-wrap:
  anywhere on .pc-name/.voice-card-name/h1/h2/.pc-address/
  .header-network + overflow-x:clip on body; map capped at
  min(360px, 50vh) below 640px with a visible touch hint, and the List
  View toggle sits above the map in the results header.

### Contrast table (computed, `node scripts/contrast-check.mjs`)
| Foreground | Background | Ratio | Requirement |
|---|---|---|---|
| #5B6B7F muted | #FAF8F5 page | 5.14:1 | 4.5:1 |
| #5B6B7F muted | #FFFFFF | 5.45:1 | 4.5:1 |
| #33475C text | #FAF8F5 | 9.02:1 | 4.5:1 |
| #33475C text | #FFFFFF | 9.56:1 | 4.5:1 |
| #1B2A3A ink | #FAF8F5 | 13.77:1 | 4.5:1 |
| #FFFFFF | #2563A8 accent | 6.12:1 | 4.5:1 |
| #1D4E86 accent-dark | #FFFFFF | 8.45:1 | 4.5:1 |
| #1D4E86 accent-dark | #FAF8F5 | 7.97:1 | 4.5:1 |
| #2563A8 accent | #FFFFFF | 6.12:1 | 4.5:1 |
| #3D5A75 placeholder | #FFFFFF | 7.20:1 | 4.5:1 |
| #276A45 success | #E7F3EC soft | 5.70:1 | 4.5:1 |
| #276A45 success | #FFFFFF | 6.49:1 | 4.5:1 |
| #FFFFFF | #5B6B7F muted (disabled buttons) | 5.45:1 | 4.5:1 |
| #1F63AD focus ring | #FFFFFF | 6.09:1 | 3:1 non-text |
| #4A7FB8 input border | #FFFFFF | 4.18:1 | 3:1 non-text |
| (old #64748B on #FAF8F5 was 4.49:1 — FAILS AA, replaced) |

### Verification (2026-12-05)
- `npm run build` clean (tsc + Vite 8; only the pre-existing chunk-size
  warning). Fraunces + Source Sans 3 variable woff2 files are bundled
  into dist/assets.
- `npm run test:voice`: **210 passed, 0 failed** (197 existing + 13
  new: logic version, first-person chips + their parsing, stop reply
  says "Talk out loud" not "microphone", talk labels, voice error
  without "microphone", permission copy keeps it, placeholder never
  mentions the mic, no emoji/dingbats in any UI string, scope-footnote
  anchors). NO existing test expectation was changed — every anchor
  the brief listed survived the rewrites verbatim (greetingFor,
  confirm-location Columbia, unknown "didn't quite catch", help
  "primary care doctor", speakResultsIntro count / "couldn't find
  any", speakFollowup /next/, countAnswer, answerAbout anchors,
  reviews naming Viswanathan).
- `node scripts/contrast-check.mjs`: all 15 checks pass (table above).
- `npm run preview` on port 4177 serves voice home 200 and
  /providers.json 200 (2,832,058 B); the served JS hash matches the
  fresh dist build and contains the `2026-12-05-design` marker.
- Grep of src/ AND the served bundle: zero emoji/dingbat characters
  (U+1F300–U+1FAFF / U+2600–U+27BF, plus ✦ ★ ⌕ ☰ ▾ ▴ × ‹ › ↑ 🎙️ 🔊
  🔇); "microphone" appears only in i18n.ts micDenied (permission
  copy) — 2 occurrences in the bundle, both that string. Zero
  AudioContext / webkitAudioContext / AudioWorklet / ScriptProcessor /
  AnalyserNode / speechSynthesis / SpeechRecognition in the bundle.
  Zero `font-weight: 800` in src or dist CSS (the "800" hits in a
  naive grep are PCM hex constants, a comment, and Leaflet's
  z-index:800). Zero `@keyframes` in the CSS. Dock input is 16px in
  the built CSS; Talk button is 56px tall, 10px radius.
- Not verified (needs a live browser / real phone): visual proof of
  the new design, the over-60 5-second recognition test for "Talk out
  loud", real-phone keyboard measurements for the collapsed composer,
  Fraunces 600 hairlines at 28px on a low-DPI screen, and the dock
  peek not covering results on a small phone.

## Gemini Live voice (2026-12-04)

The voice layer is now Gemini Live, per the user's direction: "use
gemini live for voice do not use web audio". The old
SpeechRecognition + speechSynthesis layer (`src/lib/speech.ts`) is
deleted. **There is no Web Audio anywhere in the new voice path** — no
AudioContext, no AudioWorklet, no ScriptProcessor, no Analyser. Verified
in the built bundle: 0 occurrences of `AudioContext`,
`webkitAudioContext`, `AudioWorklet`, `ScriptProcessorNode`,
`AnalyserNode`, `speechSynthesis`, `SpeechRecognition`.

### Step 1 findings (research)

- **Key: stored and LIVE, but not retrievable.** The workspace holds a
  Gemini credential (`custom.gemini` in the vault). Verified live via
  the surrogate flow without ever seeing the value: `GET /v1beta/models`
  returned HTTP 200 with 67 models, including `models/gemini-4-live`
  and `models/gemini-3.8-live`. The vault never hands the raw key back
  to an agent (only an `hsurr:` surrogate, swapped by the proxy), so
  the Pages secret below must be set by supplying the key transiently
  — it cannot be extracted from the vault by any agent.
- **Model: `gemini-4-live`** (current per Google's official docs, Dec
  2026 — all ephemeral-token examples use it; released Dec 2, 2026).
  `gemini-3.8-live` is the proven fallback: gia-relay runs it in
  production, and it is also available to this key. Override with the
  `GEMINI_LIVE_MODEL` env var on the Pages project.
- **Auth: ephemeral tokens, confirmed in the official docs.**
  `POST https://generativelanguage.googleapis.com/v1beta/auth_tokens`
  with `x-goog-api-key`, body `{uses: 1, expireTime, newSessionExpireTime}`
  (defaults: 1 min to start a session, 30 min to send messages;
  resuming with the same token does not count against `uses: 1`). The
  browser connects to the constrained endpoint
  `BidiGenerateContentConstrained?access_token=<token>`. No WebSocket
  proxy is needed — client-to-server is Google's documented pattern.
- **Proven patterns reused:** gia-relay's `src/gemini.ts` (setup frame,
  16 kHz PCM in / 24 kHz PCM out, transcripts, barge-in, goAway +
  resumption, 14-min refresh, SPEAK:-turn read-aloud rule) and
  muse-clone's `worker/src/voice-live.ts` (same wire facts). The
  browser client in muse-clone used Web Audio throughout, so it was
  read for the protocol only — capture/playback here are new,
  Web-Audio-free implementations.

### Architecture

- **Token endpoint:** `functions/api/live-token.ts` (Cloudflare Pages
  Function, deployed with the site — `wrangler pages deploy` picks up
  `./functions` automatically). `GET /api/live-token` mints one token
  (`uses: 1`, +30 min expiry, +1 min new-session window) with the
  server-side key and returns `{token, expireTime,
  newSessionExpireTime, model}`. No key ever reaches the browser.
  Security note (in the file and here): the endpoint is unauthenticated
  by design for this demo — anyone who finds it can mint tokens against
  the project's Gemini quota. Each token is single-use and 30 minutes,
  so the exposure is bounded but real; gate it behind a shared secret
  if abuse appears.
- **Client:** `src/lib/geminiLive.ts` — `GeminiLiveVoice` session class
  (injectable socket + token fetcher + audio factory, so it is
  Node-testable), `PcmAudioPlayer`, frame builders, and the server
  message parser. `src/lib/pcm.ts` holds the pure DSP: float32 ↔ PCM16,
  mono mix, linear-interp resample to 16 kHz, base64 framing, WAV
  encoding.
- **Capture (no Web Audio):** `getUserMedia` → `MediaStreamTrackProcessor`
  → `AudioData` frames → mix to mono → resample to 16 kHz in plain JS
  → PCM16 base64 → `realtimeInput` frames in ~100 ms chunks. Mute
  drops frames without tearing the session down.
  MediaRecorder was evaluated as a fallback and rejected, honestly: it
  produces Opus/WebM, which Gemini's realtime PCM input does not accept,
  and decoding it without Web Audio would need a wasm decoder. If
  `MediaStreamTrackProcessor` is unavailable the mic shows "this browser
  can't listen" and text chat keeps working.
- **Playback (no Web Audio):** model PCM (24 kHz) is accumulated and
  cut into ~340 ms WAV blobs played through a plain `HTMLAudioElement`,
  one after another. Honest trade-off: a first-blob delay of ~340 ms and
  possible tens-of-ms gaps between blobs, versus a Web Audio graph's
  sample-accurate scheduling. The queue always drains and interruption
  clears it instantly. `unlock()` plays a silent WAV blob inside the
  mic-tap gesture to satisfy iOS playback policy.
- **Gemini is the voice, not the brain.** The system prompt (in
  `geminiLive.ts`, adapted from gia-relay's SPEAK: rule) instructs it to
  transcribe visitor speech faithfully and to read `SPEAK:` turns aloud
  verbatim — never to answer, greet, or invent provider facts. The
  session's input transcripts feed the same `handleUserText` pipeline as
  typed messages, so voice and text stay one conversation, and every
  provider fact still comes from `src/lib/assistant.ts` over
  `providers.json`. Residual risk, stated plainly: if Gemini ad-libs
  despite the prompt, the visitor hears it — the prompt is the
  mitigation, as in gia-relay.
- **Session behaviour:** mic tap starts a session (token → WS →
  setupComplete → capture); tap again pauses the mic (session stays
  open); tap while speaking stops the reply. Barge-in works via the
  API's `START_OF_ACTIVITY_INTERRUPTS` + `serverContent.interrupted`,
  which clears local playback and the speech queue. Reconnects with the
  resumption handle on goAway / unexpected close (max 5 attempts, then
  a plain-language message, never a silent stall), and proactively
  refreshes at 9 minutes (docs: reconnect every 10). Each spoken reply
  is one SPEAK: turn; the engine advances only when Gemini reports the
  turn complete — or after a 25 s watchdog, so audio can never stall
  the guide. With no session, replies are text-only and the speech
  queue drains immediately. The greeting is text-only until the first
  mic tap (no session exists before it). Language switch applies to the
  next connect's system prompt; SPEAK: turns are already in the new
  language and transcription auto-detects.
- **Graceful states:** no mic permission → typed chat still works, with
  a retry on the next mic tap; token endpoint 503/404 (no server key) →
  mic shows "voice needs setup" and text works; session errors → a
  plain-language note in the chat, never a silent stall.
- **What changed in the app:** `src/lib/useAssistantEngine.ts` now
  drives `GeminiLiveVoice` instead of `speech.ts` (speech queue,
  `speakSequence`, mic tap, unmount teardown, start-over); `MicState`
  moved to `geminiLive.ts` with new `connecting` / `needs-setup`
  states; `src/lib/i18n.ts` gained `connecting`, `voiceNeedsSetup`,
  `voiceError` (EN/ES); `VoiceGuide.tsx` / `AssistantDock.tsx` map the
  connecting label; `index.css` gained `.mic-connecting`;
  `VOICE_LOGIC_VERSION` is now `2026-12-04-gemini-live`. No changes to
  the dataset, palette, guided flow, intents, or text-chat behaviour.

### What still needs doing (not verifiable from this VM)

1. **Set the server key:** `wrangler pages secret put GEMINI_API_KEY
   --project-name cared-for` (value via stdin, transiently — the same
   Gemini API key this workspace already uses for gia-relay works).
   Until then `/api/live-token` answers 503 `voice_not_configured`
   and the mic shows "voice needs setup" while text chat works.
2. **Deploy + verify the Function live:** after deploy, `curl
   https://cared-for.pages.dev/api/live-token` must return 503 before
   the secret and a token JSON after it.
3. **Live-browser proof:** a real browser (ideally the user's iPhone)
   must confirm mic tap → live session → spoken question transcribed →
   guide reply spoken aloud, plus barge-in and the 9-minute refresh.
   No browser ran here.

### Verification (2026-12-04)

- `npm run build` clean (dist JS ~505 kB, only the pre-existing
  chunk-size warning). Served bundle contains `2026-12-04-gemini-live`
  and `MediaStreamTrackProcessor`, and zero `AudioContext` /
  `AudioWorklet` / `ScriptProcessor` / `AnalyserNode` /
  `speechSynthesis` / `SpeechRecognition`.
- `npm run test:voice`: **197 passed, 0 failed** (140 existing + 57
  new: 14 show-them/endSentence, 43 Gemini Live — PCM helpers, frame
  builders, server-message parsing, session state machine with a fake
  socket incl. goAway resumption and needs-setup, WAV player with a
  fake audio element, token endpoint incl. 503 without a key). No fake
  tests for browser-only audio (MSTP capture, real `<audio>` playback,
  audible speech).
- `npm run preview` on port 4176: voice home 200, `/providers.json`
  200.
- `wrangler pages dev` locally: `GET /api/live-token` returns
  `{"error":"voice_not_configured"}` with HTTP 503, proving the
  Function executes and the no-key path works.

## Imagery (2026-12-05)

The redesign removed the cartoon avatar and all decoration, and the
landing read as anonymous and blank — the user's verdict: "there is no
imagery or any indicator that this is a personal care resource." This
round adds real photography and explicit personal-care indicators.

### Images (self-hosted under `public/images/`, never hotlinked)

- `hero-care.jpg` (1100×717, 73 KB) — the landing hero. A smiling
  female clinician in a white coat talking warmly with an older woman
  patient in a clinic exam room; both are smiling, natural light.
  Source: Unsplash, photo `1631217868264-e5b90bb7e133`
  (`https://images.unsplash.com/photo-1631217868264-e5b90bb7e133`),
  Unsplash License (free to use, no attribution required). Downloaded
  at 1400w, resized to 1100w, JPEG q78 progressive. Chosen from 10
  candidates viewed in full: the others were solo portraits (read as
  a specific person), equipment close-ups, a sombre memorial shot, or
  a cold IV stand. The badge on the clinician's coat reads "Urologic
  Oncology Branch" (an NCI photo) — small at display size, left as is.
- `doctor-smiling.jpg` (760×507, 63 KB) — the classic directory home
  header, small, beside the search. A smiling female doctor outdoors
  in sunlight. Source: Unsplash, photo `1559839734-2b71ea197ec2`,
  Unsplash License, resized to 760w, JPEG q78 progressive.

Both are decorative/ambient ONLY: `aria-hidden`, empty alt, no text
baked in, never on a provider card or profile, never presented as any
listed provider. No text sits over either photo, so no overlay or
scrim was needed; the eyebrow text beside the hero is accent-dark on
the warm page (AA, covered by `scripts/contrast-check.mjs`).

### Indicators (visual + copy, no emoji, no mic icon)

- Eyebrow above the headline, both languages: "Personal care, close
  to home" / "Atención personal, cerca de casa", with a thin-stroke
  heart-outline mark from the existing icon set (`HeartIcon`,
  `src/components/icons.tsx`) — the care motif, evaluated against a
  hands motif and chosen because a heart reads as care at 18px
  without reading as a logo or a cartoon.
- The hero photo + eyebrow + visible serif headline together make the
  purpose obvious on first paint.

### Sparseness (re-check follow-up)

- The landing is now two columns on desktop (≥960px): photo + promise
  on the left, conversation on the right, in a 1120px measure —
  `VoiceGuide.tsx` `.voice-hero` grid, `index.css`. On a phone it
  stacks: eyebrow, headline, photo (16:10), then the chat. The
  compact footer from the earlier fix is unchanged.
- The classic home hero is also two columns on desktop (≥860px):
  search on the left, the supporting photo on the right.

### Dock + profile (re-check follow-up)

- Collapsed peek hides while the panel is open (`AssistantDock.tsx` —
  `{!open && …}`); focus still returns to the peek on close because
  the focus effect runs after the peek remounts.
- Empty-state peek preview is a short static line
  (`peekPreviewEmpty`: "Here to help you find care" / "Aquí para
  ayudarte a encontrar atención") instead of the long greeting
  truncated mid-word.
- Profile: the ADA Building Access details block is gone entirely
  (every sub-field was "No/Unknown"), and the "Office hours are not
  included in this dataset." note is gone — the omit-if-unknown rule
  now covers them. The Results filter-panel notes that explain a
  filter is not in the dataset are deliberately unchanged: those are
  honest explanations of filter behaviour, not data placeholders.

### Verification (2026-12-05)

- `npm run build` clean (only the pre-existing chunk-size warning).
- `npm run test:voice`: 220 existing + 12 new (eyebrow EN/ES,
  peek-preview EN/ES + length guard, both image files exist and are
  under 150 KB, profile never prints No/Unknown or the two dataset
  notes) — see `scripts/smoke-voice.mjs`.
- `node scripts/contrast-check.mjs`: all pass.
- `vite preview`: voice home 200, `/providers.json` 200, both images
  200 from `/images/…`; built bundle contains
  `2026-12-05-imagery`, and zero `AudioContext` / `AudioWorklet` /
  `speechSynthesis` / `SpeechRecognition`.
- Not verifiable from this VM: live-browser proof that the hero photo
  actually renders warm and personal, that the two-column landing
  feels complete on a real desktop and phone, and that the peek/panel
  overlap is gone in a live render.

## Imagery fixes (2026-12-05)

The live check of the imagery round passed the personal-care signal but
found five defects; all five are fixed here (`2026-12-05-imagery-fixes`).

### 1. Hero photo replaced — the badge
The previous hero (Unsplash 1631217868264-e5b90bb7e133) was warm and
right except one detail: zoomed in, the clinician's badge was legible
and read "UROLOGIC ONCOLOGY BRANCH" — a specific specialty that does
not match a general doctor/dentist/urgent-care directory.
- New `hero-care.jpg` (1100×619, 71 KB, JPEG q78 progressive): a female
  clinician in a white coat with a stethoscope talking with an older
  woman patient across a desk in a bright clinic. Source: Unsplash,
  photo `IaNoWVEYnWU` (Getty Images contributor), Unsplash License
  (free to use, no attribution required). The file was taken from the
  re-hosted copy at thedailyupside.com and verified watermark-free.
- Checked at full size before committing: no badge, no name tag, no
  logo, no readable text anywhere. The poster in the top-right corner
  was zoomed to 4× — it is a blurred anatomical heart illustration
  with no legible words; the blue binder labels and the monitor are
  blank shapes. The 4:3 centre crop the desktop hero shows was also
  viewed directly: both people fully in frame, nothing readable. Six
  candidates were viewed in full; the rejected ones had a legible
  badge/lanyard (Francisco Venâncio, Unsplash), a watermarked
  credit line, a clipboard with visible text lines, or an unclear
  licence (a lifestyle-medicine blog re-host, a small insurance blog).
- Same treatment as before: self-hosted under `public/images/`,
  decorative only (`aria-hidden`, empty alt), no text over it.

### 2. Directory photo removed, not replaced
`doctor-smiling.jpg` (smiling woman in a white coat, head-and-
shoulders, facing the camera) was framed exactly like a provider
headshot and could be mistaken for a specific provider's portrait.
It is deleted from the repo (`public/images/doctor-smiling.jpg` is
gone) and the `<figure>` is removed from `src/components/Home.tsx`;
the directory home is copy-only now. The two-column
`.hero-inner` rule that existed only to hold the photo is removed
with it (leaving it would have left an empty 320px track).

### 3. Narrow-width stacking — explicit, not implicit
At ~384px the landing hero was reported staying two columns
side-by-side. The stylesheet as deployed was checked (live CSS
fetched from cared-for.pages.dev): the two-column rule was already
correctly guarded by `@media (width>=960px)`, and the viewport meta
is present — so no single line explains the observation, and the
implicit single-column default was the suspect. The fix makes the
layout explicit so it can never depend on an omitted template:
`.voice-hero` now declares `grid-template-columns: minmax(0, 1fr)`
in its base rule and restates it in an explicit
`@media (max-width: 959px)` block; two columns exist only in the
`min-width: 960px` block. Verified with a real headless-Chromium
render at 384px (see below), measuring the intro/chat boxes — the
photo stacks above the chat as intended.

### 4. Peek preview fits
The empty-state preview "Here to help you find care" still
truncated to "Here to help you find c…" at desktop width. It is
now "Here to help" / "Aquí para ayudarte" (both in `i18n.ts`), and
the peek is widened 320→340px so the full line is always visible
with no ellipsis. A smoke test guards both strings at ≤ 20 chars.

### 5. Loading flash + desktop completeness
- `.hero-photo` keeps its aspect-ratio (space reserved) but its
  background is now a warm sand tint (`#e9e2d3`) instead of pale
  blue-grey, so the space reads as intentional while the image loads.
- A quiet category-shortcut strip sits below the hero on the
  landing: "Find care by category" with one chip per browse category
  (Primary Care, Medical Specialties, Urgent Care Center, Dental,
  Vision, Retail Pharmacy). Each navigates to the directory with that
  category applied, reusing `searchRequestToDirectory` — the same
  mapping the chat's "see all" uses (modal categories open at their
  first item, e.g. All Primary Care). Same chip treatment, thin-stroke
  chevron, no new pictograms, no new functionality beyond the links.

### Verification
- `npm run build` clean; `npm run test:voice` 243 passed, 0 failed
  (231 existing + 12 new; 4 older expectations were updated to the
  intended new behaviour — version string, both peek-preview strings,
  and the deleted portrait's existence check, which now asserts absence).
- `node scripts/contrast-check.mjs`: all pass.
- `vite preview` + headless Chromium: home 200, `/providers.json`
  200, hero image 200; 384px render stacks the hero (photo above
  chat) and the 1280px render shows the two-column hero with the
  category strip below it; built bundle contains
  `2026-12-05-imagery-fixes`, and zero `AudioContext` / `AudioWorklet`
  / `speechSynthesis` / `SpeechRecognition`.
- Not verifiable from this VM: live-browser proof on a REAL phone
  viewport (headless Chromium at 384px is a layout check, not a
  phone), and whether the new hero reads as warm on a real screen.

## Voice discoverability (2026-12-06)

The user reported they could not see a Talk Out Loud button at all.
A live check confirmed it: on the landing, first paint showed only a
"Voice on" header toggle and a "Message Care Guide" placeholder bar.
The Talk button lived inside the full composer, which only appeared
after tapping the placeholder — and the placeholder read as a text
input, so a visitor looking for voice had no reason to tap it. The
user tapped "Voice on" instead, thinking it was voice input.

### 1. Talk out loud is on first paint (landing)
The collapsed composer dock is now a row: the same rectangular 56px
Talk button (sound-line mark, "Talk out loud" label, same state
labels) beside the text placeholder. One composer, not two — tapping
the placeholder still expands the same full composer, which also
carries Talk. The placeholder truncates with an ellipsis on narrow
phones; the full placeholder shows once expanded.

### 2. The "Voice on" toggle is renamed to what it does
It never was voice input — it turns spoken replies on/off
(`toggleSound`). It is now labelled "Spoken replies on" /
"Spoken replies off" (ES: "Respuestas habladas" /
"Respuestas en silencio") in the landing top bar and the dock panel
head. The old `voiceOn` / `voiceOff` strings are gone from `i18n.ts`;
no microphone representation, no emoji.

### 3. The unsupported-browser note surfaces next to the button
On iPhone (MediaStreamTrackProcessor missing) tapping Talk sets the
"can't listen" mic note — which used to render only in the transcript
flow, where it could sit below the fold. It now also renders inside
the sticky composer dock, directly above the Talk button, so the tap
always answers visibly. The always-on "this browser can't listen" line
still renders in the flow on first paint. The underlying voice engine
and capture path are untouched — no MediaRecorder fallback here; that
is a separate pending decision.

### 4. Same surfacing in the dock
The closed dock was just the peek card ("Start a chat"), which reads
as text chat. It is now a stack: Talk above the peek, in the same
56px treatment. Tapping it opens the panel AND starts voice, so the
transcript is visible while listening; on an unsupported browser the
panel still opens and shows the "can't listen" note. The fixed
positioning moved from `.assistant-peek` to the new
`.assistant-dock-closed` container; the peek card itself is unchanged.

### Verification
- `npm run build` clean; `npm run test:voice` 253 passed, 0 failed
  (243 existing + 10 new; 1 older expectation updated — the version
  string).
- `node scripts/contrast-check.mjs`: all pass (no new colours; the
  new surfaces reuse the Talk button and voice-note treatments).
- `vite preview`: home 200; built bundle contains
  `2026-12-06-voice-discoverability`, and zero `AudioContext` /
  `AudioWorklet` / `speechSynthesis` / `SpeechRecognition`.
- Not verifiable from this VM: live-browser proof on a REAL phone
  viewport — that the Talk button reads clearly on first paint on a
  small phone, and that tapping it on iPhone shows the note pinned
  above the button.

## MediaRecorder fallback + connect timeout (2026-12-06)

Two voice defects, one round. `VOICE_LOGIC_VERSION` is now
`2026-12-06-mediarecorder-fallback`.

### 1. Voice works on iPhone now (MediaRecorder fallback)

The iPhone failure, verified Dec 6: tapping "Talk out loud" did
nothing, because the Live capture path needs the audio flavour of
`MediaStreamTrackProcessor`, which WebKit/Safari does not implement
(Chrome-only; Safari 18's standard version is video-only and
worker-only). `liveVoiceSupported()` was false, so the tap silently
fell through to the "can't listen" note. The user directed that voice
must ALWAYS use Gemini Live — so the fallback keeps Live as the only
voice; it only changes how the visitor's speech reaches it:

- **Tap Talk** (same 56px button, same sound-line mark): where Live
  streaming is unavailable but `MediaRecorder` exists (iOS Safari
  14.5+), the tap starts a recording instead of showing "can't
  listen". Button state is "Listening — tap to stop", exactly as on
  the live path.
- **Tap again to stop** (or 30 s max auto-stop — `RECORD_MAX_MS`).
  Silence auto-stop is NOT possible here: MediaRecorder yields opaque
  chunks with no audio levels, and analysing samples would need Web
  Audio (or a wasm decoder), both ruled out by the user's constraint.
- **The recording goes to a new Pages Function**,
  `functions/api/transcribe.ts` (`POST /api/transcribe?lang=`), which
  transcribes it with Gemini `generateContent`
  (`gemini-2.5-flash`, override with `GEMINI_TRANSCRIBE_MODEL`) using
  the server-side `GEMINI_API_KEY` — the key never ships in the
  client bundle, same as the token endpoint. Gemini is still the only
  voice: transcription is Gemini only, never another provider or an
  on-device model.
- **The transcript feeds the exact same `handleUserText` pipeline** as
  a Live transcript (or a typed message), so voice and text stay one
  conversation and every provider fact still comes from
  `assistant.ts` over `providers.json`. Transcripts from the fallback
  carry an internal `transcriptSource: 'fallback'` flag on the session
  message (debugging only — never rendered).
- **The reply is still spoken by the Gemini Live session**: the
  fallback opens the Live session at record start (speak-only —
  `enableCapture: false`, so it never tries the missing capture path
  and never reports 'unsupported'), and `speakSequence` reads the
  reply aloud over it through the plain `<audio>` player, as today.
  If the session is not connected yet when the reply is ready, the
  reply is text-only that once — the text is already on screen.
- **iOS mimeType handling:** `pickRecordingMimeType` tries
  `audio/mp4` first (what iOS Safari records — AAC in MP4), then
  `audio/webm;codecs=opus` / `audio/webm` (Chrome), then Ogg. Gemini's
  audio understanding accepts `audio/mp4` (verified against Google's
  supported-audio list, Dec 6), so no server-side transcode is needed.
  The server accepts mp4/m4a/webm/ogg/opus/wav/aac/mpeg/flac and
  rejects anything else with a clean 400; empty audio 400, oversize
  (>5 MB) 413, no server key 503 `voice_not_configured`, Google
  failure 502 — never a crash.
- **The "can't listen" note now only appears when NEITHER path works**
  (no Live streaming and no MediaRecorder): the engine exposes
  `voiceAvailable` (live OR fallback) and the landing's always-on line
  is gated on it, so iPhones with the fallback never see it. The
  primary Live path is untouched on Chrome/desktop — the fallback
  only engages where the primary is unavailable.
- **States and copy** (EN/ES in `i18n.ts`): recording reuses
  "Listening — tap to stop"; transcribing is the new `transcribing`
  mic state — "Got it — let me hear that back…" /
  "Entendido — déjame escuchar eso de nuevo…"; failure is
  "I couldn't catch that — tap Talk out loud and try again." /
  "No pude escucharte bien — toca Hablar en voz alta e inténtalo de
  nuevo." No emoji, no mic representation.
- **New files:** `src/lib/recordFallback.ts`
  (`pickVoicePath`, `recordFallbackSupported`, `pickRecordingMimeType`,
  `RecordFallback`, `transcribeRecording`) and
  `functions/api/transcribe.ts`. The engine (`useAssistantEngine.ts`)
  owns the flow: `onMicTap` branches on `voicePath`, the Live
  session's status changes are ignored while a fallback recording is
  in flight (its failures only ever mean text-only replies), and the
  mic returns to idle — not "listening" — after a fallback spoken
  reply, since nothing is listening until the next tap.

### 2. "Connecting…" can no longer hang forever

Found by the live check of the discoverability deploy: tapping Talk
changed the label to "Connecting…" and it STAYED there (~15 s, ~20 s,
~10 s in the dock), never reaching "Listening", never showing an error
or a "can't listen" note; it only reset when a typed message was sent.
Two causes, one in the network and one in the code:

- **The network half (evidence):** the token endpoint works from this
  VM (200, real token minted in ~1 s), but a real Live WebSocket opened
  from this VM with a fresh token fails immediately (close code 1006,
  ~2 s in — Node probe `/tmp/live-ws-probe.mjs`). HTTPS to Google
  works; wss does not get through this VM's egress. The cloud
  browser's connection instead hung without ever firing `open` or
  `error` — the same broken egress, different failure mode. So the
  stall is environmental in origin, not a Gemini outage.
- **The code half (the actual defect, fixed here):** `connect()` had
  NO timeout. The token fetch is bounded at 10 s, but the WebSocket
  open + setup handshake had no bound at all — and the 25 s speak
  watchdog does NOT cover connect (it only arms during speak turns in
  `pumpSpeak`). A handshake that never completes left the mic stuck on
  "Connecting…" with no retry state, and `onMicTap` ignores taps while
  `mic === 'connecting'`, so the visitor was stuck until they typed.
- **Fix:** `GeminiLiveVoice` now arms a 15 s connect timer
  (`CONNECT_TIMEOUT_MS`, injectable as `connectTimeoutMs` for tests)
  on every connect attempt. On timeout it closes the socket and
  reports 'unavailable' once — the engine maps that to mic idle plus
  the existing "voice connection dropped… tap Talk out loud to try
  again" note, i.e. a visible retry state. A timeout never loops
  reconnects (suppressed once, not scheduled), so a dead network
  surfaces in 15 s instead of looping invisibly. The timer is cleared
  on setupComplete, on socket error/close, and on disconnect. The
  watchdog was NOT weakened and the state is NOT hidden — a stuck
  connect is now a visible, retryable failure.

### Verification
- `npm run build` clean; `npm run test:voice` 301 passed, 0 failed
  (253 existing + 48 new; 1 older expectation updated — the version
  string). New: path selection (live/record/none), mimeType selection
  (mp4 first, webm fall-through, empty when unsupported), recorder
  start/stop + 30 s auto-stop + empty blob, transcribe client (success,
  source flag, language + mime sent, 503/400/500/no-transcript kinds),
  transcript-source flag on the session message, engine wiring
  (source-level), the new strings in both languages, the transcribe
  endpoint (405/503/400/413/502 + the Gemini call shape), and the
  connect timeout (hung handshake → unavailable + retry error, no
  reconnect loop, open-but-no-setupComplete → unavailable, early
  setupComplete clears the timer).
- `node scripts/contrast-check.mjs`: all pass (no new colours).
- `npm run preview`: home 200; built bundle contains
  `2026-12-06-mediarecorder-fallback` and `/api/transcribe`, and zero
  `AudioContext` / `AudioWorklet` / `speechSynthesis` /
  `SpeechRecognition`.
- `wrangler pages dev` locally: `GET /api/transcribe` → 405
  `method_not_allowed`; `POST` with no server key → 503
  `voice_not_configured` (the key check runs before the body is read,
  so the 400 empty/wrong-type paths are covered by the Node tests, not
  by the local server); the function executes and returns clean JSON
  errors, never a crash.
- Not verifiable from this VM: a REAL iPhone recording round-trip —
  tap Talk, speak, transcript feeds the conversation, reply spoken by
  the Live session — which needs the user's phone after deploy (and a
  real Live WebSocket, which this VM's egress blocks: the Node probe
  above fails fast with 1006, so no audible check is possible here).
  Also not verifiable here: whether the 15 s connect timeout is the
  right bound on a slow-but-working mobile network — it only fires
  when the handshake makes no progress at all.

## Unified conversation (2026-12-06)

Reviewed direction (council synthesis + critical reviewer verdict RETHINK,
mandatory fixes applied). One voice control, one conversation bar, transcript
+ cards as the page's spine. `VOICE_LOGIC_VERSION =
2026-12-06-unified-conversation`.

- ONE CONVERSATION BAR, one mount, owned by `src/App.tsx` — fixed to the
  viewport bottom on EVERY view (voice, landing, home, results, profile),
  present on first paint, never unmounting on navigation. Single centred
  bar, max-width 1120px (same as the conversation column), identical
  geometry on all views; phones full-width minus 12px margins. App root
  gets bottom padding from the measured bar height (ResizeObserver) + 24px
  so the Footer is never covered. Print CSS hides bar + sheet.
  Row A: presence pebble + "Care Guide" + last guide line (truncated) +
  chevron; tap toggles the sheet (directory views) or scrolls to the
  latest turn (voice view); unread dot + "New reply" when a reply lands
  while the sheet is closed on a directory view. Row B: [Talk 56px,
  min 200px desktop, accent-filled PRIMARY] [text input, flex] [Send,
  SECONDARY outline]; phones stack Talk full-width above input+Send; Talk
  first in reading/tab order; bar sits in the DOM before the footer.
  Row C: status line left (aria-live polite; spoken-off idle reads
  "Spoken replies off — I'll answer in writing"), spoken-replies toggle
  right ("I'll read replies out loud", On/Off, aria-pressed); mic-error
  notes replace the status text. Bar lifts with visualViewport above the
  keyboard (single App-level implementation). Focusing the input changes
  nothing else. Voice-unavailable: Talk renders white secondary,
  accent-dark text, #4A7FB8 border, disabled, still visible, with the
  noMicSupport note in Row C. Fallback recording status reads
  "Recording — tap to stop" (EN + ES).
  DELETED: all four old Talk render sites, the collapsed-vs-full composer
  split and expand-on-focus, both "Spoken replies" header toggles, the
  mic note's three homes, the "Back to Care Guide" bar.
- ENGINE LIFT: `useAssistantEngine` (+ its single GeminiLiveVoice session)
  lifted to App.tsx; VoiceGuide and directory views are pure renderers.
  Guardrails, all verified in the smoke tests: navigation stops speech
  AND cancels pending speech onDone side-effects (dialResult tel: /
  directionsResult window.open gated on a navigation generation);
  navigation cancels in-flight fallback recording + transcribe POST
  (AbortController + generation checks after every await); mic never
  sticks in transcribing/thinking on a new view; greeting fires ONLY on
  the voice view AND after providers load (never on ?view=landing, never
  before data loads); language-change re-greet never fires over directory
  views; speaking highlight is by NPI (`speakingCardNpi`), never an
  index; single focus owner (h1 on view change; bar input NEVER
  auto-focused on navigation, only on user tap; the engine's
  voice-unavailable input focus was removed so it cannot fight App's h1
  focus); soundOn persists for the visit; input draft persists (same bar,
  same mount — intended, not a leak); spoken-off is always visible
  (toggle state + idle status line); Start over (landing + sheet) fully
  resets the Live session, mic, interim and recording state; the 15 s
  connect timeout's retry state surfaces in Row C.
- PER-TURN STORE MODEL (explicit, in `src/lib/chatSession.ts`): the flat
  store (one messages[], one global results/shown/suggestions/active/
  lastMentionedIndex) could not represent per-turn cards. Now each turn
  is stored explicitly: `{ id, userMessageId, kind
  ('greeting'|'search'|'count'|'lookup'|'about'|'other'), searchRequest?,
  results?, notices?, shown, suggestions?, lastMentionedIndex?,
  highlightNpi?, highlightResult?, summary? }`; `ChatSession` is
  `{ messages, turns, step, pending, active, lastSpoken, greeted }`.
  messages[] remains the transcript source of truth; every message
  carries the `turnId` of the turn it belongs to
  (`pushSessionMessage` attaches to the latest turn and returns the
  message id). Ordinal resolution ("call the first one") runs against
  the LATEST turn's results only. `latestTurn()`, `createTurn(kind)`,
  `updateTurn(id, patch)`, `buildTurnSummary(count, label, zip, lang)`
  (EN `"3 Dental near 21044 — earlier search"`, no word "replaced").
  Restore appends a NEW turn and never mutates history. Turn
  continuation rule (engine `turnKindFor`): new turn for a new
  search/refinement/count/about/bare ZIP; the latest turn is reused for
  paging, "show them", lookups, call/directions, yes/no, navigation and
  language switch. Navigation replies are spoken AFTER navigating
  (engine persists at App level); pre-navigation speech is stopped by
  `cancelForNavigation`.
- TRANSCRIPT + CARDS ON THE PAGE (landing): one vertical flow, each turn
  a group — user bubble → guide bubble → that turn's cards → follow-up
  chips. The guide's intro bubble sits immediately above its cards; the
  detached results section below the transcript is gone. Order inside a
  results group: quiet count line → up to 3 cards → follow-ups → refine
  chips. Card being read aloud keeps `.speaking-now` (by NPI). Count
  stays a bubble + "Show them" chips; lookup highlights the referenced
  card (single standalone card only if the provider is not in the current
  results); site questions stay bubbles; empty results stay a bubble +
  "Look farther out" / "Try something else". Scroll to the new guide
  bubble BEFORE its cards enter (existing scrollIntoView, smooth unless
  reduced motion). REPLACE RULE: "next"/"show me a few more" appends to
  the SAME group (shown 3→6, count line updates). A new search/refinement
  replaces the active set in the NEW turn's group; the previous turn keeps
  its bubbles but its cards collapse to a one-line summary button
  ("3 dentists near 21044 — earlier search"); tapping a summary RE-RUNS
  that turn's search as a NEW turn. Only the latest turn ever shows full
  cards. Turns older than the latest two collapse behind an "Earlier in
  this conversation" disclosure. Count-only and site-question turns get no
  summary line (they have no cards).
- DIRECTORY VIEWS — BOTTOM-ANCHORED SHEET (reviewer replacement for the
  Guide Band: NO top band, NO "new answer" chip, NO auto-scroll of the
  directory): Row A toggles a sheet expanding UPWARD from the bar itself
  (the dock panel reborn as the bar's own expansion — same mount, same
  session, same Talk button). Latest turn only (latest user bubble, latest
  guide bubble, that turn's cards max 3, suggestion chips) + quiet "See
  the whole conversation" link (navigates to the voice view) + quiet
  Start over link. Collapses back to the bar. Never auto-opens; never
  scrolls the page; never pushes the directory down (overlays upward);
  directory stays usable, keeps its scroll position. If no conversation
  yet: greeting + location line + starter chips. Profile views: text-only
  (the profile IS the card); if the latest turn is a different search,
  the sheet shows its text plus a "Show these providers" action that
  navigates to results. `src/components/AssistantDock.tsx` DELETED (peek
  becomes Row A's preview; panel becomes the sheet). "See all in the
  directory" keeps its current mapping; the spoken confirmation is no
  longer cut off by navigation because the engine is App-level.
- MOTION (transitions only, zero keyframes — reviewer fixes applied): NO
  exit-before-enter. Replaced sets change in place: removed cards
  disappear instantly (no height animation). New cards enter opacity 0 +
  translateY(12px) → final, 280ms cubic-bezier(0.22, 1, 0.36, 1). Bubbles
  220ms ease, translateY(8px). NO stagger on repeat requests (stagger
  0/60/120ms capped at three ONLY on the first result set of the visit;
  later sets enter together). NEVER remount an unchanged NPI: keys are
  the NPI alone. Reduced-motion: CSS durations collapse to 0.01ms AND JS
  stagger timers collapse too (`src/lib/motion.ts`: `reducedMotion()`,
  `staggerDelayMs`, `enterDelayMs`). Interim transcript bubble gets
  opacity only, 140ms, no translate. Scroll to the new guide bubble
  before its cards enter.
- STAYS: hero photo + eyebrow + visible serif headline; greeting bubble;
  location line with inline ZIP change; all six starter chips;
  suggestion/follow-up/refine chips; count line; provider cards
  (Call/Directions/View profile); "See all in the directory"; category
  strip (landing, below the transcript); scope footnote (landing);
  Browse the full directory / Help / Start over (landing footer actions,
  plus Start over in the sheet); engine, session store (remodelled),
  assistant logic, Gemini Live + fallback + timeout; TalkButton
  component, its labels, its status line; design system; single polite
  live region (completed replies only); reduced-motion gating on scroll
  paths.
- Incidental fix found by the grep checks: `.map-pin .pin-num` used
  `font-weight: 700`, the only weight above 600 in the stylesheet —
  dropped to 600 (pre-existing, outside the redesign).
- Verification (2026-12-06): `npm run build` clean (tsc + Vite);
  `npm run test:voice` 355 passed, 0 failed (was 301; +54 new
  unified-conversation checks — bar geometry, single TalkButton mount,
  sheet, per-turn store behaviour incl. history-unmutated restore,
  motion stagger, engine guardrails, new i18n strings EN/ES);
  `node scripts/contrast-check.mjs` all pass (no new colours).
  Headless-browser verification added as
  `scripts/verify-unified.mjs` (real Chromium over CDP, drives the
  preview server): 32/32 pass — exactly one Talk button on voice,
  results, profile and classic landing views; greeting + all six starter
  chips on first paint; transcript card after a typed message; cards
  replace, not duplicate, on a new request (old turn → summary button,
  wording drops "replaced"); summary restore appends a NEW turn; sheet
  opens/closes from Row A, shows the latest turn's cards (max 3), never
  auto-opens, no second Talk mount while open; profile sheet is text-only
  with "Show these providers"; no greeting fires on ?view=landing.
  Screenshots (desktop 1280 + phone 390, voice view and phone results
  sheet) inspected: single bar, Talk stacked full-width on phones, sheet
  expanding upward over the directory. `npm run preview`: home 200;
  served JS bundle hash matches the fresh dist build and contains
  `2026-12-06-unified-conversation`. Greps: zero Web Audio terms
  (AudioContext/AudioWorklet/ScriptProcessorNode/AnalyserNode/
  speechSynthesis/SpeechRecognition) in src, functions and the built
  bundle — the four source hits are comments in geminiLive.ts /
  recordFallback.ts stating those APIs are NOT used; zero emoji/dingbats;
  zero `@keyframes`; "microphone" only in the micDenied permission copy
  in i18n.ts; zero font weights above 600 after the pin fix.
- Not verifiable from this VM: live-browser visual proof on a REAL phone
  viewport (headless 390px emulation is not a phone) and the real iPhone
  recording round-trip — tap Talk, speak, transcript feeds the
  conversation, reply spoken by the Live session — which needs the user's
  phone after deploy (and a real Live WebSocket, which this VM's egress
  blocks). Also not verified live: the visualViewport keyboard lift on a
  real phone keyboard, and the Talk tap → Live connect path end to end.

## Unified fixes (2026-12-06)
Two defects found by live checks of the unified conversation, both
reproduced in headless Chromium (scripts/verify-unified.mjs) before
fixing. No design change: one Talk control in the bottom bar,
transcript spine, upward sheet — only the two broken behaviours.

- DEFECT 1 — the sheet did not expand on the landing/voice view.
  Root cause: ConversationBar deliberately gated the sheet off the
  voice view — Row A scrolled to the latest turn instead of toggling,
  the sheet only rendered when `!isVoiceView`, and an effect
  force-closed it on entering the voice view. The transcript IS the
  page there, so the sheet looked redundant — but the top row is the
  one visible control, and tapping it did nothing. Fix: Row A toggles
  the sheet on EVERY view; the sheet renders whenever open; the
  force-close effect is replaced by closing the sheet on any view
  change (a transient overlay dismisses on navigation, which also
  keeps the existing verify flow's "closed on arrival" expectations).
  Chevron direction and aria-expanded now follow `sheetOpen` on all
  views. The sheet on the voice view shows the latest turn and its
  cards, exactly as on directory views.
- DEFECT 2 — older turns never collapsed into a summary. Root cause
  (two parts): (a) "show them" after a count CONTINUED the count turn
  (turnKindFor returned null for showResults), so a count -> show ->
  directions conversation was a single content turn plus the greeting
  — the latest two — and the "older than latest two" disclosure
  (`turns.slice(0, -2)`) could never be non-empty; (b) the count turn
  never got a summary (only loadResults sets summaries), so even as a
  non-latest turn it would show no summary button. Fix: "show them"
  starts a NEW 'search' turn when the current turn has no results yet
  and a search is actually ready (showResultsNewTurn in
  handleUserText; the tapped chip in onSuggestion does the same, so
  typed and tapped agree — otherwise it continues the turn as
  before); and the count branch now sets an accurate summary on the
  count turn when the count is positive
  (`buildTurnSummary(total, label, effectiveZip, lang)` — real count,
  real label, real ZIP from the same count, never invented). After
  count -> show -> directions the turns are [greeting, count, show]:
  the disclosure "Earlier in this conversation" appears (with the
  greeting inside) and the count turn shows "2 Dental near 21044 —
  earlier search", which restores as a NEW turn via its stored
  searchRequest. Docs in chatSession.ts / turnKindFor updated to the
  new rule. No change to the windowing itself (latest two turns stay
  visible; the greeting still occupies a slot — it is what makes the
  disclosure appear in this flow) and no change to paging, lookups,
  call/directions, or ordinal resolution, which still continue the
  turn on screen.
- Tests: scripts/smoke-voice.mjs gains 7 failing-first source checks
  (Row A toggles on every view, sheet renders whenever open, no
  force-close on voice entry, aria-expanded on every view,
  showResultsNewTurn, count-turn summary, tapped/typed agreement)
  plus a store-level contract for the three-request turn sequence;
  scripts/verify-unified.mjs gains a fresh-session browser section
  (sheet opens/closes from Row A on the voice view; count -> show ->
  directions yields the disclosure + the accurate "2 Dental near
  21044" summary + restore appends a new turn).
- Not verifiable from this VM: live-browser visual proof on a REAL
  phone viewport and the real iPhone recording round-trip.
