// Core data model, category definitions, and client-side search/filter logic.
import centroidsJson from '../data/zip-centroids.json';
import enrichmentsJson from '../data/enrichments.json';
import { haversineMiles } from './format';

export interface Location {
  address: string;
  address2: string;
  city: string;
  state: string;
  zip: string;
  phone: string;
  specialty: string;
  facilityType: string;
  accepting: string | null;
}

export interface Provider {
  npi: string;
  name: string;
  type: 'INDIVIDUAL' | 'GROUP' | 'FACILITY' | string;
  gender: string | null;
  languages: string[];
  accepting: string | null;
  specialties: string[];
  planCount: number;
  planYears: string[];
  locations: Location[];
}

export interface Enrichment {
  npi: string;
  source: string;
  sourceNote?: string;
  virtual?: boolean;
  virtualOnly?: boolean;
  medicalGroup?: string;
  admittingPrivileges?: string[];
  officeLanguages?: string[];
  education?: { school: string; type: string; year: number }[];
  educationCompleted?: number;
  awards?: number;
  rating?: { average: number; count: number; recommendPercent: number };
  extraLocations?: { name: string; address: string; address2: string; city: string; state: string; zip: string; phone: string; virtualOnly?: boolean }[];
  locationCountNote?: string;
}

export const ENRICHMENTS: Record<string, Enrichment> = enrichmentsJson as Record<string, Enrichment>;

export type ZipCentroids = Record<string, { lat: number; lng: number; city: string }>;
export const ZIP_CENTROIDS: ZipCentroids = centroidsJson as ZipCentroids;

export const DATASET_ZIPS = Object.keys(ZIP_CENTROIDS).sort();
export const DEFAULT_ZIP = '21044';
export const DEFAULT_GEO = { lat: 39.214717, lng: -76.855986 }; // Columbia MD 21044 (live capture)
export const DATA_LAST_UPDATED = '2026-09-22';

// --- Network list (40 entries, order as captured from the live directory) ---
export const NETWORKS = [
  'All Plans', 'Aetna PPO', 'Aetna Indemnity', 'Aetna Network',
  'BlueChoice Advantage Network', 'BlueChoice HMO Network', 'BlueChoice PPO Network',
  'BlueCard Network', 'BlueChoice Advantage Local Network', 'BlueChoice Advantage Regional Network',
  'BluePreferred PPO Network', 'BlueCross BlueShield Preferred PPO Network', 'BlueCross BlueShield Network',
  'BlueChoice Opt-Out Plus Open Access Network', 'BlueChoice Opt-Out Plus Open Access Network',
  'CareFirst BlueChoice Advantage Open Access Network', 'CareFirst BlueChoice HMO Open Access Network',
  'CareFirst BlueChoice PPO Open Access Network', 'CareFirst BlueCross BlueShield Advantage Open Access Network',
  'CareFirst BlueCross BlueShield PPO Open Access Network', 'CareFirst BlueCross BlueShield Open Access Network',
  'CareFirst Dental Network', 'CareFirst Medicare Advantage HMO Network', 'CareFirst Medicare Advantage PPO Network',
  'CareFirst Medicaid MCO Network', 'CareFirst National Network', 'CareFirst Advantage Classic HMO Network',
  'CareFirst Advantage HMO Network', 'CareFirst Advantage PPO Network',
  'CareFirst BlueCross BlueShield Advantage HMO Network', 'CareFirst BlueCross BlueShield Advantage PPO Network',
  'CareFirst BlueCross BlueShield Medicare Advantage HMO Network', 'CareFirst BlueCross BlueShield Medicare Advantage PPO Network',
  'CareFirst BlueCross BlueShield Medicare Advantage PPO Open Access Network',
  'CareFirst BlueCross BlueShield Medicare Advantage Open Access Network',
  'CareFirst Community Health Plan of Maryland Network',
  'CareFirst Group Hospitalization and Medical Services, Inc. Network',
  'CareFirst Regional Network', 'CareFirst National Capital Area Network', 'CareFirst Regional PPO Network',
];

// --- Specialty helpers ---
export function splitSpecialties(s: string): string[] {
  return s.split(';').map((x) => x.trim()).filter(Boolean);
}

/** Primary-care specialties (single-specialty values from the dataset). */
export const PCP_SPECIALTIES = new Set([
  'INTERNAL MEDICINE', 'FAMILY PRACTICE', 'PEDIATRICS',
  'NURSE PRACTITIONER - FAMILY', 'NURSE PRACTITIONER - PEDIATRICS',
  'NURSE PRACTITIONER - ADULT HEALTH', 'NURSE PRACTITIONER - PRIMARY CARE',
  'NURSE PRACTITIONER - GERONTOLOGY', 'GENERAL PRACTICE',
]);

export function isPCP(p: Provider): boolean {
  return p.specialties.some((s) => splitSpecialties(s).some((part) => PCP_SPECIALTIES.has(part)));
}

export function isVirtual(p: Provider): boolean {
  const e = ENRICHMENTS[p.npi];
  if (e?.virtual || e?.virtualOnly) return true;
  // CloseKnit group rows are the virtual-first provider in this dataset.
  return /CLOSEKNIT/i.test(p.name);
}

export function primarySpecialty(p: Provider): string {
  return p.specialties[0] || '';
}

/** One-line descriptions for common specialties (autocomplete). */
export const SPECIALTY_DESCRIPTIONS: Record<string, string> = {
  'INTERNAL MEDICINE': 'Doctors who care for adults, preventing and treating a wide range of illnesses.',
  'FAMILY PRACTICE': 'Doctors who care for patients of all ages, from children to older adults.',
  'PEDIATRICS': 'Doctors who care for infants, children, and adolescents.',
  'CARDIOVASCULAR DISEASE': 'Heart and blood-vessel problems, including hypertension and heart disease.',
  'DERMATOLOGY': 'Skin, hair, and nail conditions, including rashes, acne, and skin cancer screening.',
  'GASTROENTEROLOGY': 'Digestive system disorders, including the stomach, intestines, and liver.',
  'OB-GYNECOLOGY': "Women's health, pregnancy care, and reproductive health.",
  'ORTHOPEDIC SURGERY': 'Bones, joints, muscles, and sports injuries, including surgery.',
  'PSYCHIATRY': 'Mental health diagnosis and treatment, including medication management.',
  'PSYCHOLOGIST': 'Therapy and psychological testing for mental health and behavior.',
  'PSYCHIATRIC SOCIAL WORKER': 'Counseling and support for mental health, family, and life challenges.',
  'LICENSED PROFESSIONAL COUNSELOR': 'Counseling for mental health, relationships, and life stress.',
  'BEHAVIOR ANALYST': 'Behavior therapy, often for autism and developmental conditions.',
  'NURSE PRACTITIONER - PSYCHIATRIC/MENTAL HEALTH': 'Advanced practice nurses who diagnose and treat mental health conditions.',
  'NURSE PRACTITIONER - FAMILY': 'Nurse practitioners who provide primary care for the whole family.',
  'PHYSICAL THERAPIST': 'Rehabilitation to restore movement, strength, and function after injury or illness.',
  'OPHTHALMOLOGY': 'Eye doctors who diagnose and treat eye disease and perform eye surgery.',
  'OPTOMETRIST': 'Eye exams, vision testing, glasses, and contact lens care.',
  'NEUROLOGY': 'Disorders of the brain, spinal cord, and nervous system.',
  'ONCOLOGY': 'Diagnosis and treatment of cancer.',
  'ENDOCRINOLOGY': 'Hormone disorders, including diabetes and thyroid disease.',
  'NEPHROLOGY': 'Kidney disease and related conditions.',
  'PULMONARY DISEASES': 'Lung and breathing disorders, including asthma and COPD.',
  'RHEUMATOLOGY': 'Arthritis and autoimmune conditions affecting joints and connective tissue.',
  'UROLOGY': 'Urinary tract and male reproductive health.',
  'ALLERGY IMMUNOLOGY': 'Allergies, asthma, and immune system disorders.',
  'EMERGENCY MEDICINE': 'Doctors who treat urgent and emergency conditions.',
  'ANESTHESIOLOGY': 'Doctors who provide anesthesia and pain management for procedures.',
  'RADIOLOGY': 'Medical imaging, including X-rays, CT, and MRI.',
  'GENERAL SURGERY': 'Surgical treatment of a wide range of conditions.',
  'PODIATRY': 'Foot and ankle care.',
  'CHIROPRACTOR': 'Spinal adjustment and musculoskeletal care.',
  'NURSE MIDWIFE': 'Pregnancy, childbirth, and women’s health care.',
  'PHYSICAL MEDICINE AND REHABILITATION': 'Rehabilitation after injury, illness, or disability.',
  'INFECTIOUS DISEASES': 'Diagnosis and treatment of infections.',
  'HEMATOLOGY': 'Blood disorders and blood cancers.',
  'GERIATRICS': 'Health care focused on older adults.',
  'SLEEP STUDY CENTER': 'Evaluation of sleep disorders.',
  'AUDIOLOGIST': 'Hearing testing and hearing-aid care.',
  'NUTRITIONIST': 'Nutrition counseling and diet planning.',
  'REGISTERED DIETICIAN': 'Medical nutrition therapy and dietary planning.',
  'SPEECH THERAPIST': 'Speech, language, and swallowing therapy.',
  'OCCUPATIONAL THERAPIST': 'Therapy to restore daily living and work skills.',
};

// --- Category definitions (browse cards + modals) ---
export type Matcher = (p: Provider) => boolean;
export interface CategoryItem { label: string; match: Matcher; }
export interface BrowseCategory { id: string; title: string; description: string; mode: 'modal' | 'direct'; items?: CategoryItem[]; directMatch?: Matcher; }

const specContains = (needle: string): Matcher => (p) =>
  p.specialties.some((s) => splitSpecialties(s).some((part) => part.includes(needle)));
const specExact = (...names: string[]): Matcher => (p) =>
  p.specialties.some((s) => splitSpecialties(s).some((part) => names.includes(part)));

const BH_MATCH = specExact(
  'BEHAVIOR ANALYST', 'PSYCHIATRIC SOCIAL WORKER', 'LICENSED PROFESSIONAL COUNSELOR',
  'PSYCHIATRY', 'PSYCHOLOGIST', 'NURSE PRACTITIONER - PSYCHIATRIC/MENTAL HEALTH',
  'CHILD PSYCHIATRY', 'GERIATRIC PSYCHIATRY', 'PSYCHIATRY & NEUROLOGY',
  'NURSE PRACTITIONER - PSYCHIATRIC/MENTAL HEALTH; PSYCHIATRIC NURSE',
);

export const BROWSE_CATEGORIES: BrowseCategory[] = [
  {
    id: 'primary-care', title: 'Primary Care', description: 'Find a doctor for everyday care, checkups, and ongoing health needs.',
    mode: 'modal',
    items: [
      { label: 'All Primary Care', match: isPCP },
      { label: 'Family Medicine', match: specExact('FAMILY PRACTICE') },
      { label: 'Internal Medicine', match: specExact('INTERNAL MEDICINE') },
      { label: 'Pediatrics', match: specExact('PEDIATRICS') },
      { label: 'Pediatric Nurse Practitioner', match: specExact('NURSE PRACTITIONER - PEDIATRICS') },
      { label: 'Family Nurse Practitioner', match: specExact('NURSE PRACTITIONER - FAMILY') },
      { label: 'Adult Nurse Practitioner', match: specExact('NURSE PRACTITIONER - ADULT HEALTH') },
      { label: 'Advanced Practice Registered Nurse', match: specExact('LICENSED NURSE PRACTITIONER') },
      { label: 'Adolescent Medicine', match: specContains('ADOLESCENT') },
      { label: 'Primary Care — Other', match: (p) => isPCP(p) && !specExact('FAMILY PRACTICE', 'INTERNAL MEDICINE', 'PEDIATRICS', 'NURSE PRACTITIONER - PEDIATRICS', 'NURSE PRACTITIONER - FAMILY', 'NURSE PRACTITIONER - ADULT HEALTH', 'LICENSED NURSE PRACTITIONER')(p) },
    ],
  },
  {
    id: 'medical-specialties', title: 'Medical Specialties', description: 'Find specialists, hospitals, and other medical services.',
    mode: 'modal',
    items: [
      { label: 'Behavioral/Mental Health', match: BH_MATCH },
      { label: 'Hospitals', match: (p) => p.type === 'FACILITY' },
      { label: 'OBGYN/Maternity', match: specContains('OB-GYNECOLOGY') },
      { label: 'Specialist', match: (p) => !isPCP(p) && p.type === 'INDIVIDUAL' },
      { label: 'Urgent Care Center', match: (p) => specContains('URGENT CARE')(p) || specContains('CONVENIENCE CARE')(p) },
      { label: 'Other Facilities', match: (p) => p.type === 'FACILITY' || p.type === 'GROUP' },
      { label: 'Other Medical Providers', match: (p) => p.type !== 'INDIVIDUAL' },
      { label: 'All Specialties (A-Z)', match: () => true },
    ],
  },
  {
    id: 'urgent-care', title: 'Urgent Care Center', description: 'Walk-in care for illnesses and injuries that need attention today.',
    mode: 'direct',
    directMatch: (p) => specContains('URGENT CARE')(p) || specContains('CONVENIENCE CARE')(p),
  },
  {
    id: 'dental', title: 'Dental', description: 'Find dentists and dental specialists for routine and specialty care.',
    mode: 'modal',
    items: [
      { label: 'All Dental', match: specContains('DENTIST') },
      { label: 'General Dentist', match: specContains('GENERAL DENTIST') },
      { label: 'Oral Surgeon', match: specContains('ORAL SURGERY') },
      { label: 'Orthodontist', match: specContains('ORTHODONT') },
      { label: 'Endodontist', match: specContains('ENDODONT') },
      { label: 'Pediatric Dentist', match: specContains('PEDIATRIC DENTIST') },
      { label: 'Periodontist', match: specContains('PERIODONT') },
      { label: 'Prosthodontist', match: specContains('PROSTHODONT') },
      { label: 'All Dental Specialties (A-Z)', match: specContains('DENTIST') },
    ],
  },
  {
    id: 'vision', title: 'Vision', description: 'Find eye doctors, vision exams, and eye care centers.',
    mode: 'modal',
    items: [
      { label: 'All Vision Care', match: specExact('OPHTHALMOLOGY', 'OPTOMETRIST') },
      { label: 'Eye Care', match: specExact('OPHTHALMOLOGY', 'OPTOMETRIST') },
      { label: 'Optometrists', match: specExact('OPTOMETRIST') },
      { label: 'Ophthalmologists', match: specExact('OPHTHALMOLOGY') },
      { label: 'Vision Center', match: specContains('VISION CENTER') },
      { label: 'All Vision Care (A-Z)', match: specExact('OPHTHALMOLOGY', 'OPTOMETRIST') },
    ],
  },
  {
    id: 'retail-pharmacy', title: 'Retail Pharmacy', description: 'Find pharmacies to fill prescriptions near you.',
    mode: 'direct',
    directMatch: specContains('PHARMACY'),
  },
];

export const COMMON_SEARCHES = {
  behavioralHealth: [
    { label: 'Psychiatrist', match: specExact('PSYCHIATRY') },
    { label: 'Psychologist', match: specExact('PSYCHOLOGIST') },
    { label: 'Social Worker', match: specExact('PSYCHIATRIC SOCIAL WORKER') },
    { label: 'Licensed Professional Counselor', match: specExact('LICENSED PROFESSIONAL COUNSELOR') },
    { label: 'Child and Adolescent Psychiatrists', match: specExact('CHILD PSYCHIATRY') },
  ],
  specialist: [
    { label: 'Dermatologist', match: specExact('DERMATOLOGY') },
    { label: 'Orthopedic Surgery', match: specExact('ORTHOPEDIC SURGERY') },
    { label: 'Obstetrics & Gynecology', match: specExact('OB-GYNECOLOGY') },
    { label: 'Gastroenterologist', match: specExact('GASTROENTEROLOGY') },
    { label: 'Cardiologist', match: specExact('CARDIOVASCULAR DISEASE') },
  ],
};

// --- Search / filter ---
export interface SearchFilters {
  query: string; // free text (name / specialty / facility)
  specialty: string[]; // exact specialty values
  peopleOrPlaces: 'all' | 'people' | 'places';
  accepting: boolean;
  gender: '' | 'Female' | 'Male';
  pcpOnly: boolean;
  telehealth: boolean;
  language: string;
  officeHours: 'all' | 'evening' | 'weekend';
  hospitalAffiliation: string;
  medicalGroup: string;
  providerName: string;
  locationName: string;
  boardCertified: boolean;
  providerType: '' | 'INDIVIDUAL' | 'GROUP' | 'FACILITY';
  disabilityAccess: string[];
  facilityType: string;
  radius: number | null; // miles; null = Any Distance
  sort: 'best' | 'distance' | 'az' | 'za';
  categoryMatch?: Matcher | null;
  categoryLabel?: string;
}

export const DEFAULT_FILTERS: SearchFilters = {
  query: '', specialty: [], peopleOrPlaces: 'all', accepting: false, gender: '',
  pcpOnly: false, telehealth: false, language: '', officeHours: 'all',
  hospitalAffiliation: '', medicalGroup: '', providerName: '', locationName: '',
  boardCertified: false, providerType: '', disabilityAccess: [], facilityType: '',
  radius: 10, sort: 'best', categoryMatch: null, categoryLabel: '',
};

export interface ScoredProvider { provider: Provider; distance: number | null; nearest: Location; }

export function distanceToProvider(p: Provider, geo: { lat: number; lng: number }): { distance: number | null; nearest: Location } {
  let best: number | null = null;
  let nearest = p.locations[0];
  for (const loc of p.locations) {
    const c = ZIP_CENTROIDS[loc.zip];
    if (!c) continue;
    const d = haversineMiles(geo, c);
    if (best === null || d < best) { best = d; nearest = loc; }
  }
  return { distance: best, nearest };
}

export function applyFilters(providers: Provider[], f: SearchFilters, geo: { lat: number; lng: number }): { results: ScoredProvider[]; notices: string[] } {
  const notices: string[] = [];
  const q = f.query.trim().toLowerCase();
  const out: ScoredProvider[] = [];
  for (const p of providers) {
    if (f.categoryMatch && !f.categoryMatch(p)) continue;
    if (f.peopleOrPlaces === 'people' && p.type !== 'INDIVIDUAL') continue;
    if (f.peopleOrPlaces === 'places' && p.type === 'INDIVIDUAL') continue;
    if (f.accepting && !(p.accepting === 'accepting' || p.accepting === 'accepting in some locations')) continue;
    if (f.gender && p.gender !== f.gender) continue;
    if (f.pcpOnly && !isPCP(p)) continue;
    if (f.providerType && p.type !== f.providerType) continue;
    if (f.language && !p.languages.some((l) => l.toLowerCase() === f.language.toLowerCase())) continue;
    if (f.specialty.length > 0 && !f.specialty.some((s) => p.specialties.some((ps) => splitSpecialties(ps).includes(s)))) continue;
    if (f.providerName && !p.name.toLowerCase().includes(f.providerName.trim().toLowerCase())) continue;
    if (f.locationName && !p.locations.some((l) => (l.facilityType + ' ' + l.address + ' ' + l.city).toLowerCase().includes(f.locationName.trim().toLowerCase()))) continue;
    if (f.facilityType && !p.locations.some((l) => l.facilityType === f.facilityType)) continue;
    if (f.hospitalAffiliation) {
      const e = ENRICHMENTS[p.npi];
      if (!e?.admittingPrivileges?.includes(f.hospitalAffiliation)) continue;
    }
    if (f.medicalGroup) {
      const e = ENRICHMENTS[p.npi];
      const isGroup = (p.type === 'GROUP' || p.type === 'FACILITY') && p.name.toUpperCase().includes(f.medicalGroup.toUpperCase());
      const enriched = e?.medicalGroup?.toUpperCase().includes(f.medicalGroup.toUpperCase());
      if (!isGroup && !enriched) continue;
    }
    if (q) {
      const e = ENRICHMENTS[p.npi];
      const enrichedText = e
        ? [e.medicalGroup || '', ...(e.extraLocations ?? []).map((l) => l.name), ...(e.admittingPrivileges ?? [])].join(' ')
        : '';
      const hay = (p.name + ' ' + p.specialties.join(' ') + ' ' + p.locations.map((l) => l.facilityType + ' ' + l.city).join(' ') + ' ' + enrichedText).toLowerCase();
      if (!hay.includes(q)) continue;
    }
    const { distance, nearest } = distanceToProvider(p, geo);
    if (f.radius !== null && (distance === null || distance > f.radius)) continue;
    out.push({ provider: p, distance, nearest });
  }
  // Filters with no underlying data: honest notices, no silent filtering.
  if (f.telehealth) notices.push('Telehealth availability is not included in this dataset, so results are not filtered by telehealth. Providers marked Virtual Provider offer virtual-first care (CloseKnit).');
  if (f.officeHours !== 'all') notices.push('Office hours are not included in this dataset, so results are not filtered by hours.');
  if (f.boardCertified) notices.push('Board certification is not included in this dataset, so results are not filtered by certification.');
  if (f.disabilityAccess.length > 0) notices.push('Disability access details are not included in this dataset, so results are not filtered by access features.');
  const sorted = [...out];
  if (f.sort === 'distance') sorted.sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9));
  else if (f.sort === 'az') sorted.sort((a, b) => a.provider.name.localeCompare(b.provider.name));
  else if (f.sort === 'za') sorted.sort((a, b) => b.provider.name.localeCompare(a.provider.name));
  else sorted.sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9) || a.provider.name.localeCompare(b.provider.name));
  return { results: sorted, notices };
}

export function allSpecialties(providers: Provider[]): string[] {
  const s = new Set<string>();
  providers.forEach((p) => p.specialties.forEach((sp) => splitSpecialties(sp).forEach((x) => s.add(x))));
  return [...s].sort();
}

export function allLanguages(providers: Provider[]): string[] {
  const s = new Set<string>();
  providers.forEach((p) => p.languages.forEach((l) => s.add(l)));
  return [...s].sort();
}

export function allFacilityTypes(providers: Provider[]): string[] {
  const s = new Set<string>();
  providers.forEach((p) => p.locations.forEach((l) => { if (l.facilityType) s.add(l.facilityType); }));
  return [...s].sort();
}

export function allMedicalGroups(providers: Provider[]): string[] {
  const s = new Set<string>();
  providers.forEach((p) => { if (p.type !== 'INDIVIDUAL') s.add(p.name); });
  Object.values(ENRICHMENTS).forEach((e) => { if (e.medicalGroup) s.add(e.medicalGroup); });
  return [...s].sort();
}

export function allHospitalAffiliations(): string[] {
  const s = new Set<string>();
  Object.values(ENRICHMENTS).forEach((e) => e.admittingPrivileges?.forEach((h) => s.add(h)));
  return [...s].sort();
}
