# CareFirst Provider Directory — Unofficial Clone

A demonstration recreation of the CareFirst "Find Care" provider-directory **guest
flow** (landing → Continue Without Signing In → directory home → search results →
provider profiles), built from a live walk-through captured on Dec 4, 2026.

> **Unofficial clone — not affiliated with CareFirst or Zelis.** This is a demo
> built for illustration. It is not operated by, endorsed by, or connected to
> CareFirst BlueCross BlueShield, and it does not provide in-network status or
> member services. All marketing and disclaimer copy is paraphrased; only short
> functional UI labels (button names, filter names, section headings) are kept
> as captured. No CareFirst/Zelis logo files or artwork are used.

## Data source and scope limits

- **Source:** CareFirst Qualified Health Plan (individual-market) machine-readable
  provider files, filtered to Howard County ZIP codes. Provider data last
  updated **2026-09-22**.
- **Coverage:** 7,298 rows → **5,641 providers (NPIs)** with 7,298 locations across
  18 ZIP codes (20723, 20759, 20777, 20794, 21029, 21036, 21042, 21043, 21044,
  21045, 21046, 21075, 21104, 21163, 21737, 21738, 21784, 21797).
- **QHP individual-market data only.** It does not include every CareFirst network
  or plan, and guest visitors do not see in-network status — the app says so
  wherever that matters.
- **Not in the source data, so never invented:** ratings, credentials, education,
  telehealth availability, office hours, board certification, disability access,
  hospital affiliations, and medical groups. Where the UI offers those filters or
  sections, the app says "Not Available" or explains that the dataset does not
  include them, instead of fabricating values.
- **Two profiles are enriched** from the Dec 4, 2026 live capture (Tin M Oo MD,
  NPI 1184612889; Dushyant Viswanathan MD, NPI 1285897421) — see
  `src/data/enrichments.json`. Every enriched field carries
  `"source": "live capture 2026-12-04"` and is labelled with that provenance in
  the UI. Nothing else is enriched.
- **Distances** are haversine estimates between ZIP-code centroids
  (`src/data/zip-centroids.json`, fetched once from zippopotam.us) and the
  provider's ZIP, shown as "(est. X miles away)".

## How to run

```bash
npm install
npm run dev      # local dev server (Vite)
npm run build    # production build -> dist/
npm run preview  # serve the production build
```

## Regenerating the dataset

```bash
node scripts/build-data.mjs        # reads the flat QHP JSON, writes public/providers.json
node scripts/fetch-zip-centroids.mjs  # re-fetches ZIP centroids from zippopotam.us
```

`scripts/build-data.mjs` groups rows by NPI, cleans the noisy `languages` field
(dedupe, case-insensitive), drops the bulky HIOS `plan_ids` to a compact plan
count + plan-year list, and writes `public/providers.json` (~2.8 MB).

## Guest flow (as recreated)

1. **Landing** (`/findcare/` equivalent): "Find Care", Log In to Find Care
   (shows a notice — sign-in is not part of this clone), Continue Without Signing
   In, Need Help?, third-party-site note.
2. **Directory home:** time-based greeting, network selector (40 entries, default
   All Plans), location picker (18 Howard County ZIPs, default Columbia 21044),
   unified search with autocomplete over names, facilities, and specialties,
   Common Searches, six browse-category cards with their modals, CloseKnit
   virtual-care cards, login prompt, Helpful Links.
3. **Results:** header, guest in-network note, Share (copies URL), List/Map
   toggle, quick filters + full All Filters panel, sort (Best Match / Distance /
   A-Z / Z-A), distance (5/10/25/50/100/Any, default 10), 10 results per page
   with page jump, CSV download for result sets under 1,000.
4. **Profiles** (`?view=profile&npi=…`): all locations for the NPI, accordion
   sections (Highlights, Specialties & Expertise, Locations & Hours with ADA
   "No/Unknown", Affiliations & Privileges, Credentials, Awards, Ratings &
   Reviews only when a rating exists, More About, Plans Accepted).
5. **Map view:** Leaflet + OpenStreetMap, up to 500 markers placed at provider
   ZIP centroids, list alongside.

## Stack

Vite + React 19 + TypeScript, plain CSS, no backend. All search runs client-side
over `public/providers.json`. Routing is state + query string (mirroring the real
site's URL params: network, zip, radius, sort, page, search_view).
