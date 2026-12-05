// Conversational-assistant answer layer — pure and dependency-free apart
// from the dataset helpers in data.ts / format.ts, so it can be
// smoke-tested in Node with no browser. Every number, name, phone, and
// address here comes from the loaded providers array — nothing is invented.
// When the dataset cannot answer a question (in-network status, ratings,
// credentials), the answer says so plainly instead of guessing.
//
// The React UI (useAssistantEngine) parses an utterance with voice.ts,
// then calls these helpers with the providers, the current search/results
// context, and the confirmed location.

import {
  BROWSE_CATEGORIES, DATA_LAST_UPDATED, DATASET_ZIPS, DEFAULT_FILTERS,
  ENRICHMENTS, applyFilters, distanceToProvider,
} from './data';
import type { Location, Matcher, Provider, ScoredProvider, SearchFilters } from './data';
import { displayName, endSentence, titleCase } from './format';
import type { AboutTopic, Lang, LookupKind, SearchRequest } from './voice';

export interface Answer {
  /** What the guide says out loud (1–3 short sentences). */
  speak: string;
  /** What shows in the chat bubble (may add a little more detail). */
  text: string;
}

// ---------------------------------------------------------------------------
// Scope — the honest limits of this directory, stated the same way everywhere
// ---------------------------------------------------------------------------

export const SCOPE = {
  providerCount: 5641,
  locationCount: 7298,
  zipCount: 18,
  lastUpdated: DATA_LAST_UPDATED,
  zips: DATASET_ZIPS,
};

function t(lang: Lang, en: string, es: string): string {
  return lang === 'es' ? es : en;
}

// ---------------------------------------------------------------------------
// Category matching (shared with the guided flow) and search
// ---------------------------------------------------------------------------

export function categoryMatcher(categoryId?: string, categoryLabel?: string): Matcher | null {
  if (!categoryId) return null;
  const cat = BROWSE_CATEGORIES.find((c) => c.id === categoryId);
  if (!cat) return null;
  if (cat.mode === 'direct') return cat.directMatch ?? null;
  const item = cat.items?.find((i) => i.label === categoryLabel);
  if (item) return item.match;
  return cat.items?.[0]?.match ?? null;
}

export function runAssistantSearch(
  providers: Provider[],
  req: SearchRequest,
  geo: { lat: number; lng: number },
): { results: ScoredProvider[]; notices: string[] } {
  const filters: SearchFilters = {
    ...DEFAULT_FILTERS,
    radius: req.radius ?? 10,
    categoryMatch: categoryMatcher(req.categoryId, req.categoryLabel),
    specialty: req.specialty ? [req.specialty] : [],
    query: req.query ?? '',
    accepting: req.accepting ?? false,
    gender: req.gender ?? '',
    language: req.language ?? '',
  };
  return applyFilters(providers, filters, geo);
}

/** Map a chat search onto the classic directory's results view, so "See all
 * in the directory" and "show me the map" open exactly what the chat found.
 * The classic Results view reads category/query/radius/sort from the URL:
 * modal categories are encoded as `categoryId:itemLabel` (its resolveMatcher
 * splits on ':'), while a specialty or name search rides as free text — the
 * directory's query matches provider names and specialty text. */
export interface DirectorySearch {
  view: 'results';
  categoryId: string;
  categoryLabel: string;
  query: string;
  radius: number | null;
  sort: 'best' | 'distance' | 'az' | 'za';
  page: number;
  searchView: 'list' | 'map';
}

export function searchRequestToDirectory(req: SearchRequest, searchView: 'list' | 'map' = 'list'): DirectorySearch {
  const radius = req.radius ?? 10;
  if (req.specialty) {
    return { view: 'results', categoryId: '', categoryLabel: req.categoryLabel || req.specialty, query: req.specialty, radius, sort: 'best', page: 1, searchView };
  }
  if (req.query) {
    return { view: 'results', categoryId: '', categoryLabel: req.query, query: req.query, radius, sort: 'best', page: 1, searchView };
  }
  if (req.categoryId) {
    const cat = BROWSE_CATEGORIES.find((c) => c.id === req.categoryId);
    if (cat?.mode === 'direct') {
      return { view: 'results', categoryId: cat.id, categoryLabel: req.categoryLabel || cat.title, query: '', radius, sort: 'best', page: 1, searchView };
    }
    const item = cat?.items?.find((i) => i.label === req.categoryLabel) ?? cat?.items?.[0];
    const label = item?.label ?? req.categoryLabel ?? '';
    return { view: 'results', categoryId: `${req.categoryId}:${label}`, categoryLabel: label, query: '', radius, sort: 'best', page: 1, searchView };
  }
  return { view: 'results', categoryId: '', categoryLabel: '', query: '', radius, sort: 'best', page: 1, searchView };
}

// ---------------------------------------------------------------------------
// Counts ("how many dentists near 21044?")
// ---------------------------------------------------------------------------

export function countProviders(
  providers: Provider[],
  req: SearchRequest | undefined,
  geo: { lat: number; lng: number },
): { total: number; label: string } {
  const base: SearchRequest = { ...(req ?? {}), radius: req?.radius ?? 10 };
  const { results } = runAssistantSearch(providers, base, geo);
  const label = base.categoryLabel || base.specialty || base.query || 'providers';
  return { total: results.length, label };
}

export function countAnswer(
  total: number,
  label: string,
  radius: number | null,
  locationLabel: string,
  lang: Lang,
): Answer {
  const dist = radius === null
    ? t(lang, 'at any distance', 'a cualquier distancia')
    : t(lang, `within ${radius} miles of ${locationLabel}`, `a ${radius} millas de ${locationLabel}`);
  const speak = total === 0
    ? t(lang,
      `I couldn't find any ${label} ${dist}. Would you like me to search wider?`,
      `No encontré ${label} ${dist}. ¿Quieres que busque más lejos?`)
    : total === 1
      ? t(lang, `I found 1 ${label} ${dist}.`, `Encontré 1 ${label} ${dist}.`)
      : t(lang, `I found ${total} ${label} ${dist}.`, `Encontré ${total} ${label} ${dist}.`);
  const text = total === 0
    ? speak
    : t(lang,
      `${speak} Say "show them" and I'll list the closest ones.`,
      `${speak} Di "muéstralos" y te muestro los más cercanos.`);
  return { speak, text };
}

// ---------------------------------------------------------------------------
// Provider name matching (token-based; stored names are "LAST FIRST …")
// ---------------------------------------------------------------------------

function nameTokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !['dr', 'doctor', 'dra', 'md', 'do', 'dds', 'dmd', 'pa', 'np'].includes(w));
}

export interface NameMatch {
  provider: Provider;
  score: number;
}

/** Score a spoken name against a provider. Exact token matches count most;
 * a query token that is a prefix of a name token counts a little; a query
 * token found nowhere counts nothing. A match needs every query token to
 * hit somewhere, so "Tin M Oo" does not match every "Moore" or "Goodwin". */
export function scoreNameMatch(query: string, provider: Provider): number {
  const q = nameTokens(query);
  if (q.length === 0) return 0;
  const hay = new Set([...nameTokens(provider.name), ...nameTokens(displayName(provider.name, provider.type))]);
  let score = 0;
  for (const token of q) {
    if (hay.has(token)) score += 2;
    else if ([...hay].some((h) => h.startsWith(token) || token.startsWith(h))) score += 1;
    else return 0; // every query token must hit somewhere
  }
  return score;
}

export function findProvidersByName(providers: Provider[], nameQuery: string, limit = 3): NameMatch[] {
  const scored = providers
    .map((p) => ({ provider: p, score: scoreNameMatch(nameQuery, p) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score || a.provider.name.localeCompare(b.provider.name));
  return scored.slice(0, limit);
}

// ---------------------------------------------------------------------------
// One provider, described from the data
// ---------------------------------------------------------------------------

export function formatAddressLine(loc: Location): string {
  const addr = titleCase(loc.address) + (loc.address2 ? ` ${titleCase(loc.address2)}` : '');
  return `${addr}, ${titleCase(loc.city)}, ${loc.state} ${loc.zip}`;
}

export function nearestTo(provider: Provider, geo: { lat: number; lng: number }): { distance: number | null; nearest: Location } {
  return distanceToProvider(provider, geo);
}

export type AcceptingStatus = 'accepting' | 'some' | 'unknown';

export function acceptingStatus(provider: Provider, nearest?: Location): AcceptingStatus {
  const v = provider.accepting ?? nearest?.accepting ?? null;
  if (v === 'accepting') return 'accepting';
  if (v === 'accepting in some locations') return 'some';
  return 'unknown';
}

export function describeProvider(provider: Provider, geo: { lat: number; lng: number }, lang: Lang): Answer {
  const name = displayName(provider.name, provider.type);
  const specialty = titleCase(provider.specialties[0] || '');
  const { distance, nearest } = nearestTo(provider, geo);
  const dist = distance === null ? '' : lang === 'es' ? `, a ${distance.toFixed(1)} millas` : `, ${distance.toFixed(1)} miles away`;
  const phone = nearest.phone ? (lang === 'es' ? `. Teléfono: ${nearest.phone}` : `. Phone: ${nearest.phone}`) : '';
  const speak = t(lang,
    `${name}, ${specialty}${dist}. ${formatAddressLine(nearest)}${phone}.`,
    `${name}, ${specialty}${dist}. ${formatAddressLine(nearest)}${phone}.`);
  return { speak, text: speak };
}

export function answerLookup(
  kind: LookupKind,
  provider: Provider,
  geo: { lat: number; lng: number },
  lang: Lang,
): Answer {
  const name = displayName(provider.name, provider.type);
  const { distance, nearest } = nearestTo(provider, geo);
  const dist = distance === null
    ? ''
    : lang === 'es' ? `, a ${distance.toFixed(1)} millas de ti` : `, ${distance.toFixed(1)} miles from you`;

  if (kind === 'phone') {
    if (!nearest.phone) {
      return {
        speak: t(lang, `I don't have a phone number listed for ${endSentence(name)}`, `No tengo un número de teléfono para ${endSentence(name)}`),
        text: t(lang,
          `I don't have a phone number listed for ${name} in this directory. Their address is ${formatAddressLine(nearest)}${dist}.`,
          `No tengo un número de teléfono para ${name} en este directorio. Su dirección es ${formatAddressLine(nearest)}${dist}.`),
      };
    }
    return {
      speak: t(lang, `The phone number for ${name} is ${nearest.phone}.`, `El número de teléfono de ${name} es ${nearest.phone}.`),
      text: t(lang,
        `The phone number for ${name} is ${nearest.phone}. Their nearest location is ${formatAddressLine(nearest)}${dist}.`,
        `El número de teléfono de ${name} es ${nearest.phone}. Su ubicación más cercana es ${formatAddressLine(nearest)}${dist}.`),
    };
  }

  if (kind === 'address') {
    return {
      speak: t(lang, `${name} is at ${formatAddressLine(nearest)}${dist}.`, `${name} está en ${formatAddressLine(nearest)}${dist}.`),
      text: t(lang,
        `${name} is at ${formatAddressLine(nearest)}${dist}. ${nearest.phone ? `Phone: ${nearest.phone}.` : ''}`,
        `${name} está en ${formatAddressLine(nearest)}${dist}. ${nearest.phone ? `Teléfono: ${nearest.phone}.` : ''}`),
    };
  }

  if (kind === 'accepting') {
    const status = acceptingStatus(provider, nearest);
    if (status === 'accepting') {
      return {
        speak: t(lang, `Yes — ${name} is accepting new patients.`, `Sí — ${name} acepta pacientes nuevos.`),
        text: t(lang, `Yes — ${name} is accepting new patients.`, `Sí — ${name} acepta pacientes nuevos.`),
      };
    }
    if (status === 'some') {
      return {
        speak: t(lang, `${name} is accepting new patients at some locations.`, `${name} acepta pacientes nuevos en algunas ubicaciones.`),
        text: t(lang,
          `${name} is accepting new patients at some locations — the nearest one is ${formatAddressLine(nearest)}${dist}.`,
          `${name} acepta pacientes nuevos en algunas ubicaciones — la más cercana es ${formatAddressLine(nearest)}${dist}.`),
      };
    }
    return {
      speak: t(lang, `This directory doesn't list whether ${name} is accepting new patients.`, `Este directorio no indica si ${name} acepta pacientes nuevos.`),
      text: t(lang,
        `This directory doesn't list whether ${name} is accepting new patients — that detail isn't in the plan data. You can call them at ${nearest.phone || 'the number on their profile'} to check.`,
        `Este directorio no indica si ${name} acepta pacientes nuevos — ese dato no está en los datos del plan. Puedes llamarlos al ${nearest.phone || 'número de su perfil'} para verificar.`),
    };
  }

  // 'closest' is answered by the engine from the results list, not here.
  return describeProvider(provider, geo, lang);
}

export function answerClosest(results: ScoredProvider[], lang: Lang): Answer {
  const first = results[0];
  if (!first) {
    return {
      speak: t(lang, 'I don\'t have any results on screen yet — tell me what kind of care you need first.', 'Todavía no tengo resultados — dime primero qué tipo de atención necesitas.'),
      text: t(lang, 'I don\'t have any results on screen yet — tell me what kind of care you need first.', 'Todavía no tengo resultados — dime primero qué tipo de atención necesitas.'),
    };
  }
  const name = displayName(first.provider.name, first.provider.type);
  const specialty = titleCase(first.provider.specialties[0] || '');
  const dist = first.distance === null
    ? ''
    : lang === 'es' ? `, a ${first.distance.toFixed(1)} millas` : `, ${first.distance.toFixed(1)} miles away`;
  return {
    speak: t(lang, `The closest is ${name}, ${specialty}${dist}.`, `El más cercano es ${name}, ${specialty}${dist}.`),
    text: t(lang,
      `The closest is ${name}, ${specialty}${dist}. ${formatAddressLine(first.nearest)}${first.nearest.phone ? ` Phone: ${first.nearest.phone}.` : ''}`,
      `El más cercano es ${name}, ${specialty}${dist}. ${formatAddressLine(first.nearest)}${first.nearest.phone ? ` Teléfono: ${first.nearest.phone}.` : ''}`),
  };
}

export function ordinalWord(index: number, lang: Lang): string {
  const en = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
  const es = ['primero', 'segundo', 'tercero', 'cuarto', 'quinto', 'sexto'];
  const words = lang === 'es' ? es : en;
  return words[index] ?? (lang === 'es' ? `número ${index + 1}` : `number ${index + 1}`);
}

// ---------------------------------------------------------------------------
// Site questions — answered from the real scope, never from invented facts
// ---------------------------------------------------------------------------

export function answerAbout(
  topic: AboutTopic,
  lang: Lang,
  providers: Provider[] = [],
): Answer {
  switch (topic) {
    case 'coverage':
      return {
        speak: t(lang,
          `This directory covers Howard County, Maryland and nearby areas — ${SCOPE.zipCount} ZIP codes around Columbia, Ellicott City, and Fulton — with ${SCOPE.providerCount.toLocaleString('en-US')} providers and ${SCOPE.locationCount.toLocaleString('en-US')} locations.`,
          `Este directorio cubre el condado de Howard, Maryland y alrededores — ${SCOPE.zipCount} códigos postales alrededor de Columbia, Ellicott City y Fulton — con ${SCOPE.providerCount.toLocaleString('es-US')} proveedores y ${SCOPE.locationCount.toLocaleString('es-US')} ubicaciones.`),
        text: t(lang,
          `This directory covers Howard County, Maryland and nearby areas — ${SCOPE.zipCount} ZIP codes around Columbia, Ellicott City, and Fulton — with ${SCOPE.providerCount.toLocaleString('en-US')} providers at ${SCOPE.locationCount.toLocaleString('en-US')} locations. The data comes from the individual-market plan files and was last updated ${SCOPE.lastUpdated}. If you type a ZIP outside those areas, I'll let you know I don't cover it yet.`,
          `Este directorio cubre el condado de Howard, Maryland y alrededores — ${SCOPE.zipCount} códigos postales alrededor de Columbia, Ellicott City y Fulton — con ${SCOPE.providerCount.toLocaleString('es-US')} proveedores en ${SCOPE.locationCount.toLocaleString('es-US')} ubicaciones. Los datos vienen de los archivos del plan individual y se actualizaron por última vez el ${SCOPE.lastUpdated}. Si escribes un código postal fuera de esas zonas, te avisaré que aún no lo cubro.`),
      };
    case 'networks':
      return {
        speak: t(lang,
          'This directory lists 40 plan networks to browse, but as a guest you won\'t see whether a provider is in-network for your plan — that needs a sign-in, which this demo doesn\'t include.',
          'Este directorio lista 40 redes de planes para explorar, pero como invitado no verás si un proveedor está dentro de la red de tu plan — eso requiere iniciar sesión, algo que esta demo no incluye.'),
        text: t(lang,
          'The directory lets you pick from 40 plan networks — the big ones are the BlueChoice and BlueCross BlueShield networks, plus dental, Medicare Advantage, and Medicaid options. Because you\'re browsing as a guest, no provider shows an in-network badge; that check needs a signed-in member account, and sign-in isn\'t part of this demo. For a coverage question about your own plan, call the number on your member card.',
          'El directorio te permite elegir entre 40 redes de planes — las principales son las redes BlueChoice y BlueCross BlueShield, además de opciones dentales, Medicare Advantage y Medicaid. Como navegas como invitado, ningún proveedor muestra si está dentro de tu red; esa verificación requiere una cuenta de miembro, y el inicio de sesión no forma parte de esta demo. Para una pregunta sobre tu propio plan, llama al número de tu tarjeta de miembro.'),
      };
    case 'filters':
      return {
        speak: t(lang,
          'In the full directory you can filter by distance, sort by best match, distance, or name, and switch between a list and a map. The map pins sit on ZIP-code centers, not exact addresses.',
          'En el directorio completo puedes filtrar por distancia, ordenar por mejor coincidencia, distancia o nombre, y cambiar entre lista y mapa. Los marcadores del mapa están en el centro del código postal, no en la dirección exacta.'),
        text: t(lang,
          'In the full directory ("Browse the full directory" below, or say "go to the directory") you can open All Filters — distance, accepting new patients, gender, language, specialty, and more — sort by Best Match, Distance, or A–Z, and switch between List View and Map View. Map pins are placed at ZIP-code centers, because the plan data has no latitude/longitude per address. A few filters, like telehealth and office hours, aren\'t in the plan data, so the directory tells you that instead of filtering silently.',
          'En el directorio completo ("Ver el directorio completo" abajo, o di "ir al directorio") puedes abrir Todos los filtros — distancia, acepta pacientes nuevos, género, idioma, especialidad y más — ordenar por Mejor coincidencia, Distancia o A–Z, y cambiar entre Vista de lista y Vista de mapa. Los marcadores del mapa están en el centro del código postal, porque los datos del plan no tienen latitud/longitud por dirección. Algunos filtros, como telesalud y horarios, no están en los datos del plan, así que el directorio te lo dice en lugar de filtrar en silencio.'),
      };
    case 'reviews': {
      const rated = Object.values(ENRICHMENTS).filter((e) => e.rating);
      const example = rated[0];
      // Name comes from the dataset via the enrichment's NPI, never typed
      // from memory — the one rated provider in the data.
      const ratedProvider = example ? providers.find((p) => p.npi === example.npi) : undefined;
      const ratedName = ratedProvider ? displayName(ratedProvider.name, ratedProvider.type) : null;
      const ratingBit = example
        ? t(lang, `${example.rating!.average.toFixed(1)} from ${example.rating!.count} rating`, `${example.rating!.average.toFixed(1)} de ${example.rating!.count} calificación`)
        : '';
      return {
        speak: t(lang,
          'Ratings aren\'t part of the plan data, so almost every provider here says "Be the First to Review".',
          'Las calificaciones no forman parte de los datos del plan, así que casi todos los proveedores dicen "Sé el primero en opinar".'),
        text: t(lang,
          `Ratings aren't part of the plan data, so almost every provider here says "Be the First to Review" — this directory never invents a rating.${ratedName ? ` The one exception is ${ratedName} (${ratingBit}), whose rating was captured from the live directory on Dec 4, 2026 and is shown with its source.` : ''}`,
          `Las calificaciones no forman parte de los datos del plan, así que casi todos los proveedores dicen "Sé el primero en opinar" — este directorio nunca inventa una calificación.${ratedName ? ` La única excepción es ${ratedName} (${ratingBit}), cuya calificación se capturó del directorio en vivo el 4 de diciembre de 2026 y se muestra con su fuente.` : ''}`),
      };
    }
    case 'guest':
      return {
        speak: t(lang,
          'You don\'t need an account here — everything works as a guest. The trade-off is you won\'t see in-network status.',
          'No necesitas una cuenta aquí — todo funciona como invitado. La única diferencia es que no verás si un proveedor está dentro de tu red.'),
        text: t(lang,
          'You don\'t need an account — this whole directory works as a guest, exactly like choosing "Continue without signing in" on the real site. The trade-off: guest visitors never see whether a provider is in-network for their plan, and sign-in isn\'t part of this demo. Everything else — search, filters, map, profiles, calling, directions — works the same.',
          'No necesitas una cuenta — todo este directorio funciona como invitado, igual que elegir "Continuar sin iniciar sesión" en el sitio real. La única diferencia: los visitantes invitados nunca ven si un proveedor está dentro de la red de su plan, y el inicio de sesión no forma parte de esta demo. Todo lo demás — búsqueda, filtros, mapa, perfiles, llamadas, indicaciones — funciona igual.'),
      };
    case 'disclaimer':
      return {
        speak: t(lang,
          'This is an unofficial demo directory built from public plan data — not the official plan site.',
          'Este es un directorio de demostración no oficial, creado a partir de datos públicos del plan — no es el sitio oficial del plan.'),
        text: t(lang,
          'This is an unofficial demo directory built from public plan data (the individual-market provider files, last updated 2026-09-22). It is not the official plan website, and nothing here is medical advice — for care decisions, talk to your doctor, and for coverage questions, check your plan or call the number on your member card.',
          'Este es un directorio de demostración no oficial, creado a partir de datos públicos del plan (los archivos de proveedores del mercado individual, actualizados por última vez el 2026-09-22). No es el sitio web oficial del plan, y nada de esto es consejo médico — para decisiones de salud, habla con tu doctor, y para preguntas de cobertura, consulta tu plan o llama al número de tu tarjeta de miembro.'),
      };
    case 'general':
    default:
      return {
        speak: t(lang,
          'I\'m your Care Guide — I help you find doctors, dentists, urgent care, and more near you, by talking or typing.',
          'Soy tu guía de cuidado — te ayudo a encontrar doctores, dentistas, urgencias y más cerca de ti, hablando o escribiendo.'),
        text: t(lang,
          'I\'m your Care Guide. I help you find care near you — a primary care doctor, dentist, urgent care, therapist, or specialist — by talking or typing. Ask me "how many dentists near 21044?", "what\'s the phone number for the first one?", or "show me the map", and I\'ll answer from the real directory data. You can also ask me what this directory covers, what networks mean, or how the filters work.',
          'Soy tu guía de cuidado. Te ayudo a encontrar atención cerca de ti — un médico de cabecera, dentista, urgencias, terapeuta o especialista — hablando o escribiendo. Pregúntame "¿cuántos dentistas hay cerca de 21044?", "¿cuál es el teléfono del primero?" o "muéstrame el mapa", y responderé con los datos reales del directorio. También puedes preguntarme qué cubre este directorio, qué significan las redes o cómo funcionan los filtros.'),
      };
  }
}

// Re-exported for the UI: the guide's data scope, for the "what does this
// cover" answer and any other place that states it.
export function scopeSummary(lang: Lang): string {
  return t(lang,
    `${SCOPE.providerCount.toLocaleString('en-US')} providers at ${SCOPE.locationCount.toLocaleString('en-US')} locations across ${SCOPE.zipCount} ZIP codes, last updated ${SCOPE.lastUpdated}.`,
    `${SCOPE.providerCount.toLocaleString('es-US')} proveedores en ${SCOPE.locationCount.toLocaleString('es-US')} ubicaciones en ${SCOPE.zipCount} códigos postales, actualizado el ${SCOPE.lastUpdated}.`);
}
