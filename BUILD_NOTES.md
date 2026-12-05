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
