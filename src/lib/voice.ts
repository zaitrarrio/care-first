// Voice-first conversation logic — pure and dependency-free, so it can be
// smoke-tested in Node without a browser. The React UI (VoiceGuide) calls
// parseInput() on every utterance / typed message, then guideReply() to decide
// the next step, what to say out loud, and what search to run. Nothing here
// touches the DOM or the voice session; see geminiLive.ts.

export type Lang = 'en' | 'es';

export type VoiceStep = 'greeting' | 'askCare' | 'confirmLocation' | 'results' | 'followup';

export interface SearchRequest {
  /** Browse-category id from data.ts (e.g. 'primary-care'), if any. */
  categoryId?: string;
  categoryLabel?: string;
  /** Exact specialty value from the dataset, if a specialist was named. */
  specialty?: string;
  /** Free-text query (provider name search). */
  query?: string;
  radius?: number | null;
  accepting?: boolean;
  gender?: 'Female' | 'Male';
  language?: string;
}

export type IntentKind =
  | 'command'
  | 'category'
  | 'specialty'
  | 'providerName'
  | 'location'
  | 'navigate'
  | 'count'
  | 'lookup'
  | 'about'
  | 'language'
  | 'unknown';

export type NavigateTarget = 'map' | 'results' | 'directory' | 'guide' | 'profile';
export type LookupKind = 'phone' | 'address' | 'accepting' | 'closest';
export type AboutTopic = 'coverage' | 'networks' | 'filters' | 'reviews' | 'guest' | 'disclaimer' | 'general';

export interface Intent {
  kind: IntentKind;
  /** Command name, when kind is 'command'. 'showResults' lists the closest
   * providers for the pending/active search — the typed form of the "Show
   * them" button after a count answer. */
  command?: 'next' | 'call' | 'directions' | 'nearer' | 'farther' | 'startOver' | 'help' | 'repeat' | 'yes' | 'no' | 'stop' | 'showResults';
  search?: SearchRequest;
  /** ZIP code found in the utterance, when kind is 'location'. */
  zip?: string;
  /** True when the utterance only refined the search (gender, language,
   * accepting) without naming a new kind of care — the UI should refine the
   * current results in place instead of restarting the flow. */
  refinementOnly?: boolean;
  /** Navigation target, when kind is 'navigate'. */
  navigateTarget?: NavigateTarget;
  /** 0-based result index for "first/second/third one", when present. */
  ordinal?: number;
  /** What to look up, when kind is 'lookup'. */
  lookupKind?: LookupKind;
  /** Site question topic, when kind is 'about'. */
  aboutTopic?: AboutTopic;
  /** Language to switch the guide to, when kind is 'language'. */
  languageTarget?: Lang;
  /** Provider name as spoken (already lower-cased/normalised), for lookups
   * and "show the profile for …". */
  nameQuery?: string;
  raw: string;
}

export interface GuideTurn {
  /** Next conversation step. */
  step: VoiceStep;
  /** What the guide says out loud (1–2 short sentences). */
  speak: string;
  /** What shows in the chat bubble (may add a little more detail). */
  text: string;
  /** Search to run now, if any. */
  search?: SearchRequest;
  /** Action for the UI to perform (call/directions open for the first result). */
  action?: 'callFirst' | 'directionsFirst';
  /** True when the guide is re-speaking its previous reply. */
  isRepeat?: boolean;
}

// ---------------------------------------------------------------------------
// Greeting
// ---------------------------------------------------------------------------

export function greetingFor(hour: number, lang: Lang): { speak: string; text: string } {
  const part = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
  if (lang === 'es') {
    const word = part === 'morning' ? 'Buenos días' : part === 'afternoon' ? 'Buenas tardes' : 'Buenas noches';
    return {
      speak: `${word}. Soy tu guía de cuidado. ¿Qué tipo de atención buscas hoy?`,
      text: `${word}. Soy tu guía de cuidado — estoy aquí para ayudarte a encontrar un doctor, dentista o centro de urgencias cerca de ti. ¿Qué tipo de atención buscas hoy?`,
    };
  }
  const word = part === 'morning' ? 'Good morning' : part === 'afternoon' ? 'Good afternoon' : 'Good evening';
  return {
    speak: `${word}. I'm your Care Guide. What kind of care are you looking for today?`,
    text: `${word}. I'm your Care Guide — I'm here to help you find a doctor, dentist, or urgent care near you. What kind of care are you looking for today?`,
  };
}

// ---------------------------------------------------------------------------
// Intent parsing
// ---------------------------------------------------------------------------

function norm(text: string): string {
  return text.toLowerCase().replace(/[.,!?¡¿;:'"]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Order matters: nearer/farther are checked before next, because "más" (more)
// appears in both "más cerca" (nearer) and "más" alone (more/next).
const COMMANDS: { re: RegExp; command: NonNullable<Intent['command']> }[] = [
  { re: /\b(start over|start again|reset|begin again|empezar de nuevo|reiniciar|empezar otra vez|de nuevo)\b/, command: 'startOver' },
  { re: /\b(repeat|say that again|say it again|one more time|repite|repetir|otra vez)\b/, command: 'repeat' },
  { re: /\b(help|what can you do|ayuda|qué puedes hacer|que puedes hacer)\b/, command: 'help' },
  { re: /\b(call|call them|call the doctor|call this one|llamar|llámame|llama)\b/, command: 'call' },
  { re: /\b(directions|how do i get there|get directions|how to get there|direcciones|cómo llego|como llego)\b/, command: 'directions' },
  { re: /\b(nearer|closer|nearby|nearest|close to me|más cerca|mas cerca|cerca de mí)\b/, command: 'nearer' },
  { re: /\b(farther|further|wider|wider search|search wider|más lejos|mas lejos|más amplio)\b/, command: 'farther' },
  { re: /\b(next|more|show more|next three|next ones|siguiente|más|mas|muestra más)\b/, command: 'next' },
  // "Show them" after a count answer — anchored to the whole utterance so
  // "show me dentists" still parses as a dental search, not this command.
  // ("Show me the map" never reaches here: navigation is checked first.)
  { re: /^(show them|show me them|show me|list them|see them|show them to me|muéstralos|muestralos|muéstrame|muestrame|enséñalos|ensenalos|verlos)( please| por favor)?$/, command: 'showResults' },
  { re: /^(yes|yeah|yep|sure|ok|okay|sounds good|that works|sí|si|claro|vale|de acuerdo)\b/, command: 'yes' },
  { re: /^(no|nope|not really|not that|no gracias|no, gracias)\b/, command: 'no' },
  { re: /\b(stop|stop talking|be quiet|silencio|para|basta)\b/, command: 'stop' },
];

// Category keywords -> browse category id + label (labels in English; the UI
// translates chip labels separately via i18n.ts).
// Note: no trailing \b — these are word-start prefixes, so "pediatrics",
// "dentists", "terapeuta", and "eyes" must all match.
const CATEGORIES: { re: RegExp; categoryId: string; label: string }[] = [
  { re: /\b(primary care|family doctor|family medicine|family practice|internal medicine|general doctor|regular doctor|checkup|check-up|doctor|physician|pediatric|pediatra|médico de cabecera|médico|medicina familiar|medicina interna|chequeo|doctor de cabecera)/, categoryId: 'primary-care', label: 'Primary Care' },
  { re: /\b(dentist|dental|teeth|tooth|dentista|muela|dientes)/, categoryId: 'dental', label: 'Dental' },
  { re: /\b(urgent care|urgent|walk.?in|emergency|urgencias|urgente|atención urgente)/, categoryId: 'urgent-care', label: 'Urgent Care Center' },
  { re: /\b(therap|psychiatr|psycholog|counselor|counsell|mental health|behavioral|social worker|salud mental|psicolog|terapia|terapeuta|consejer|psiquiatra)/, categoryId: 'medical-specialties', label: 'Behavioral/Mental Health' },
  { re: /\b(vision|eye|optometr|ophthalm|glasses|ojos|vista|óptica|lentes)/, categoryId: 'vision', label: 'Vision' },
  { re: /\b(pharmacy|prescription|drugstore|drug store|farmacia|medicamento)/, categoryId: 'retail-pharmacy', label: 'Retail Pharmacy' },
  { re: /\b(hospital)/, categoryId: 'medical-specialties', label: 'Hospitals' },
];

// Specialist names -> exact dataset specialty values.
const SPECIALTIES: { re: RegExp; specialty: string; label: string }[] = [
  { re: /\bcardiolog/, specialty: 'CARDIOVASCULAR DISEASE', label: 'Cardiologist' },
  { re: /\bdermatolog/, specialty: 'DERMATOLOGY', label: 'Dermatologist' },
  { re: /\borthoped/, specialty: 'ORTHOPEDIC SURGERY', label: 'Orthopedic Surgery' },
  { re: /\bgastroenterolog/, specialty: 'GASTROENTEROLOGY', label: 'Gastroenterologist' },
  { re: /\b(obgyn|ob-gyn|gynecolog|obstetric)/, specialty: 'OB-GYNECOLOGY', label: 'Obstetrics & Gynecology' },
  { re: /\bneurolog/, specialty: 'NEUROLOGY', label: 'Neurologist' },
  { re: /\boncolog/, specialty: 'ONCOLOGY', label: 'Oncologist' },
  { re: /\bendocrinolog/, specialty: 'ENDOCRINOLOGY', label: 'Endocrinologist' },
  { re: /\bnephrolog/, specialty: 'NEPHROLOGY', label: 'Nephrologist' },
  { re: /\bpulmonolog|lung doctor/, specialty: 'PULMONARY DISEASES', label: 'Pulmonologist' },
  { re: /\brheumatolog/, specialty: 'RHEUMATOLOGY', label: 'Rheumatologist' },
  { re: /\burolog/, specialty: 'UROLOGY', label: 'Urologist' },
  { re: /\ballerg/, specialty: 'ALLERGY IMMUNOLOGY', label: 'Allergist' },
  { re: /\bpodiatr|foot doctor/, specialty: 'PODIATRY', label: 'Podiatrist' },
  { re: /\bchiropractor/, specialty: 'CHIROPRACTOR', label: 'Chiropractor' },
  { re: /\bphysical therap/, specialty: 'PHYSICAL THERAPIST', label: 'Physical Therapist' },
  { re: /\b(acupunctur)/, specialty: 'ACUPUNCTURIST', label: 'Acupuncturist' },
  { re: /\bpsychiatrist/, specialty: 'PSYCHIATRY', label: 'Psychiatrist' },
  { re: /\bpsychologist/, specialty: 'PSYCHOLOGIST', label: 'Psychologist' },
];

const LANGUAGES: { re: RegExp; language: string }[] = [
  { re: /\bspanish|español\b/, language: 'SPANISH' },
  { re: /\benglish\b/, language: 'ENGLISH' },
  { re: /\burdu\b/, language: 'URDU' },
  { re: /\bkorean\b/, language: 'KOREAN' },
  { re: /\bchinese|mandarin\b/, language: 'CHINESE' },
  { re: /\bhindi\b/, language: 'HINDI' },
  { re: /\bfrench\b/, language: 'FRENCH' },
  { re: /\barabic\b/, language: 'ARABIC' },
  { re: /\bvietnamese\b/, language: 'VIETNAMESE' },
  { re: /\btagalog\b/, language: 'TAGALOG' },
  { re: /\brussian\b/, language: 'RUSSIAN' },
  { re: /\bamharic\b/, language: 'AMHARIC' },
];

/** Voice-flow logic version — rendered as a data attribute on the guide so
 * a deployed bundle can be checked for this fix set. */
export const VOICE_LOGIC_VERSION = '2026-12-06-mediarecorder-fallback';

/** Merge a guide turn's search into the pending/active search. A turn with
 * no search of its own (e.g. a bare "yes" at confirmLocation) still yields
 * the pending search, so the results step always has something to run. */
export function resolveResultsSearch(
  pending: SearchRequest | null,
  active: SearchRequest,
  turnSearch?: SearchRequest,
): SearchRequest {
  return { ...(pending ?? active), ...(turnSearch ?? {}) };
}

/** "next" when no results are on screen yet: if a search is pending/active,
 * return it so the UI runs it instead of announcing results that don't
 * exist. Returns null when results are already shown (paging handles it)
 * or when no search exists at all. */
export function resolveNextSearch(
  pending: SearchRequest | null,
  active: SearchRequest,
  resultsShown: boolean,
): SearchRequest | null {
  if (resultsShown) return null;
  const base = pending ?? active;
  if (base.categoryId || base.specialty || base.query) return { ...base };
  return null;
}

// --- Ordinals ("first/second/third one") resolve against the results on
// screen. 0-based, so "first" is index 0. ---
const ORDINALS: { re: RegExp; index: number }[] = [
  { re: /\b(first|1st)\b/, index: 0 },
  { re: /\b(second|2nd)\b/, index: 1 },
  { re: /\b(third|3rd)\b/, index: 2 },
  { re: /\b(fourth|4th)\b/, index: 3 },
  { re: /\b(fifth|5th)\b/, index: 4 },
  { re: /\b(sixth|6th)\b/, index: 5 },
];

function parseOrdinal(text: string): number | undefined {
  for (const o of ORDINALS) {
    if (o.re.test(text)) return o.index;
  }
  return undefined;
}

// --- Search extraction (shared by the guided flow and the count intent) ---
// Returns a SearchRequest plus which kind of match produced it, or null when
// the text names no care type, specialty, or refinement.
function extractSearchRequest(text: string): { search: SearchRequest; kind: 'specialty' | 'category' } | null {
  const refinement: SearchRequest = {};
  if (/\b(female|woman|mujer|doctora)\b/.test(text)) refinement.gender = 'Female';
  if (/\b(male|man|hombre)\b/.test(text) && !/\bfemale\b/.test(text)) refinement.gender = 'Male';
  if (/\b(accepting new patients|accepting new|new patients|acepta pacientes nuevos|nuevos pacientes)\b/.test(text)) refinement.accepting = true;
  for (const l of LANGUAGES) {
    if (l.re.test(text)) { refinement.language = l.language; break; }
  }
  const hasRefinement = Object.keys(refinement).length > 0;

  for (const s of SPECIALTIES) {
    if (s.re.test(text)) {
      return { search: { specialty: s.specialty, categoryLabel: s.label, ...refinement }, kind: 'specialty' };
    }
  }
  for (const c of CATEGORIES) {
    if (c.re.test(text)) {
      return { search: { categoryId: c.categoryId, categoryLabel: c.label, ...refinement }, kind: 'category' };
    }
  }
  if (hasRefinement) {
    return { search: { categoryId: 'primary-care', categoryLabel: 'Primary Care', ...refinement }, kind: 'category' };
  }
  return null;
}

// --- Provider-name extraction for lookups and "show the profile for …" ---
// Strips the question/command phrasing around the name and returns the
// remaining words, or undefined when nothing name-like is left.
function extractNameQuery(text: string): string | undefined {
  let t = text;
  // Note: norm() turns apostrophes into spaces, so "what's" arrives here
  // as "what s" and "who's" as "who s".
  // "what's the phone number for X" / "what is the address of X" / "is X
  // accepting new patients" / "show the profile for X" / "call X"
  t = t.replace(/^(what s|whats|what is|dime|cu[aá]l es|cual es|dame)\b.*?\b(phone|telephone|tel[eé]fono|number|n[uú]mero|address|direcci[oó]n)\b (for|of|de|del) /i, '');
  t = t.replace(/^(is|are|est[aá]) /i, '');
  t = t.replace(/ (accepting|acepta).*/i, '');
  t = t.replace(/^(show|open|view|muestra|abre|ver)( me)? (the )?(profile|perfil) (for|of|de|del) /i, '');
  t = t.replace(/^(call|llamar|llama) /i, '');
  t = t.replace(/\b(profile|perfil|phone|telephone|tel[eé]fono|address|direcci[oó]n|number|n[uú]mero)\b.*$/i, '');
  t = t.replace(/^(the|dr|doctor|dra|doctora|el|la) /i, '').trim();
  // "the first one" style ordinals are not names.
  if (!t || /\b(first|second|third|fourth|fifth|sixth|1st|2nd|3rd)\b/.test(t)) return undefined;
  // A name needs at least two words, or one word of 3+ letters that is not
  // a leftover question word.
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length === 0) return undefined;
  if (words.length === 1 && words[0].length < 3) return undefined;
  if (/^(for|of|de|del|that|this|one|uno|una|me|please|por favor)$/.test(words.join(' '))) return undefined;
  return words.join(' ');
}

// --- Conversational-assistant intents (checked before the generic commands
// and the guided-flow categories, because phrases like "how many dentists"
// or "is X accepting new patients" would otherwise match a category or a
// refinement and lose the question). ---

function parseLanguageSwitch(text: string): Lang | undefined {
  const m = text.match(/\b(switch|change|cambia|quiero|switch to|change to)\b.*\b(spanish|english|espa[nñ]ol|ingl[eé]s)\b/);
  if (m) {
    const w = m[2];
    return /spanish|espa/.test(w) ? 'es' : 'en';
  }
  const m2 = text.match(/\b(speak|habla|hable)\b.*\b(spanish|english|espa[nñ]ol|ingl[eé]s)\b/);
  if (m2) {
    const w = m2[2];
    return /spanish|espa/.test(w) ? 'es' : 'en';
  }
  return undefined;
}

function parseNavigate(text: string, ordinal: number | undefined): { target: NavigateTarget; nameQuery?: string } | null {
  if (/\b(map view|show|open|see|view|go to).*\bmap\b/.test(text) || /\bmap view\b/.test(text)) {
    return { target: 'map' };
  }
  if (/\b(back to|go back to|return to|volver a)( the)? (care )?guide\b/.test(text) || /\bback to (the )?guide\b/.test(text)) {
    return { target: 'guide' };
  }
  if (/\bprofile\b/.test(text) && (/\b(open|show|view|muestra|abre|ver)\b/.test(text) || ordinal !== undefined)) {
    const name = extractNameQuery(text);
    return { target: 'profile', nameQuery: name };
  }
  if (/\bsee all\b/.test(text) || /\bshow.*\bresults\b/.test(text)) {
    return { target: 'results' };
  }
  if (/\b(go to|open|show|browse|take me to|see|ir a|ver)( the| all)? (full )?directory\b/.test(text) || /\bbrowse the (full )?directory\b/.test(text)) {
    return { target: 'directory' };
  }
  if (/\b(directory home|go home|back home)\b/.test(text)) {
    return { target: 'directory' };
  }
  return null;
}

function parseAbout(text: string): AboutTopic | null {
  if (/\b(networks?|in-network|in network|insurance|plans?)\b/.test(text)) return 'networks';
  if (/\b(reviews?|ratings?|stars|estrellas|opiniones)\b/.test(text)) return 'reviews';
  if (/\b(sign in|log in|sign-in|login|account|guest|invitado|cuenta)\b/.test(text)) return 'guest';
  if (/\b(official|disclaimer|are you carefirst|is this (the )?(real|official)|real carefirst|es esto oficial)\b/.test(text)) return 'disclaimer';
  if (/\b(filters?|sorts?|map|how (do|can|to) i (use|find|search|filter|sort)|c[oó]mo (uso|busco|filtro))\b/.test(text)) return 'filters';
  if (/\b(what (does|do)|which) (areas|zip codes|places|providers|coverage).*(cover|include)|what.*\bcover(age)?\b|\bwhat zip codes\b|\bqu[eé] zonas\b/.test(text)) return 'coverage';
  if (/\b(what is this|tell me about (this|the) (site|directory)|about this (site|directory)|qu[eé] es esto)\b/.test(text)) return 'general';
  return null;
}

export function parseInput(rawText: string, _lang: Lang): Intent {
  const text = norm(rawText);
  const raw = rawText.trim();
  if (!text) return { kind: 'unknown', raw };

  // Extract a ZIP but do NOT return early: an utterance naming both a care
  // type and a ZIP ("primary care doctor in 21044") used to lose the care
  // type here and the guide just asked what kind of care was needed.
  const zipMatch = text.match(/\b(\d{5})\b/);
  const zip = zipMatch ? zipMatch[1] : undefined;
  const withZip = zip ? { zip } : {};
  const ordinal = parseOrdinal(text);

  // "Switch to Spanish" / "cambia a español" — before the language
  // refinement ("someone who speaks Spanish") can claim the word.
  const langSwitch = parseLanguageSwitch(text);
  if (langSwitch) return { kind: 'language', languageTarget: langSwitch, ...withZip, raw };

  // Navigation: map, directory, results, back to the guide, a profile.
  const nav = parseNavigate(text, ordinal);
  if (nav) {
    return { kind: 'navigate', navigateTarget: nav.target, nameQuery: nav.nameQuery, ordinal, ...withZip, raw };
  }

  // "How many dentists are there near 21044?" — a count question, not a
  // new search. The search part is extracted with the same rules as the
  // guided flow, so counts and searches always agree.
  if (/\bhow many\b/.test(text) || /\bare there any\b/.test(text) || /\bcu[aá]ntos\b/.test(text)) {
    const found = extractSearchRequest(text);
    return { kind: 'count', search: found?.search, ...withZip, raw };
  }

  // Lookups against the data: phone / address / accepting / closest.
  if (/\b(which|who) is (the )?(closest|nearest)\b/.test(text) || /\bclosest (one|provider|doctor|dentist)\b/.test(text) || /\bwho s (the )?closest\b/.test(text) || /\bcu[aá]l (es el|est[aá]) m[aá]s cercano\b/.test(text)) {
    return { kind: 'lookup', lookupKind: 'closest', ordinal, ...withZip, raw };
  }
  if ((/\b(is|are)\b/.test(text) && /\baccepting\b/.test(text)) || (/\baccepting\b/.test(text) && ordinal !== undefined)) {
    return { kind: 'lookup', lookupKind: 'accepting', ordinal, nameQuery: extractNameQuery(text), ...withZip, raw };
  }
  if (/\b(phone|telephone|tel[eé]fono)\b/.test(text) || (/\bnumber\b/.test(text) && /\b(for|of)\b/.test(text))) {
    return { kind: 'lookup', lookupKind: 'phone', ordinal, nameQuery: extractNameQuery(text), ...withZip, raw };
  }
  if (/\b(address|direcci[oó]n)\b/.test(text) || /\bwhere is\b/.test(text) || /\bwhere s\b/.test(text)) {
    return { kind: 'lookup', lookupKind: 'address', ordinal, nameQuery: extractNameQuery(text), ...withZip, raw };
  }

  // Site questions: coverage, networks, filters/sort/map, reviews, guest
  // sign-in, disclaimer, and what this site is.
  const about = parseAbout(text);
  if (about) return { kind: 'about', aboutTopic: about, ...withZip, raw };

  for (const c of COMMANDS) {
    if (c.re.test(text)) return { kind: 'command', command: c.command, ordinal, ...withZip, raw };
  }

  // Refinements ("a female doctor", "someone who speaks Spanish", "accepting
  // new patients") are searched as a primary-care request with filters when
  // no category was named, and as filters when one was.
  const found = extractSearchRequest(text);
  if (found) {
    const refinementOnly = found.kind === 'category' && found.search.categoryId === 'primary-care'
      && !/\b(primary care|family doctor|family medicine|family practice|internal medicine|general doctor|regular doctor|checkup|check-up|doctor|physician|pediatric|pediatra|médico de cabecera|médico|medicina familiar|medicina interna|chequeo|doctor de cabecera)/.test(text);
    return { kind: found.kind, search: found.search, refinementOnly: refinementOnly || undefined, ...withZip, raw };
  }

  // Two or more words that matched nothing else: treat as a provider name.
  if (text.split(' ').length >= 2) {
    return { kind: 'providerName', search: { query: raw }, ...withZip, raw };
  }
  // A ZIP on its own (no care type, command, or name matched).
  if (zip) return { kind: 'location', zip, raw };
  return { kind: 'unknown', raw };
}

// ---------------------------------------------------------------------------
// Guide replies (short spoken sentences; detail stays on screen)
// ---------------------------------------------------------------------------

export interface FlowContext {
  step: VoiceStep;
  /** Human-readable location, e.g. "Columbia, MD 21044". */
  locationLabel: string;
  /** Current search radius in miles (null = any distance). */
  radius: number | null;
  /** Total providers in the current result set. */
  resultsTotal: number;
  /** How many results have been read aloud / shown so far. */
  shownCount: number;
  /** Last search label, e.g. "Primary Care". */
  searchLabel: string;
  /** The guide's previous spoken reply (for "repeat that"). */
  lastSpoken: string;
}

function t(lang: Lang, en: string, es: string): string {
  return lang === 'es' ? es : en;
}

export function guideReply(intent: Intent, ctx: FlowContext, lang: Lang): GuideTurn {
  const loc = ctx.locationLabel;

  // --- Commands that work in any step ---
  if (intent.kind === 'command') {
    if (intent.command === 'startOver') {
      const g = greetingFor(new Date().getHours(), lang);
      return { step: 'askCare', speak: g.speak, text: g.text };
    }
    if (intent.command === 'help') {
      return {
        step: ctx.step,
        speak: t(lang,
          'You can ask me for a primary care doctor, a dentist, urgent care, a therapist, or a specialist by name. You can also ask how many there are, ask for a phone number or address, ask me to show the map or open a profile, or say "nearer", "next", "call", or "start over".',
          'Puedes pedirme un médico de cabecera, un dentista, atención urgente, un terapeuta o un especialista por nombre. También puedes preguntar cuántos hay, pedir un teléfono o una dirección, pedirme que muestre el mapa o abra un perfil, o decir "más cerca", "siguiente", "llamar" o "empezar de nuevo".'),
        text: t(lang,
          'Here is what I can do: find primary care, dental, urgent care, behavioral health, vision, pharmacy, or a specialist by name. Ask "how many dentists near 21044?" for a count, "what\'s the phone number for the first one?" for details, or "show me the map" / "open the first one\'s profile" to move around. Say "nearer" or "farther" to change the distance, "next" for more results, "call" to call the first result, or "start over" any time.',
          'Esto es lo que puedo hacer: buscar atención primaria, dental, urgencias, salud mental, visión, farmacia o un especialista por nombre. Pregunta "¿cuántos dentistas hay cerca de 21044?" para un conteo, "¿cuál es el teléfono del primero?" para detalles, o "muéstrame el mapa" / "abre el perfil del primero" para moverte. Di "más cerca" o "más lejos" para cambiar la distancia, "siguiente" para ver más, "llamar" para llamar al primer resultado, o "empezar de nuevo" en cualquier momento.'),
      };
    }
    if (intent.command === 'repeat') {
      return { step: ctx.step, speak: ctx.lastSpoken || greetingFor(new Date().getHours(), lang).speak, text: ctx.lastSpoken || '', isRepeat: true };
    }
    if (intent.command === 'stop') {
      return { step: ctx.step, speak: t(lang, 'Okay, I\'ll be quiet. Tap Talk out loud whenever you\'re ready.', 'Está bien, me callo. Toca Hablar en voz alta cuando estés listo.'), text: t(lang, 'Okay, I\'ll be quiet. Tap Talk out loud whenever you\'re ready.', 'Está bien, me callo. Toca Hablar en voz alta cuando estés listo.') };
    }
  }

  // --- Steps ---
  if (ctx.step === 'greeting' || ctx.step === 'askCare') {
    if (intent.kind === 'category' || intent.kind === 'specialty' || intent.kind === 'providerName') {
      const label = intent.search?.categoryLabel || intent.search?.specialty || intent.search?.query || '';
      return {
        step: 'confirmLocation',
        speak: t(lang,
          `Got it — ${label}. I'll look near ${loc}. Is that the right area, or tell me a different ZIP code?`,
          `Entendido — ${label}. Buscaré cerca de ${loc}. ¿Es la zona correcta, o dime otro código postal?`),
        text: t(lang,
          `Got it — ${label}. I'll search near ${loc}. Just say yes, or tell me a different ZIP code.`,
          `Entendido — ${label}. Buscaré cerca de ${loc}. Solo di que sí, o dime otro código postal.`),
        search: intent.search,
      };
    }
    if (intent.kind === 'location' && intent.zip) {
      return {
        step: 'askCare',
        speak: t(lang, `Thanks — I'll use ${intent.zip}. What kind of care do you need?`, `Gracias — usaré ${intent.zip}. ¿Qué tipo de atención necesitas?`),
        text: t(lang, `Thanks — I'll use ${intent.zip} as your location. What kind of care do you need?`, `Gracias — usaré ${intent.zip} como tu ubicación. ¿Qué tipo de atención necesitas?`),
        search: { radius: ctx.radius ?? 10 },
      };
    }
    return {
      step: 'askCare',
      speak: t(lang,
        'I didn\'t quite catch that. Try saying "primary care doctor", "dentist", or "urgent care" — or tap one of the choices below.',
        'No te entendí bien. Prueba decir "médico de cabecera", "dentista" o "urgencias" — o toca una de las opciones de abajo.'),
      text: t(lang,
        'I didn\'t quite catch that. You can say "primary care doctor", "dentist", or "urgent care" — or tap one of the choices below and I\'ll take it from there.',
        'No te entendí bien. Puedes decir "médico de cabecera", "dentista" o "urgencias" — o tocar una de las opciones de abajo y yo me encargo.'),
    };
  }

  if (ctx.step === 'confirmLocation') {
    if (intent.kind === 'command' && intent.command === 'yes') {
      // Empty speak/text is intentional: the UI runs the pending search and
      // speaks the results intro (speakResultsIntro + speakOneResult) itself.
      return { step: 'results', speak: '', text: '', search: intent.search };
    }
    if (intent.kind === 'location' && intent.zip) {
      return {
        step: 'results',
        speak: t(lang, `Thanks — searching near ${intent.zip} now.`, `Gracias — buscando cerca de ${intent.zip}.`),
        text: t(lang, `Thanks — searching near ${intent.zip} now.`, `Gracias — buscando cerca de ${intent.zip}.`),
        search: { radius: ctx.radius ?? 10 },
      };
    }
    if (intent.kind === 'category' || intent.kind === 'specialty' || intent.kind === 'providerName') {
      // They changed their mind about the kind of care — confirm again.
      const label = intent.search?.categoryLabel || intent.search?.specialty || intent.search?.query || '';
      return {
        step: 'confirmLocation',
        speak: t(lang, `No problem — ${label} it is, near ${loc}. Shall I go ahead?`, `Sin problema — ${label}, cerca de ${loc}. ¿Sigo adelante?`),
        text: t(lang, `No problem — ${label}, near ${loc}. Say yes and I'll show you the closest matches.`, `Sin problema — ${label}, cerca de ${loc}. Di que sí y te muestro los más cercanos.`),
        search: intent.search,
      };
    }
    return {
      step: 'confirmLocation',
      speak: t(lang, `Just say yes to search near ${loc}, or tell me a ZIP code.`, `Solo di que sí para buscar cerca de ${loc}, o dime un código postal.`),
      text: t(lang, `Just say yes to search near ${loc}, or tell me a ZIP code.`, `Solo di que sí para buscar cerca de ${loc}, o dime un código postal.`),
    };
  }

  // --- Results / follow-up ---
  if (intent.kind === 'command') {
    if (intent.command === 'next') {
      return {
        step: 'followup',
        speak: t(lang, 'Here are the next few closest matches.', 'Aquí están los siguientes resultados más cercanos.'),
        text: t(lang, 'Here are the next few closest matches.', 'Aquí están los siguientes resultados más cercanos.'),
      };
    }
    if (intent.command === 'call') {
      return {
        step: 'followup',
        action: 'callFirst',
        speak: t(lang, 'Calling the first provider on your list now.', 'Llamando al primer proveedor de tu lista.'),
        text: t(lang, 'Calling the first provider on your list now.', 'Llamando al primer proveedor de tu lista.'),
      };
    }
    if (intent.command === 'directions') {
      return {
        step: 'followup',
        action: 'directionsFirst',
        speak: t(lang, 'Opening directions to the first provider on your list.', 'Abriendo las indicaciones al primer proveedor de tu lista.'),
        text: t(lang, 'Opening directions to the first provider on your list.', 'Abriendo las indicaciones al primer proveedor de tu lista.'),
      };
    }
    if (intent.command === 'nearer') {
      const radius = ctx.radius === null || ctx.radius > 10 ? 10 : 5;
      return {
        step: 'results',
        speak: t(lang, `Okay — narrowing to ${radius} miles.`, `Bien — reduciendo a ${radius} millas.`),
        text: t(lang, `Okay — narrowing the search to within ${radius} miles of ${loc}.`, `Bien — reduciendo la búsqueda a ${radius} millas de ${loc}.`),
        search: { radius },
      };
    }
    if (intent.command === 'farther') {
      const radius = ctx.radius === null ? null : ctx.radius >= 25 ? null : 25;
      return {
        step: 'results',
        speak: t(lang, radius === null ? 'Okay — searching at any distance now.' : 'Okay — widening to 25 miles.', radius === null ? 'Bien — buscando a cualquier distancia.' : 'Bien — ampliando a 25 millas.'),
        text: t(lang, radius === null ? `Okay — widening the search to any distance from ${loc}.` : `Okay — widening the search to 25 miles from ${loc}.`, radius === null ? `Bien — ampliando la búsqueda a cualquier distancia de ${loc}.` : `Bien — ampliando la búsqueda a 25 millas de ${loc}.`),
        search: { radius },
      };
    }
    if (intent.command === 'yes') {
      return { step: 'followup', speak: t(lang, 'Great — what would you like to do next?', 'Perfecto — ¿qué quieres hacer ahora?'), text: t(lang, 'Great — what would you like to do next? You can ask for the next results, call, get directions, or refine the search.', 'Perfecto — ¿qué quieres hacer ahora? Puedes pedir más resultados, llamar, ver indicaciones o afinar la búsqueda.') };
    }
  }
  if (intent.kind === 'category' || intent.kind === 'specialty' || intent.kind === 'providerName') {
    const label = intent.search?.categoryLabel || intent.search?.specialty || intent.search?.query || '';
    return {
      step: 'confirmLocation',
      speak: t(lang, `Sure — ${label}, near ${loc}. Shall I go ahead?`, `Claro — ${label}, cerca de ${loc}. ¿Sigo adelante?`),
      text: t(lang, `Sure — ${label}, near ${loc}. Say yes and I'll show you the closest matches.`, `Claro — ${label}, cerca de ${loc}. Di que sí y te muestro los más cercanos.`),
      search: intent.search,
    };
  }
  if (intent.kind === 'location' && intent.zip) {
    return {
      step: 'results',
      speak: t(lang, `Moving the search to ${intent.zip}.`, `Moviendo la búsqueda a ${intent.zip}.`),
      text: t(lang, `Moving the search to ${intent.zip}.`, `Moviendo la búsqueda a ${intent.zip}.`),
      search: { radius: ctx.radius ?? 10 },
    };
  }
  return {
    step: ctx.step,
    speak: t(lang,
      'I didn\'t catch that. You can say "next" for more results, "call" to call the first one, "nearer" to look closer, or "start over".',
      'No entendí. Puedes decir "siguiente" para más resultados, "llamar" para llamar al primero, "más cerca" para buscar más cerca, o "empezar de nuevo".'),
    text: t(lang,
      'I didn\'t catch that. Try "next" for more results, "call" to call the first one, "nearer" to look closer, or "start over".',
      'No entendí. Prueba "siguiente" para más resultados, "llamar" para llamar al primero, "más cerca" para buscar más cerca, o "empezar de nuevo".'),
  };
}

// ---------------------------------------------------------------------------
// Speaking the results aloud (top N, one at a time)
// ---------------------------------------------------------------------------

export interface SpokenResult {
  name: string;
  specialty: string;
  distance: number | null;
  phone: string;
}

export function speakResultsIntro(total: number, shown: number, label: string, radius: number | null, lang: Lang): string {
  const dist = radius === null ? t(lang, 'at any distance', 'a cualquier distancia') : t(lang, `within ${radius} miles`, `a ${radius} millas`);
  if (total === 0) {
    return t(lang,
      `I couldn't find any ${label} ${dist} in this directory. Would you like me to search wider, or try a different kind of care?`,
      `No encontré ${label} ${dist} en este directorio. ¿Quieres que busque más lejos, o probar otro tipo de atención?`);
  }
  if (lang === 'es') {
    return total === 1
      ? `Encontré 1 ${label} ${dist}. Te lo leo ahora.`
      : `Encontré ${total} ${label} ${dist}. Te leo los ${shown} más cercanos.`;
  }
  return total === 1
    ? `I found 1 ${label} ${dist}. Here it is.`
    : `I found ${total} ${label} ${dist}. Here are the ${shown} closest.`;
}

export function speakOneResult(r: SpokenResult, index: number, lang: Lang): string {
  const dist = r.distance === null
    ? ''
    : lang === 'es'
      ? `, a ${r.distance.toFixed(1)} millas`
      : `, ${r.distance.toFixed(1)} miles away`;
  const phone = r.phone ? (lang === 'es' ? `. Teléfono: ${r.phone}` : `. Phone: ${r.phone}`) : '';
  if (lang === 'es') return `${index}. ${r.name}, ${r.specialty}${dist}${phone}.`;
  return `${index}. ${r.name}, ${r.specialty}${dist}${phone}.`;
}

export function speakFollowup(total: number, shown: number, lang: Lang): string {
  if (shown >= total) {
    return t(lang,
      'That was all of them. You can ask me to call one, get directions, search farther, or start over.',
      'Esos eran todos. Puedes pedirme que llame a uno, ver indicaciones, buscar más lejos o empezar de nuevo.');
  }
  return t(lang,
    `Those were the first ${shown} of ${total}. Say "next" to hear more, "call" to call the first one, or "nearer" to look closer to home.`,
    `Esos fueron los primeros ${shown} de ${total}. Di "siguiente" para escuchar más, "llamar" para llamar al primero, o "más cerca" para buscar más cerca de casa.`);
}

// Quick-tap category chips shown under the mic (labels translated in i18n.ts).
// itemLabel, when set, targets one item inside a modal category (e.g. the
// Behavioral/Mental Health item inside Medical Specialties).
export const QUICK_CHIPS: { id: string; categoryId: string; itemLabel?: string; labelEn: string; labelEs: string }[] = [
  { id: 'primary-care', categoryId: 'primary-care', labelEn: 'I need a doctor for a check-up', labelEs: 'Necesito un médico para un chequeo' },
  { id: 'dentist', categoryId: 'dental', labelEn: 'I need a dentist', labelEs: 'Necesito un dentista' },
  { id: 'urgent-care', categoryId: 'urgent-care', labelEn: 'I need urgent care', labelEs: 'Necesito atención urgente' },
  { id: 'behavioral', categoryId: 'medical-specialties', itemLabel: 'Behavioral/Mental Health', labelEn: 'I need a therapist', labelEs: 'Necesito un terapeuta' },
  { id: 'vision', categoryId: 'vision', labelEn: 'I need eye care', labelEs: 'Necesito cuidado de la vista' },
  { id: 'pharmacy', categoryId: 'retail-pharmacy', labelEn: 'I need a pharmacy', labelEs: 'Necesito una farmacia' },
];
