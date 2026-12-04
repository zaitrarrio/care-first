// Voice-first conversation logic — pure and dependency-free, so it can be
// smoke-tested in Node without a browser. The React UI (VoiceGuide) calls
// parseInput() on every utterance / typed message, then guideReply() to decide
// the next step, what to say out loud, and what search to run. Nothing here
// touches the DOM, SpeechRecognition, or speechSynthesis; see speech.ts.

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
  | 'unknown';

export interface Intent {
  kind: IntentKind;
  /** Command name, when kind is 'command'. */
  command?: 'next' | 'call' | 'directions' | 'nearer' | 'farther' | 'startOver' | 'help' | 'repeat' | 'yes' | 'no' | 'stop';
  search?: SearchRequest;
  /** ZIP code found in the utterance, when kind is 'location'. */
  zip?: string;
  /** True when the utterance only refined the search (gender, language,
   * accepting) without naming a new kind of care — the UI should refine the
   * current results in place instead of restarting the flow. */
  refinementOnly?: boolean;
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
export const VOICE_LOGIC_VERSION = '2026-12-04-voice-fixes';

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

  for (const c of COMMANDS) {
    if (c.re.test(text)) return { kind: 'command', command: c.command, ...withZip, raw };
  }

  // Refinements ("a female doctor", "someone who speaks Spanish", "accepting
  // new patients") are searched as a primary-care request with filters when
  // no category was named, and as filters when one was.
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
      return { kind: 'specialty', search: { specialty: s.specialty, categoryLabel: s.label, ...refinement }, ...withZip, raw };
    }
  }
  for (const c of CATEGORIES) {
    if (c.re.test(text)) {
      return { kind: 'category', search: { categoryId: c.categoryId, categoryLabel: c.label, ...refinement }, ...withZip, raw };
    }
  }
  if (hasRefinement) {
    return { kind: 'category', search: { categoryId: 'primary-care', categoryLabel: 'Primary Care', ...refinement }, refinementOnly: true, ...withZip, raw };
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
          'You can ask me for a primary care doctor, a dentist, urgent care, a therapist, or a specialist by name. You can also say "nearer", "next", "call", or "start over".',
          'Puedes pedirme un médico de cabecera, un dentista, atención urgente, un terapeuta o un especialista por nombre. También puedes decir "más cerca", "siguiente", "llamar" o "empezar de nuevo".'),
        text: t(lang,
          'Here is what I can do: find primary care, dental, urgent care, behavioral health, vision, pharmacy, or a specialist by name. Say "nearer" or "farther" to change the distance, "next" for more results, "call" to call the first result, or "start over" any time.',
          'Esto es lo que puedo hacer: buscar atención primaria, dental, urgencias, salud mental, visión, farmacia o un especialista por nombre. Di "más cerca" o "más lejos" para cambiar la distancia, "siguiente" para ver más, "llamar" para llamar al primer resultado, o "empezar de nuevo" en cualquier momento.'),
      };
    }
    if (intent.command === 'repeat') {
      return { step: ctx.step, speak: ctx.lastSpoken || greetingFor(new Date().getHours(), lang).speak, text: ctx.lastSpoken || '', isRepeat: true };
    }
    if (intent.command === 'stop') {
      return { step: ctx.step, speak: t(lang, 'Okay, I\'ll be quiet. Tap the microphone whenever you\'re ready.', 'Está bien, me callo. Toca el micrófono cuando estés listo.'), text: t(lang, 'Okay, I\'ll be quiet. Tap the microphone whenever you\'re ready.', 'Está bien, me callo. Toca el micrófono cuando estés listo.') };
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
  { id: 'primary-care', categoryId: 'primary-care', labelEn: 'Primary care', labelEs: 'Médico de cabecera' },
  { id: 'dentist', categoryId: 'dental', labelEn: 'Dentist', labelEs: 'Dentista' },
  { id: 'urgent-care', categoryId: 'urgent-care', labelEn: 'Urgent care', labelEs: 'Urgencias' },
  { id: 'behavioral', categoryId: 'medical-specialties', itemLabel: 'Behavioral/Mental Health', labelEn: 'Therapist / counselor', labelEs: 'Terapeuta' },
  { id: 'vision', categoryId: 'vision', labelEn: 'Eye care', labelEs: 'Cuidado de la vista' },
  { id: 'pharmacy', categoryId: 'retail-pharmacy', labelEn: 'Pharmacy', labelEs: 'Farmacia' },
];
