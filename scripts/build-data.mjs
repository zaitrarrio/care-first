// Build script: reads the flat CareFirst QHP Howard-County rows and writes a
// compact client-side dataset to public/providers.json.
//
// Source: ~/workspace/goals/howard-county-care-directory/hidden_files/
//   carefirst-test-2026-11-19/carefirst-qhp-howard-flat.json
//   7,298 deduped rows, 5,641 NPIs, last_updated_on 2026-09-22.
//   QHP individual-market data only — the app must say so honestly.
//
// Rules:
// - Group rows by NPI into providers with locations[].
// - Clean languages: split on ';' and ',', dedupe case-insensitively, Title Case.
// - Drop plan_ids to a compact planCount + planYears list (HIOS IDs are huge).
// - Keep original display_name / address strings in the data; Title Case is
//   applied at display time (see src/lib/format.ts) so nothing is lost.
// - Enrichments (live-capture details for 2 profiles) live in
//   src/data/enrichments.json and are merged at runtime, NOT baked into
//   providers.json, so provenance stays visible.
import { readFileSync, writeFileSync, statSync } from 'node:fs';

const SRC = '/home/hatch/workspace/goals/howard-county-care-directory/hidden_files/carefirst-test-2026-11-19/carefirst-qhp-howard-flat.json';
const OUT = new URL('../public/providers.json', import.meta.url);

const rows = JSON.parse(readFileSync(SRC, 'utf8'));
console.log(`read ${rows.length} rows`);

function splitList(s) {
  if (!s) return [];
  return s.split(';').flatMap((p) => p.split(',')).map((x) => x.trim()).filter(Boolean);
}

function cleanLanguages(s) {
  const seen = new Map();
  for (const lang of splitList(s)) {
    const key = lang.toLowerCase();
    if (!seen.has(key)) seen.set(key, lang);
  }
  // Title Case each language for display; keep the canonical-cased original.
  return [...seen.values()].map((l) => l.charAt(0).toUpperCase() + l.slice(1).toLowerCase());
}

const byNpi = new Map();
for (const r of rows) {
  const npi = String(r.npi || '').trim();
  if (!npi) continue;
  let p = byNpi.get(npi);
  if (!p) {
    p = {
      npi,
      name: r.display_name,
      type: r.type, // INDIVIDUAL | GROUP | FACILITY
      gender: r.gender || null,
      languages: cleanLanguages(r.languages),
      accepting: r.accepting || null,
      specialties: new Set(),
      planCount: 0,
      planYears: new Set(),
      locations: [],
      _locKeys: new Set(),
    };
    byNpi.set(npi, p);
  }
  for (const s of splitList(r.specialty)) p.specialties.add(s);
  const plans = splitList(r.plan_ids);
  if (plans.length > p.planCount) p.planCount = plans.length;
  for (const y of splitList(r.plan_years)) p.planYears.add(y);
  // Prefer the most informative accepting value: 'accepting' beats
  // 'accepting in some locations' beats 'not accepting' beats null.
  const rank = { accepting: 3, 'accepting in some locations': 2, 'not accepting': 1 };
  if ((rank[r.accepting] || 0) > (rank[p.accepting] || 0)) p.accepting = r.accepting;
  // Language union across locations.
  for (const l of cleanLanguages(r.languages)) {
    if (!p.languages.includes(l)) p.languages.push(l);
  }
  const locKey = [r.address, r.address_2, r.city, r.zip, r.phone].join('|');
  if (!p._locKeys.has(locKey)) {
    p._locKeys.add(locKey);
    p.locations.push({
      address: r.address,
      address2: r.address_2 || '',
      city: r.city,
      state: r.state,
      zip: r.zip,
      phone: r.phone || '',
      specialty: r.specialty || '',
      facilityType: r.facility_type || '',
      accepting: r.accepting || null,
    });
  }
}

const providers = [...byNpi.values()]
  .map((p) => ({
    npi: p.npi,
    name: p.name,
    type: p.type,
    gender: p.gender,
    languages: p.languages,
    accepting: p.accepting,
    specialties: [...p.specialties].sort(),
    planCount: p.planCount,
    planYears: [...p.planYears].sort(),
    locations: p.locations,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

const out = {
  meta: {
    source: 'CareFirst QHP machine-readable provider files (individual market), Howard County ZIPs',
    lastUpdatedOn: '2026-09-22',
    builtFrom: 'carefirst-qhp-howard-flat.json',
    rows: rows.length,
    providers: providers.length,
    note: 'QHP individual-market data only. No in-network status, ratings, credentials, telehealth, office-hours, ADA, or board-certification data in source.',
  },
  providers,
};

writeFileSync(OUT, JSON.stringify(out));
const kb = Math.round(statSync(OUT).size / 1024);
console.log(`wrote public/providers.json: ${providers.length} providers, ${kb} KB`);
const locs = providers.reduce((n, p) => n + p.locations.length, 0);
console.log(`total locations: ${locs}`);
