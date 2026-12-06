// The conversational-assistant engine: everything the Care Guide does,
// shared by the full-page guide (VoiceGuide) and the floating dock
// (AssistantDock). The conversation itself lives in the session store
// (chatSession.ts) so it survives navigation; this hook owns the ephemeral
// parts — mic state, the speech queue, input text — and the turn-by-turn
// handling of every utterance.
//
// Turn flow (handleUserText): a ZIP anywhere in the utterance applies as
// the location first; then the new assistant intents (language switch,
// navigation, counts, lookups, site questions); then the existing guided
// flow (guideReply + presentResults). Speech never gates the UI: results
// are set before they are spoken, and the Gemini Live layer has a
// watchdog so a silent voice engine can never stall the guide.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Provider, ScoredProvider } from './data';
import { ZIP_CENTROIDS } from './data';
import { displayName, directionsUrl, endSentence, telHref, titleCase } from './format';
import {
  guideReply, greetingFor, parseInput,
  resolveNextSearch, resolveResultsSearch, speakFollowup,
  speakOneResult, speakResultsIntro,
} from './voice';
import type { Intent, Lang, SearchRequest, SpokenResult, VoiceStep } from './voice';
import { getStrings } from './i18n';
import type { UiStrings } from './i18n';
import {
  GeminiLiveVoice, liveVoiceSupported,
} from './geminiLive';
import type { MicState } from './geminiLive';
import {
  RecordFallback, TranscribeError, pickVoicePath, recordFallbackSupported,
  transcribeRecording,
} from './recordFallback';
import type { VoicePath } from './recordFallback';
import {
  getSession, pushSessionMessage, resetSession, subscribeSession, updateSession,
} from './chatSession';
import type { ChatSession, Suggestion } from './chatSession';
import {
  answerAbout, answerClosest, answerLookup, countAnswer,
  countProviders, findProvidersByName, runAssistantSearch,
  searchRequestToDirectory,
} from './assistant';
import type { AppState, Navigate } from '../App';

const PAGE_SIZE = 3;

function spokenResult(r: ScoredProvider): SpokenResult {
  return {
    name: displayName(r.provider.name, r.provider.type),
    specialty: titleCase(r.provider.specialties[0] || ''),
    distance: r.distance,
    phone: r.nearest.phone,
  };
}

export interface AssistantEngine {
  session: ChatSession;
  s: UiStrings;
  mic: MicState;
  interim: string;
  micNote: string | null;
  micSupported: boolean;
  /** True when voice input can work at all on this browser — Live
   * streaming OR the MediaRecorder fallback. The "can't listen" note is
   * only honest when this is false. */
  voiceAvailable: boolean;
  soundOn: boolean;
  input: string;
  speakingCard: number;
  zipOpen: boolean;
  zipDraft: string;
  locationLabel: string;
  setInput: (v: string) => void;
  setZipOpen: (v: boolean) => void;
  setZipDraft: (v: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  handleUserText: (raw: string) => void;
  onSuggestion: (sug: Suggestion) => void;
  onMicTap: () => void;
  onChipTap: (label: string) => void;
  startOver: () => void;
  toggleSound: () => void;
  applyZip: () => void;
  seeAllInDirectory: () => void;
  openProfile: (npi: string) => void;
}

export function useAssistantEngine({ providers, state, navigate, lang, onLangChange }: {
  providers: Provider[] | null;
  state: AppState;
  navigate: Navigate;
  lang: Lang;
  onLangChange: (l: Lang) => void;
}): AssistantEngine {
  const s = getStrings(lang);
  const session = useSyncExternalStore(subscribeSession, getSession);
  const [mic, setMic] = useState<MicState>('idle');
  const [interim, setInterim] = useState('');
  const [input, setInput] = useState('');
  const [soundOn, setSoundOn] = useState(true);
  const [speakingCard, setSpeakingCard] = useState(-1);
  const [zipDraft, setZipDraft] = useState('');
  const [zipOpen, setZipOpen] = useState(false);
  const [micNoteKind, setMicNoteKind] = useState<'noMic' | 'denied' | 'needsSetup' | 'voiceError' | 'transcribeError' | null>(null);
  const micNote = micNoteKind === 'noMic' ? s.noMicSupport
    : micNoteKind === 'denied' ? s.micDenied
    : micNoteKind === 'needsSetup' ? s.voiceNeedsSetup
    : micNoteKind === 'transcribeError' ? s.voiceTranscribeError
    : micNoteKind === 'voiceError' ? s.voiceError : null;

  const soundRef = useRef(true);
  const langRef = useRef(lang);
  // The one Gemini Live session for this mount. Created lazily on the
  // first mic tap so no token is minted and no socket opens before the
  // visitor asks to talk. Its events delegate through refs so they always
  // reach the latest handlers, not the render that created the session.
  const liveRef = useRef<GeminiLiveVoice | null>(null);
  const handleUserTextRef = useRef<(raw: string, opts?: { transcriptSource?: 'live' | 'fallback' }) => void>(() => undefined);
  const queueRef = useRef<{ text: string; cardIndex?: number }[]>([]);
  const queueDoneRef = useRef<(() => void) | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Latest props for handlers that run after a render (speech callbacks,
  // navigation actions). State that must survive unmount lives in the
  // session store, not in these refs.
  const stateRef = useRef(state);
  const providersRef = useRef(providers);
  const navigateRef = useRef(navigate);
  const onLangChangeRef = useRef(onLangChange);

  langRef.current = lang;
  soundRef.current = soundOn;
  stateRef.current = state;
  providersRef.current = providers;
  navigateRef.current = navigate;
  onLangChangeRef.current = onLangChange;

  const locationLabel = `${titleCase(state.location.city)}, MD ${state.location.zip}`;
  const micSupported = liveVoiceSupported();
  // Which voice input path this browser can use. The Live streaming path
  // is primary; the MediaRecorder fallback only engages where it is
  // unavailable (iPhone); 'none' means neither works.
  const voicePath: VoicePath = pickVoicePath({
    liveSupported: micSupported,
    recorderSupported: recordFallbackSupported(),
  });
  const voiceAvailable = voicePath !== 'none';
  // Mirrors of render state for handlers that run after a render (Live
  // session status callbacks, the recorder's auto-stop): they must see
  // the mic state and voice path as they are now, not as they were when
  // the session was created.
  const micRef = useRef(mic);
  micRef.current = mic;
  const voicePathRef = useRef(voicePath);
  voicePathRef.current = voicePath;
  // A fallback recording in flight: while true, the Live session is
  // speak-only and its status changes must not drive the mic state or
  // notes — the recording/transcription flow owns them.
  const fallbackRef = useRef<RecordFallback | null>(null);
  const fallbackActiveRef = useRef(false);

  /** What the mic returns to when a spoken reply finishes: back to live
   * listening while the Live session is open and capturing; back to idle
   * in fallback mode, where nothing is listening until the next tap. */
  function micAfterSpeech(): MicState {
    if (voicePathRef.current === 'record') return 'idle';
    return liveRef.current?.connected && !liveRef.current.isMuted ? 'listening' : 'idle';
  }

  function getLive(): GeminiLiveVoice {
    if (!liveRef.current) {
      liveRef.current = new GeminiLiveVoice({
        lang: langRef.current,
        // In fallback mode the session is speak-only: the browser cannot
        // stream mic audio to Live, so capture is off and the session
        // never reports 'unsupported' for a missing capture path.
        enableCapture: micSupported,
        events: {
          onStatus: (status) => {
            // Fallback mode: the Live session is speak-only. Its status
            // changes must never drive the mic state or notes — the
            // recording/transcription flow owns those, and a failed
            // session just means replies stay text-only.
            if (voicePathRef.current === 'record') return;
            switch (status) {
              case 'ready':
                setMicNoteKind(null);
                // Only take over from 'connecting': a 'ready' that lands
                // after the visitor moved on (typed a message, which
                // reset the mic to idle) must not yank them back into
                // 'listening'.
                if (micRef.current === 'connecting') {
                  setMic(liveRef.current?.isMuted ? 'idle' : 'listening');
                }
                break;
              case 'connecting':
              case 'reconnecting':
                setMic('connecting');
                break;
              case 'needs-setup':
                setMic('needs-setup');
                setMicNoteKind('needsSetup');
                break;
              case 'denied':
                setMic('denied');
                setMicNoteKind('denied');
                break;
              case 'unsupported':
                setMic('unsupported');
                setMicNoteKind('noMic');
                break;
              case 'unavailable':
                setMic('idle');
                setMicNoteKind('voiceError');
                break;
              case 'idle':
                setMic('idle');
                break;
            }
          },
          onInputTranscript: (t) => setInterim(t),
          onTurnComplete: (input) => {
            setInterim('');
            if (!input.trim()) return;
            setMic('thinking');
            handleUserTextRef.current(input);
          },
          onInterrupted: () => {
            // Visitor barged in over a reply: stop reading, listen.
            queueRef.current = [];
            queueDoneRef.current = null;
            setSpeakingCard(-1);
            setMic('listening');
          },
          onError: () => { /* status drives the note; nothing extra here */ },
        },
      });
    }
    return liveRef.current;
  }

  // --- Spoken output: a small queue so results are read one at a time,
  // highlighting the card currently being read. Each item is one SPEAK:
  // turn on the live session; the turn completes when Gemini finishes
  // speaking it (or after the session's watchdog, so audio can never
  // stall the guide). With no live session the reply is text-only and
  // the queue drains immediately — speech never gates the UI. ---
  function playNextInQueue() {
    const item = queueRef.current.shift();
    if (!item) {
      setSpeakingCard(-1);
      const done = queueDoneRef.current;
      queueDoneRef.current = null;
      // Back to listening while the live session is open and capturing;
      // back to idle in fallback mode, where nothing is listening until
      // the next tap.
      setMic(micAfterSpeech());
      done?.();
      return;
    }
    setSpeakingCard(item.cardIndex ?? -1);
    updateSession({ lastSpoken: item.text });
    liveRef.current?.speak(item.text, () => playNextInQueue());
  }

  function speakSequence(items: { text: string; cardIndex?: number }[], onDone?: () => void) {
    // Stop whatever is being spoken, then replace the queue. (The queue
    // is cleared BEFORE interrupting: the interrupted turn's onDone fires
    // playNextInQueue, which must find an empty queue, not the old one.)
    queueRef.current = [];
    queueDoneRef.current = null;
    liveRef.current?.interruptSpeech();
    if (!soundRef.current || items.length === 0) {
      setMic(micAfterSpeech());
      setSpeakingCard(-1);
      onDone?.();
      return;
    }
    if (!liveRef.current?.connected) {
      setMic('idle');
      setSpeakingCard(-1);
      onDone?.();
      return;
    }
    queueRef.current = [...items];
    queueDoneRef.current = onDone ?? null;
    setMic('speaking');
    playNextInQueue();
  }

  function stopAllSpeech() {
    queueRef.current = [];
    queueDoneRef.current = null;
    liveRef.current?.interruptSpeech();
    setMic(micAfterSpeech());
    setSpeakingCard(-1);
  }

  // End the live session when this mount goes away (e.g. the user
  // navigated to another view). The conversation itself is in the session
  // store and survives; only the voice session ends.
  useEffect(() => () => { liveRef.current?.disconnect(); }, []);

  function setStepBoth(v: VoiceStep) {
    updateSession({ step: v });
  }

  // --- Search (reuses the shared search; see assistant.ts) ---
  function runSearch(req: SearchRequest, geo: { lat: number; lng: number }) {
    if (!providersRef.current) return { results: [] as ScoredProvider[], notices: [] as string[] };
    return runAssistantSearch(providersRef.current, req, geo);
  }

  function suggestionsForResults(total: number, shownCount: number, langNow: Lang): Suggestion[] {
    const out: Suggestion[] = [];
    if (shownCount < total) {
      out.push({ label: langNow === 'es' ? 'Muéstrame algunos más' : 'Show me a few more', phrase: langNow === 'es' ? 'siguiente' : 'next', action: 'next' });
    }
    out.push({ label: langNow === 'es' ? 'Llama al más cercano' : 'Call the closest one', phrase: langNow === 'es' ? 'llamar' : 'call', action: 'callFirst' });
    out.push({ label: langNow === 'es' ? '¿Cómo llego?' : 'How do I get there?', phrase: langNow === 'es' ? 'direcciones' : 'directions', action: 'directionsFirst' });
    out.push({ label: langNow === 'es' ? 'Ver todos en el directorio' : 'See all in the directory', phrase: langNow === 'es' ? 'ver todos' : 'see all', action: 'seeAll' });
    out.push({ label: langNow === 'es' ? 'Un poco más cerca de casa' : 'A little closer to home', phrase: langNow === 'es' ? 'más cerca' : 'nearer' });
    out.push({ label: langNow === 'es' ? 'Puedo ir más lejos' : 'I’m happy to go farther', phrase: langNow === 'es' ? 'más lejos' : 'farther' });
    return out;
  }

  function loadResults(req: SearchRequest, geo: { lat: number; lng: number }): ScoredProvider[] {
    const { results: found, notices: foundNotices } = runSearch(req, geo);
    const show = Math.min(PAGE_SIZE, found.length);
    updateSession({
      results: found,
      notices: foundNotices,
      shown: show,
      step: 'followup',
      lastMentionedIndex: found.length > 0 ? 0 : -1,
      suggestions: suggestionsForResults(found.length, show, langRef.current),
    });
    return found;
  }

  function presentResults(req: SearchRequest, geo: { lat: number; lng: number }) {
    const found = loadResults(req, geo);
    const label = req.categoryLabel || req.specialty || req.query || (langRef.current === 'es' ? 'proveedores' : 'providers');
    const radius = req.radius ?? getSession().active.radius ?? 10;
    const show = Math.min(PAGE_SIZE, found.length);
    const intro = speakResultsIntro(found.length, show, label, radius, langRef.current);
    const follow = speakFollowup(found.length, show, langRef.current);
    pushSessionMessage('guide', `${intro} ${follow}`);
    const items: { text: string; cardIndex?: number }[] = [{ text: intro }];
    found.slice(0, show).forEach((r, i) => {
      items.push({ text: speakOneResult(spokenResult(r), i + 1, langRef.current), cardIndex: i });
    });
    if (found.length > 0) items.push({ text: follow });
    speakSequence(items);
  }

  function dialResult(r: ScoredProvider, langNow: Lang) {
    const text = langNow === 'es' ? 'Llamando ahora.' : 'Calling now.';
    pushSessionMessage('guide', text);
    speakSequence([{ text }], () => {
      window.location.href = telHref(r.nearest.phone);
    });
  }

  function directionsResult(r: ScoredProvider, langNow: Lang) {
    const text = langNow === 'es'
      ? 'Abriendo las indicaciones.'
      : 'Opening directions.';
    pushSessionMessage('guide', text);
    speakSequence([{ text }], () => {
      window.open(directionsUrl(r.nearest.address, r.nearest.city, r.nearest.state, r.nearest.zip), '_blank', 'noopener');
    });
  }

  function seeAllInDirectory() {
    const active = getSession().active;
    const dir = searchRequestToDirectory(active, 'list');
    pushSessionMessage('guide', langRef.current === 'es'
      ? 'Aquí están todos los resultados en el directorio.'
      : 'Here they all are in the directory.');
    navigateRef.current({ view: 'results', categoryId: dir.categoryId, categoryLabel: dir.categoryLabel, query: dir.query, radius: dir.radius, sort: dir.sort, page: 1, searchView: 'list' });
  }

  function openProfile(npi: string) {
    // Carry the chat's current search in the app state, so the profile's
    // "Back to search results" returns to the list the chat was showing
    // (e.g. the 2 dentists) instead of the unfiltered directory. With no
    // chat search active the mapping is empty, so behaviour is unchanged.
    // (Browser-back via the URL still loses it: profile URLs don't serialise
    // the search — only the in-app back link carries it.)
    const dir = searchRequestToDirectory(getSession().active, 'list');
    navigateRef.current({ ...dir, view: 'profile', npi });
  }

  // --- Lookup target resolution ---
  // An ordinal ("the second one") resolves against the results on screen;
  // a name resolves against the whole dataset; with neither, the last
  // provider the guide mentioned (or the first result) is the subject.
  type LookupTarget =
    | { ok: true; provider: Provider; index: number }
    | { ok: false; reason: 'none' | 'ambiguous'; candidates?: { provider: Provider; score: number }[] };

  function resolveLookupTarget(intent: Intent): LookupTarget {
    const sess = getSession();
    if (intent.ordinal !== undefined && sess.results?.[intent.ordinal]) {
      return { ok: true, provider: sess.results[intent.ordinal].provider, index: intent.ordinal };
    }
    if (intent.nameQuery && providersRef.current) {
      const matches = findProvidersByName(providersRef.current, intent.nameQuery);
      if (matches.length === 1) return { ok: true, provider: matches[0].provider, index: -1 };
      if (matches.length > 1) return { ok: false, reason: 'ambiguous', candidates: matches };
      return { ok: false, reason: 'none' };
    }
    if (sess.results && sess.results.length > 0) {
      const idx = sess.lastMentionedIndex >= 0 ? sess.lastMentionedIndex : 0;
      return { ok: true, provider: sess.results[idx].provider, index: idx };
    }
    return { ok: false, reason: 'none' };
  }

  function suggestionsForProvider(langNow: Lang): Suggestion[] {
    return [
      { label: langNow === 'es' ? 'Ver perfil' : 'View profile', phrase: langNow === 'es' ? 'ver perfil' : 'view profile', action: 'profileMentioned' },
      { label: langNow === 'es' ? 'Llamar' : 'Call', phrase: langNow === 'es' ? 'llamar' : 'call', action: 'callMentioned' },
      { label: langNow === 'es' ? 'Indicaciones' : 'Directions', phrase: langNow === 'es' ? 'direcciones' : 'directions', action: 'directionsMentioned' },
    ];
  }

  function answerWithProvider(kind: 'phone' | 'address' | 'accepting', target: { provider: Provider; index: number }, geo: { lat: number; lng: number }) {
    const ans = answerLookup(kind, target.provider, geo, langRef.current);
    if (target.index >= 0) updateSession({ lastMentionedIndex: target.index });
    pushSessionMessage('guide', ans.text);
    updateSession({ suggestions: suggestionsForProvider(langRef.current) });
    speakSequence([{ text: ans.speak }]);
  }

  function replyNotFound(nameQuery: string | undefined, langNow: Lang) {
    const nameBit = nameQuery ? ` "${titleCase(nameQuery)}"` : '';
    const reply = langNow === 'es'
      ? `No encontré un proveedor llamado${nameBit} en este directorio. ¿Puedes decirme el nombre de otra forma, o buscar por tipo de atención?`
      : `I couldn't find a provider named${nameBit} in this directory. Could you say the name another way, or search by the kind of care you need?`;
    pushSessionMessage('guide', reply);
    updateSession({ suggestions: [] });
    speakSequence([{ text: reply }]);
  }

  function replyAmbiguous(candidates: { provider: Provider; score: number }[], langNow: Lang) {
    const names = candidates.slice(0, 3).map((c) => displayName(c.provider.name, c.provider.type)).join(', ');
    const reply = langNow === 'es'
      ? `Encontré varios: ${names}. ¿A cuál te refieres?`
      : `I found a few that match: ${names}. Which one did you mean?`;
    pushSessionMessage('guide', reply);
    speakSequence([{ text: reply }]);
  }

  // --- Conversation ---
  // `opts.transcriptSource` marks where a transcript came from, for
  // debugging only — it is stored on the user message in the session
  // store and never shown to the visitor. Live transcripts pass nothing
  // (undefined); fallback transcripts pass 'fallback'.
  function handleUserText(raw: string, opts?: { transcriptSource?: 'live' | 'fallback' }) {
    const text = raw.trim();
    if (!text) return;
    pushSessionMessage('user', text, opts?.transcriptSource);
    if (opts?.transcriptSource === 'fallback') {
      console.debug('[care-guide] transcript via MediaRecorder fallback');
    }
    const intent: Intent = parseInput(text, langRef.current);
    const sess = getSession();
    const results = sess.results;

    // A ZIP anywhere in the utterance applies as the search location FIRST
    // (e.g. "primary care doctor in 21044" keeps both the care type and
    // the ZIP). Only the 18 dataset ZIPs have centroids to measure against.
    // The rest of this function uses the effective location, not the stale
    // state.location prop, because navigate() updates that prop only on
    // the next render.
    let effectiveGeo = stateRef.current.location.geo;
    let effectiveLocationLabel = `${titleCase(stateRef.current.location.city)}, MD ${stateRef.current.location.zip}`;
    if (intent.zip) {
      const c = ZIP_CENTROIDS[intent.zip];
      if (!c) {
        const reply = langRef.current === 'es'
          ? `Todavía no tengo proveedores para el código ${intent.zip} — este directorio cubre el condado de Howard y alrededores, como Columbia, Ellicott City y Fulton. ¿Puedes probar con uno de esos?`
          : `I don't have providers listed for ZIP ${intent.zip} yet — this directory covers Howard County and nearby areas like Columbia, Ellicott City, and Fulton. Could you try one of those?`;
        pushSessionMessage('guide', reply);
        speakSequence([{ text: reply }]);
        return;
      }
      effectiveGeo = { lat: c.lat, lng: c.lng };
      effectiveLocationLabel = `${titleCase(c.city)}, MD ${intent.zip}`;
      if (intent.zip !== stateRef.current.location.zip) {
        navigateRef.current({ location: { zip: intent.zip, city: c.city, geo: effectiveGeo } }, true);
      }
    }

    // --- Language switch ("switch to Spanish") ---
    if (intent.kind === 'language' && intent.languageTarget) {
      const target = intent.languageTarget;
      onLangChangeRef.current(target);
      const reply = target === 'es'
        ? 'Claro — ahora hablamos en español. ¿Qué tipo de atención buscas?'
        : 'Of course — switching to English. What kind of care are you looking for?';
      pushSessionMessage('guide', reply);
      speakSequence([{ text: reply }]);
      return;
    }

    // --- Navigation ("show me the map", "go to the directory",
    // "open the first one's profile", "back to the guide") ---
    if (intent.kind === 'navigate') {
      handleNavigate(intent);
      return;
    }

    // --- Counts ("how many dentists near 21044?") ---
    if (intent.kind === 'count') {
      const merged: SearchRequest = { ...getSession().active, ...(intent.search ?? {}), radius: intent.search?.radius ?? getSession().active.radius ?? 10 };
      if (!providersRef.current) {
        pushSessionMessage('guide', langRef.current === 'es' ? 'Todavía estoy cargando los datos — inténtalo de nuevo en un momento.' : 'I\'m still loading the provider data — try again in a moment.');
        return;
      }
      const { total, label } = countProviders(providersRef.current, merged, effectiveGeo);
      updateSession({ active: merged });
      const ans = countAnswer(total, label, merged.radius ?? 10, effectiveLocationLabel, langRef.current);
      pushSessionMessage('guide', ans.text);
      updateSession({
        suggestions: total > 0
          ? [
            { label: langRef.current === 'es' ? 'Muéstrame algunos más' : 'Show me a few more', phrase: langRef.current === 'es' ? 'muéstralos' : 'show them', action: 'showResults' },
            { label: langRef.current === 'es' ? 'Ver todos en el directorio' : 'See all in the directory', phrase: langRef.current === 'es' ? 'ver todos' : 'see all', action: 'seeAll' },
            { label: langRef.current === 'es' ? 'Puedo ir más lejos' : 'I’m happy to go farther', phrase: langRef.current === 'es' ? 'más lejos' : 'farther' },
          ]
          : [{ label: langRef.current === 'es' ? 'Puedo ir más lejos' : 'I’m happy to go farther', phrase: langRef.current === 'es' ? 'más lejos' : 'farther' }],
      });
      speakSequence([{ text: ans.speak }]);
      return;
    }

    // --- Lookups ("what's the phone number for the first one?",
    // "is Tin M Oo accepting new patients?", "which is closest?") ---
    if (intent.kind === 'lookup') {
      handleLookup(intent, effectiveGeo);
      return;
    }

    // --- Site questions ("what does this cover?", "what networks…?") ---
    if (intent.kind === 'about' && intent.aboutTopic) {
      const ans = answerAbout(intent.aboutTopic, langRef.current, providersRef.current ?? []);
      pushSessionMessage('guide', ans.text);
      updateSession({ suggestions: [] });
      speakSequence([{ text: ans.speak }]);
      return;
    }

    // ZIP-only utterance: the location is already applied above; decide
    // what the search does next.
    if (intent.kind === 'location') {
      const merged = { ...(getSession().pending ?? getSession().active), ...(intent.search ?? {}) };
      const hasSearch = !!(merged.categoryId || merged.specialty || merged.query);
      if (hasSearch && (getSession().step === 'results' || getSession().step === 'followup')) {
        // Location was already confirmed and results are on screen: move
        // the search to the new ZIP right away.
        updateSession({ active: merged, pending: null });
        presentResults(merged, effectiveGeo);
        return;
      }
      if (hasSearch && intent.search) {
        // A new ZIP plus a care type in this utterance: keep the search
        // pending and confirm the new area before running it.
        updateSession({ pending: merged });
        const label = merged.categoryLabel || merged.specialty || merged.query || '';
        const reply = langRef.current === 'es'
          ? `Entendido — ${label}. Buscaré cerca de ${effectiveLocationLabel}. ¿Es la zona correcta?`
          : `Got it — ${label}. I'll look near ${effectiveLocationLabel}. Is that the right area?`;
        pushSessionMessage('guide', reply);
        speakSequence([{ text: reply }]);
        setStepBoth('confirmLocation');
        return;
      }
      if (hasSearch) {
        // ZIP only, with a search already pending (e.g. a new ZIP at
        // confirmLocation): run it now near the new location.
        updateSession({ active: merged, pending: null });
        presentResults(merged, effectiveGeo);
        return;
      }
      const reply = langRef.current === 'es'
        ? `Gracias — buscaré cerca de ${effectiveLocationLabel}. ¿Qué tipo de atención necesitas?`
        : `Thanks — I'll look near ${effectiveLocationLabel}. What kind of care do you need?`;
      pushSessionMessage('guide', reply);
      speakSequence([{ text: reply }]);
      setStepBoth('askCare');
      return;
    }

    // "Call the first/second one" and "directions to the second one" work
    // whenever results are on screen, in any step — not only in the
    // follow-up step the guided flow used to require.
    if (intent.kind === 'command' && (intent.command === 'call' || intent.command === 'directions')) {
      if (results && results.length > 0) {
        const idx = intent.ordinal ?? 0;
        const target = results[Math.min(idx, results.length - 1)];
        updateSession({ lastMentionedIndex: Math.min(idx, results.length - 1) });
        if (intent.command === 'call') dialResult(target, langRef.current);
        else directionsResult(target, langRef.current);
        return;
      }
      const reply = langRef.current === 'es'
        ? 'Todavía no tengo resultados — dime qué tipo de atención necesitas primero.'
        : 'I don\'t have any results yet — tell me what kind of care you need first.';
      pushSessionMessage('guide', reply);
      speakSequence([{ text: reply }]);
      return;
    }

    // "Show them" after a count (or any time a search is ready): list the
    // closest providers for the pending/active search — the same action the
    // "Show them" suggestion button runs. Typed and tapped must agree.
    // Before this fix the typed phrase fell through to providerName
    // ("show them" as a name query), so "yes" then searched for it
    // literally and returned 0 providers.
    if (intent.kind === 'command' && intent.command === 'showResults') {
      const ready = resolveNextSearch(getSession().pending, getSession().active, false);
      if (ready) {
        updateSession({ active: ready, pending: null });
        presentResults(ready, effectiveGeo);
        return;
      }
      // No search ready: fall through to guideReply, which asks what kind
      // of care is needed.
    }

    // Refinements while looking at results: narrow in place, don't restart.
    if ((getSession().step === 'results' || getSession().step === 'followup') && intent.refinementOnly) {
      const merged = { ...getSession().active, ...intent.search };
      updateSession({ active: merged });
      presentResults(merged, effectiveGeo);
      return;
    }

    const ctx = {
      step: getSession().step,
      locationLabel: effectiveLocationLabel,
      radius: getSession().active.radius ?? 10,
      resultsTotal: results?.length ?? 0,
      shownCount: getSession().shown,
      searchLabel: getSession().active.categoryLabel || getSession().active.specialty || '',
      lastSpoken: getSession().lastSpoken,
    };
    const turn = guideReply(intent, ctx, langRef.current);

    if (intent.kind === 'command' && intent.command === 'stop') {
      stopAllSpeech();
      pushSessionMessage('guide', turn.text);
      return;
    }
    if (intent.kind === 'command' && intent.command === 'next') {
      if (results && results.length > 0) {
        // Capture the old shown count BEFORE updating the session: the
        // store updates synchronously, so reading it afterwards would
        // slice an empty range.
        const oldShown = getSession().shown;
        const nextShown = Math.min(results.length, oldShown + PAGE_SIZE);
        const newItems = results.slice(oldShown, nextShown);
        updateSession({ shown: nextShown, suggestions: suggestionsForResults(results.length, nextShown, langRef.current) });
        const follow = speakFollowup(results.length, nextShown, langRef.current);
        pushSessionMessage('guide', follow);
        const items: { text: string; cardIndex?: number }[] = [];
        newItems.forEach((r, i) => {
          items.push({ text: speakOneResult(spokenResult(r), oldShown + i + 1, langRef.current), cardIndex: oldShown + i });
        });
        items.push({ text: follow });
        speakSequence(items);
        return;
      }
      // No results on screen yet, but a search is pending/active: run it
      // instead of announcing "next" results that don't exist.
      const nextSearch = resolveNextSearch(getSession().pending, getSession().active, results !== null);
      if (nextSearch) {
        updateSession({ active: nextSearch, pending: null });
        presentResults(nextSearch, effectiveGeo);
        return;
      }
      // No results and no search to run: fall through to guideReply, which
      // asks what kind of care is needed.
    }
    if (turn.action === 'callFirst' && results?.[0]) {
      pushSessionMessage('guide', turn.text);
      speakSequence([{ text: turn.speak }], () => {
        window.location.href = telHref(results[0].nearest.phone);
      });
      return;
    }
    if (turn.action === 'directionsFirst' && results?.[0]) {
      pushSessionMessage('guide', turn.text);
      speakSequence([{ text: turn.speak }], () => {
        const r = results[0];
        window.open(directionsUrl(r.nearest.address, r.nearest.city, r.nearest.state, r.nearest.zip), '_blank', 'noopener');
      });
      return;
    }

    // The results step ALWAYS runs a search, with the pending/active search
    // merged in. A bare "yes" at confirmLocation returns a turn with no
    // search of its own — without this merge nothing ever ran, the step
    // became 'results' with results still null, and no cards ever rendered.
    if (turn.step === 'results') {
      const merged = resolveResultsSearch(getSession().pending, getSession().active, turn.search);
      updateSession({ active: merged, pending: null });
      // The guide's "yes" turn has empty speak/text: presentResults speaks
      // the results intro instead (see voice.ts).
      presentResults(merged, effectiveGeo);
      return;
    }
    if (turn.search) {
      updateSession({ pending: { ...(getSession().pending ?? {}), ...turn.search } });
    }
    setStepBoth(turn.step);
    pushSessionMessage('guide', turn.text);
    if (turn.speak) speakSequence([{ text: turn.speak }]);
  }

  // The live session's turn-complete handler calls through this ref, so it
  // always reaches the latest handleUserText, not the render that created
  // the session.
  handleUserTextRef.current = handleUserText;

  function handleNavigate(intent: Intent) {
    const target = intent.navigateTarget;
    const langNow = langRef.current;
    if (target === 'guide') {
      pushSessionMessage('guide', langNow === 'es' ? 'De vuelta con tu guía.' : 'Back with your guide.');
      navigateRef.current({ view: 'voice' });
      return;
    }
    if (target === 'directory') {
      pushSessionMessage('guide', langNow === 'es' ? 'Abriendo el directorio completo.' : 'Opening the full directory.');
      navigateRef.current({ view: 'home' });
      return;
    }
    if (target === 'map' || target === 'results') {
      const dir = searchRequestToDirectory(getSession().active, target === 'map' ? 'map' : 'list');
      pushSessionMessage('guide', target === 'map'
        ? (langNow === 'es' ? 'Abriendo el mapa con tus resultados.' : 'Opening the map with your results.')
        : (langNow === 'es' ? 'Aquí están todos los resultados en el directorio.' : 'Here they all are in the directory.'));
      navigateRef.current({
        view: 'results',
        categoryId: dir.categoryId, categoryLabel: dir.categoryLabel, query: dir.query,
        radius: dir.radius, sort: dir.sort, page: 1, searchView: dir.searchView,
      });
      return;
    }
    if (target === 'profile') {
      // Ordinal ("open the first one's profile") or name ("show the
      // profile for Tin M Oo"); with neither, the last mentioned provider.
      const sess = getSession();
      if (intent.ordinal !== undefined && sess.results?.[intent.ordinal]) {
        const r = sess.results[intent.ordinal];
        updateSession({ lastMentionedIndex: intent.ordinal });
        pushSessionMessage('guide', langNow === 'es'
          ? `Abriendo el perfil de ${endSentence(displayName(r.provider.name, r.provider.type))}`
          : `Opening the profile for ${endSentence(displayName(r.provider.name, r.provider.type))}`);
        openProfile(r.provider.npi);
        return;
      }
      if (intent.nameQuery && providersRef.current) {
        const matches = findProvidersByName(providersRef.current, intent.nameQuery);
        if (matches.length === 1) {
          pushSessionMessage('guide', langNow === 'es'
            ? `Abriendo el perfil de ${endSentence(displayName(matches[0].provider.name, matches[0].provider.type))}`
            : `Opening the profile for ${endSentence(displayName(matches[0].provider.name, matches[0].provider.type))}`);
          openProfile(matches[0].provider.npi);
          return;
        }
        if (matches.length > 1) { replyAmbiguous(matches, langNow); return; }
        replyNotFound(intent.nameQuery, langNow);
        return;
      }
      if (sess.results && sess.results.length > 0) {
        const idx = sess.lastMentionedIndex >= 0 ? sess.lastMentionedIndex : 0;
        const r = sess.results[idx];
        pushSessionMessage('guide', langNow === 'es'
          ? `Abriendo el perfil de ${endSentence(displayName(r.provider.name, r.provider.type))}`
          : `Opening the profile for ${endSentence(displayName(r.provider.name, r.provider.type))}`);
        openProfile(r.provider.npi);
        return;
      }
      const reply = langNow === 'es'
        ? 'Todavía no tengo resultados — dime qué tipo de atención necesitas primero.'
        : 'I don\'t have any results yet — tell me what kind of care you need first.';
      pushSessionMessage('guide', reply);
      speakSequence([{ text: reply }]);
      return;
    }
  }

  function handleLookup(intent: Intent, geo: { lat: number; lng: number }) {
    const langNow = langRef.current;
    if (intent.lookupKind === 'closest') {
      const sess = getSession();
      if (sess.results && sess.results.length > 0) {
        const ans = answerClosest(sess.results, langNow);
        updateSession({ lastMentionedIndex: 0, suggestions: suggestionsForProvider(langNow) });
        pushSessionMessage('guide', ans.text);
        speakSequence([{ text: ans.speak }]);
        return;
      }
      // No results yet, but a search is ready: load it silently (no
      // results intro — the closest answer IS the reply), then answer.
      const active = sess.active;
      if (active.categoryId || active.specialty || active.query) {
        const found = loadResults(active, geo);
        if (found.length > 0) {
          const ans = answerClosest(found, langNow);
          updateSession({ lastMentionedIndex: 0, suggestions: suggestionsForProvider(langNow) });
          pushSessionMessage('guide', ans.text);
          speakSequence([{ text: ans.speak }]);
        }
        return;
      }
      const reply = langNow === 'es'
        ? 'Todavía no tengo resultados — dime qué tipo de atención necesitas primero.'
        : 'I don\'t have any results yet — tell me what kind of care you need first.';
      pushSessionMessage('guide', reply);
      speakSequence([{ text: reply }]);
      return;
    }
    const target = resolveLookupTarget(intent);
    if (!target.ok) {
      if (target.reason === 'ambiguous' && target.candidates) { replyAmbiguous(target.candidates, langNow); return; }
      replyNotFound(intent.nameQuery, langNow);
      return;
    }
    answerWithProvider(intent.lookupKind!, target, geo);
  }

  function onSuggestion(sug: Suggestion) {
    switch (sug.action) {
      case 'showResults': {
        const sess = getSession();
        presentResults(sess.active, stateRef.current.location.geo);
        return;
      }
      case 'seeAll':
        seeAllInDirectory();
        return;
      case 'next':
      case 'callFirst':
      case 'directionsFirst':
      case 'profileMentioned':
      case 'callMentioned':
      case 'directionsMentioned': {
        const sess = getSession();
        const results = sess.results;
        if (sug.action === 'next') { handleUserText(langRef.current === 'es' ? 'siguiente' : 'next'); return; }
        if (sug.action === 'profileMentioned') {
          const idx = sess.lastMentionedIndex >= 0 ? sess.lastMentionedIndex : 0;
          if (results?.[idx]) openProfile(results[idx].provider.npi);
          return;
        }
        if (sug.action === 'callFirst' && results?.[0]) { dialResult(results[0], langRef.current); return; }
        if (sug.action === 'directionsFirst' && results?.[0]) { directionsResult(results[0], langRef.current); return; }
        if (sug.action === 'callMentioned' && results) {
          const idx = sess.lastMentionedIndex >= 0 ? sess.lastMentionedIndex : 0;
          if (results[idx]) dialResult(results[idx], langRef.current);
          return;
        }
        if (sug.action === 'directionsMentioned' && results) {
          const idx = sess.lastMentionedIndex >= 0 ? sess.lastMentionedIndex : 0;
          if (results[idx]) directionsResult(results[idx], langRef.current);
          return;
        }
        return;
      }
      case 'startOver':
        startOver();
        return;
      default:
        handleUserText(sug.phrase);
        return;
    }
  }

  function onMicTap() {
    const live = getLive();
    if (mic === 'speaking') {
      stopAllSpeech();
      return;
    }
    // A fallback recording in progress: tap stops it, transcribes it,
    // and feeds the transcript into the conversation.
    if (fallbackRef.current) {
      stopFallbackRecording();
      return;
    }
    if (mic === 'transcribing') return; // transcription in flight
    if (mic === 'connecting') return; // a connect is already in flight
    // Fallback mode (no Live capture on this browser): Talk always
    // starts a recording — never "resume live listening", which does
    // not exist here.
    if (voicePath === 'record') {
      void startFallbackRecording();
      return;
    }
    if (mic === 'listening') {
      // Pause the mic, keep the session: tap again to resume talking.
      live.setMuted(true);
      setMic('idle');
      return;
    }
    if (mic === 'idle' && live.connected) {
      // Session is open but paused: resume listening.
      live.setMuted(false);
      setMic('listening');
      return;
    }
    if (mic === 'denied' && live.connected) {
      // The visitor may have enabled the mic since the denial: retry
      // capture on the live session.
      live.retryCapture();
      setMic('connecting');
      return;
    }
    if (voicePath === 'none') {
      // Neither voice path works on this browser: answer visibly.
      setMicNoteKind('noMic');
      inputRef.current?.focus();
      return;
    }
    setMicNoteKind(null);
    setInterim('');
    live.unlockAudio(); // iOS gesture: unlock <audio> playback here
    live.setMuted(false);
    setMic('connecting');
    void live.connect();
  }

  // --- MediaRecorder fallback (browsers without Live capture, e.g. iPhone) ---
  //
  // Tap Talk -> record with MediaRecorder -> tap again (or 30 s max)
  // -> POST the recording to /api/transcribe (Gemini) -> feed the
  // transcript into the same handleUserText pipeline as a Live
  // transcript. The reply is still spoken by the Live session: it is
  // opened here, at record start, so it is ready by the time the
  // transcript is back — in fallback mode the session is speak-only
  // (enableCapture: false), never a capture path. No Web Audio
  // anywhere: MediaRecorder is not the Web Audio API.
  async function startFallbackRecording() {
    if (fallbackRef.current) return; // already recording
    setMicNoteKind(null);
    setInterim('');
    fallbackActiveRef.current = true;
    const live = getLive();
    live.unlockAudio(); // iOS gesture: unlock <audio> playback here
    if (!live.connected) void live.connect();
    setMic('listening');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      fallbackActiveRef.current = false;
      const name = (e as Error)?.name ?? '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setMic('denied');
        setMicNoteKind('denied');
      } else {
        setMic('unsupported');
        setMicNoteKind('noMic');
      }
      return;
    }
    const rec = new RecordFallback();
    fallbackRef.current = rec;
    let blob: Blob;
    try {
      blob = await rec.record(stream);
    } catch {
      fallbackRef.current = null;
      fallbackActiveRef.current = false;
      setMic('idle');
      setMicNoteKind('voiceError');
      return;
    } finally {
      stream.getTracks().forEach((t) => t.stop());
    }
    fallbackRef.current = null;
    if (blob.size === 0) {
      fallbackActiveRef.current = false;
      setMic('idle');
      setMicNoteKind('transcribeError');
      return;
    }
    setMic('transcribing');
    let transcript: string;
    try {
      transcript = (await transcribeRecording(blob, langRef.current)).transcript;
    } catch (e) {
      fallbackActiveRef.current = false;
      setMic('idle');
      setMicNoteKind(
        e instanceof TranscribeError && e.kind === 'not-configured' ? 'needsSetup' : 'transcribeError',
      );
      return;
    }
    fallbackActiveRef.current = false;
    if (!transcript.trim()) {
      setMic('idle');
      setMicNoteKind('transcribeError');
      return;
    }
    setMic('thinking');
    handleUserTextRef.current(transcript, { transcriptSource: 'fallback' });
  }

  function stopFallbackRecording() {
    fallbackRef.current?.stop();
  }

  function startOver() {
    stopAllSpeech();
    liveRef.current?.disconnect();
    resetSession();
    updateSession({ greeted: true });
    const g = greetingFor(new Date().getHours(), langRef.current);
    pushSessionMessage('guide', g.text);
    updateSession({ step: 'askCare', suggestions: [] });
    speakSequence([{ text: g.speak }]);
  }

  function toggleSound() {
    if (soundOn) {
      stopAllSpeech();
      setSoundOn(false);
    } else {
      setSoundOn(true);
    }
  }

  function applyZip() {
    const zip = zipDraft.trim();
    if (/^\d{5}$/.test(zip)) {
      setZipOpen(false);
      setZipDraft('');
      handleUserText(zip);
    }
  }

  // Greeting on first mount of the first assistant instance. Later mounts
  // (navigating between the guide page and the dock) find the conversation
  // already started and do not greet again. The greeting is text-only
  // until the visitor taps the mic: spoken replies come from the live
  // session, and no session exists before the first tap.
  useEffect(() => {
    if (getSession().greeted) return;
    updateSession({ greeted: true });
    const g = greetingFor(new Date().getHours(), langRef.current);
    pushSessionMessage('guide', g.text);
    updateSession({ step: 'askCare' });
    speakSequence([{ text: g.speak }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When the language changes after mount, greet again in the new language
  // (the mount greeting and any earlier bubbles stay as they were). The
  // step is left alone — only the greeting is re-issued, in the new language.
  // The live session picks the language up on its next connect.
  const langSeenRef = useRef(false);
  useEffect(() => {
    if (!langSeenRef.current) { langSeenRef.current = true; return; }
    liveRef.current?.setLang(langRef.current);
    const g = greetingFor(new Date().getHours(), langRef.current);
    pushSessionMessage('guide', g.text);
    speakSequence([{ text: g.speak }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  return {
    session,
    s,
    mic,
    interim,
    micNote,
    micSupported,
    voiceAvailable,
    soundOn,
    input,
    speakingCard,
    zipOpen,
    zipDraft,
    locationLabel,
    setInput,
    setZipOpen,
    setZipDraft,
    inputRef,
    handleUserText,
    onSuggestion,
    onMicTap,
    onChipTap: (label: string) => handleUserText(label),
    startOver,
    toggleSound,
    applyZip,
    seeAllInDirectory,
    openProfile,
  };
}
