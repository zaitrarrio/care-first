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
