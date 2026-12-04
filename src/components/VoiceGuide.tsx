// Voice-first home: a warm conversational guide ("Care Guide") that talks
// the user through finding care. SpeechRecognition listens, speechSynthesis
// speaks every reply out loud (the Nov 2025 prototype failed exactly here:
// transcription only, no spoken reply — this screen never does that).
// Everything the voice can do is also tappable/typable, so a browser without
// speech support still works fully.
import { useEffect, useRef, useState } from 'react';
import type { Provider, ScoredProvider, SearchFilters } from '../lib/data';
import {
  BROWSE_CATEGORIES, DEFAULT_FILTERS, ENRICHMENTS, ZIP_CENTROIDS,
  applyFilters, isPCP, isVirtual, primarySpecialty,
} from '../lib/data';
import { displayName, directionsUrl, telHref, titleCase } from '../lib/format';
import {
  QUICK_CHIPS, VOICE_LOGIC_VERSION, guideReply, greetingFor, parseInput,
  resolveNextSearch, resolveResultsSearch, speakFollowup,
  speakOneResult, speakResultsIntro,
} from '../lib/voice';
import type { Intent, Lang, SearchRequest, SpokenResult, VoiceStep } from '../lib/voice';
import { getStrings } from '../lib/i18n';
import {
  speak, speechRecognitionSupported, speechSynthesisSupported,
  startListening, stopSpeaking,
} from '../lib/speech';
import type { MicState, RecognitionHandle } from '../lib/speech';
import type { AppState, Navigate } from '../App';

interface Msg { id: number; from: 'guide' | 'user'; text: string; }

const PAGE_SIZE = 3;

function categoryMatcher(categoryId?: string, categoryLabel?: string) {
  if (!categoryId) return null;
  const cat = BROWSE_CATEGORIES.find((c) => c.id === categoryId);
  if (!cat) return null;
  if (cat.mode === 'direct') return cat.directMatch ?? null;
  const item = cat.items?.find((i) => i.label === categoryLabel);
  if (item) return item.match;
  return cat.items?.[0]?.match ?? null;
}

function spokenResult(r: ScoredProvider): SpokenResult {
  return {
    name: displayName(r.provider.name, r.provider.type),
    specialty: titleCase(primarySpecialty(r.provider)),
    distance: r.distance,
    phone: r.nearest.phone,
  };
}

export default function VoiceGuide({ providers, state, navigate, lang, onLangChange }: {
  providers: Provider[] | null;
  state: AppState;
  navigate: Navigate;
  lang: Lang;
  onLangChange: (l: Lang) => void;
}) {
  const s = getStrings(lang);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [step, setStep] = useState<VoiceStep>('greeting');
  const [mic, setMic] = useState<MicState>('idle');
  const [interim, setInterim] = useState('');
  const [input, setInput] = useState('');
  const [soundOn, setSoundOn] = useState(true);
  const [results, setResults] = useState<ScoredProvider[] | null>(null);
  const [notices, setNotices] = useState<string[]>([]);
  const [shown, setShown] = useState(0);
  const [speakingCard, setSpeakingCard] = useState(-1);
  const [zipDraft, setZipDraft] = useState('');
  const [zipOpen, setZipOpen] = useState(false);
  // Mic notes are stored as a kind, not a string, so they always render in
  // the CURRENT language — a note set in English must not stay English
  // after switching to Español.
  const [micNoteKind, setMicNoteKind] = useState<'noMic' | 'denied' | null>(null);
  const micNote = micNoteKind === 'noMic' ? s.noMicSupport : micNoteKind === 'denied' ? s.micDenied : null;

  const idRef = useRef(0);
  const stepRef = useRef<VoiceStep>('greeting');
  const soundRef = useRef(true);
  const langRef = useRef(lang);
  const pendingRef = useRef<SearchRequest | null>(null);
  const activeRef = useRef<SearchRequest>({ radius: 10 });
  const lastSpokenRef = useRef('');
  const recRef = useRef<RecognitionHandle | null>(null);
  const queueRef = useRef<{ text: string; cardIndex?: number }[]>([]);
  const queueDoneRef = useRef<(() => void) | null>(null);
  const greetedRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  langRef.current = lang;
  soundRef.current = soundOn;

  const locationLabel = `${titleCase(state.location.city)}, MD ${state.location.zip}`;
  const micSupported = speechRecognitionSupported();
  const synthSupported = speechSynthesisSupported();

  function pushMsg(from: Msg['from'], text: string) {
    if (!text) return;
    idRef.current += 1;
    setMessages((prev) => [...prev, { id: idRef.current, from, text }]);
  }

  // --- Spoken output: a small queue so results are read one at a time,
  // highlighting the card currently being read. ---
  function playNextInQueue() {
    const item = queueRef.current.shift();
    if (!item) {
      setMic('idle');
      setSpeakingCard(-1);
      const done = queueDoneRef.current;
      queueDoneRef.current = null;
      done?.();
      return;
    }
    setSpeakingCard(item.cardIndex ?? -1);
    lastSpokenRef.current = item.text;
    const h = speak({
      text: item.text,
      lang: langRef.current,
      onStart: () => setMic('speaking'),
      onEnd: () => playNextInQueue(),
      onError: () => playNextInQueue(),
    });
    if (!h) playNextInQueue();
  }

  function speakSequence(items: { text: string; cardIndex?: number }[], onDone?: () => void) {
    stopSpeaking();
    queueRef.current = [];
    if (!soundRef.current || !synthSupported || items.length === 0) {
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
    stopSpeaking();
    setMic('idle');
    setSpeakingCard(-1);
  }

  function setStepBoth(v: VoiceStep) {
    stepRef.current = v;
    setStep(v);
  }

  // --- Search ---
  function runSearch(req: SearchRequest, geo: { lat: number; lng: number }) {
    if (!providers) return { results: [] as ScoredProvider[], notices: [] as string[] };
    const filters: SearchFilters = {
      ...DEFAULT_FILTERS,
      radius: req.radius ?? activeRef.current.radius ?? 10,
      categoryMatch: categoryMatcher(req.categoryId, req.categoryLabel),
      specialty: req.specialty ? [req.specialty] : [],
      query: req.query ?? '',
      accepting: req.accepting ?? false,
      gender: req.gender ?? '',
      language: req.language ?? '',
    };
    return applyFilters(providers, filters, geo);
  }

  function presentResults(req: SearchRequest, geo: { lat: number; lng: number }) {
    const { results: found, notices: foundNotices } = runSearch(req, geo);
    const label = req.categoryLabel || req.specialty || req.query || (langRef.current === 'es' ? 'proveedores' : 'providers');
    const radius = req.radius ?? activeRef.current.radius ?? 10;
    const show = Math.min(PAGE_SIZE, found.length);
    setResults(found);
    setNotices(foundNotices);
    setShown(show);
    setStepBoth('followup');
    const intro = speakResultsIntro(found.length, show, label, radius, langRef.current);
    const follow = speakFollowup(found.length, show, langRef.current);
    pushMsg('guide', `${intro} ${follow}`);
    const items: { text: string; cardIndex?: number }[] = [{ text: intro }];
    found.slice(0, show).forEach((r, i) => {
      items.push({ text: speakOneResult(spokenResult(r), i + 1, langRef.current), cardIndex: i });
    });
    if (found.length > 0) items.push({ text: follow });
    speakSequence(items);
  }

  // --- Conversation ---
  function handleUserText(raw: string) {
    const text = raw.trim();
    if (!text) return;
    pushMsg('user', text);
    const intent: Intent = parseInput(text, langRef.current);

    // A ZIP anywhere in the utterance applies as the search location FIRST
    // (e.g. "primary care doctor in 21044" keeps both the care type and
    // the ZIP). Only the 18 dataset ZIPs have centroids to measure against.
    // The rest of this function uses the effective location, not the stale
    // state.location prop, because navigate() updates that prop only on
    // the next render.
    let effectiveGeo = state.location.geo;
    let effectiveLocationLabel = locationLabel;
    if (intent.zip) {
      const c = ZIP_CENTROIDS[intent.zip];
      if (!c) {
        const reply = langRef.current === 'es'
          ? `Todavía no tengo proveedores para el código ${intent.zip} — este directorio cubre el condado de Howard y alrededores, como Columbia, Ellicott City y Fulton. ¿Puedes probar con uno de esos?`
          : `I don't have providers listed for ZIP ${intent.zip} yet — this directory covers Howard County and nearby areas like Columbia, Ellicott City, and Fulton. Could you try one of those?`;
        pushMsg('guide', reply);
        speakSequence([{ text: reply }]);
        return;
      }
      effectiveGeo = { lat: c.lat, lng: c.lng };
      effectiveLocationLabel = `${titleCase(c.city)}, MD ${intent.zip}`;
      if (intent.zip !== state.location.zip) {
        navigate({ location: { zip: intent.zip, city: c.city, geo: effectiveGeo } }, true);
      }
    }

    // ZIP-only utterance: the location is already applied above; decide
    // what the search does next.
    if (intent.kind === 'location') {
      const merged = { ...(pendingRef.current ?? activeRef.current), ...(intent.search ?? {}) };
      const hasSearch = !!(merged.categoryId || merged.specialty || merged.query);
      if (hasSearch && (stepRef.current === 'results' || stepRef.current === 'followup')) {
        // Location was already confirmed and results are on screen: move
        // the search to the new ZIP right away.
        activeRef.current = merged;
        pendingRef.current = null;
        presentResults(merged, effectiveGeo);
        return;
      }
      if (hasSearch && intent.search) {
        // A new ZIP plus a care type in this utterance: keep the search
        // pending and confirm the new area before running it.
        pendingRef.current = merged;
        const label = merged.categoryLabel || merged.specialty || merged.query || '';
        const reply = langRef.current === 'es'
          ? `Entendido — ${label}. Buscaré cerca de ${effectiveLocationLabel}. ¿Es la zona correcta?`
          : `Got it — ${label}. I'll look near ${effectiveLocationLabel}. Is that the right area?`;
        pushMsg('guide', reply);
        speakSequence([{ text: reply }]);
        setStepBoth('confirmLocation');
        return;
      }
      if (hasSearch) {
        // ZIP only, with a search already pending (e.g. a new ZIP at
        // confirmLocation): run it now near the new location.
        activeRef.current = merged;
        pendingRef.current = null;
        presentResults(merged, effectiveGeo);
        return;
      }
      const reply = langRef.current === 'es'
        ? `Gracias — buscaré cerca de ${effectiveLocationLabel}. ¿Qué tipo de atención necesitas?`
        : `Thanks — I'll look near ${effectiveLocationLabel}. What kind of care do you need?`;
      pushMsg('guide', reply);
      speakSequence([{ text: reply }]);
      setStepBoth('askCare');
      return;
    }

    // Refinements while looking at results: narrow in place, don't restart.
    if ((stepRef.current === 'results' || stepRef.current === 'followup') && intent.refinementOnly) {
      const merged = { ...activeRef.current, ...intent.search };
      activeRef.current = merged;
      presentResults(merged, effectiveGeo);
      return;
    }

    const ctx = {
      step: stepRef.current,
      locationLabel: effectiveLocationLabel,
      radius: activeRef.current.radius ?? 10,
      resultsTotal: results?.length ?? 0,
      shownCount: shown,
      searchLabel: activeRef.current.categoryLabel || activeRef.current.specialty || '',
      lastSpoken: lastSpokenRef.current,
    };
    const turn = guideReply(intent, ctx, langRef.current);

    if (intent.kind === 'command' && intent.command === 'stop') {
      stopAllSpeech();
      pushMsg('guide', turn.text);
      return;
    }
    if (intent.kind === 'command' && intent.command === 'next') {
      if (results && results.length > 0) {
        const nextShown = Math.min(results.length, shown + PAGE_SIZE);
        const newItems = results.slice(shown, nextShown);
        setShown(nextShown);
        const follow = speakFollowup(results.length, nextShown, langRef.current);
        pushMsg('guide', follow);
        const items: { text: string; cardIndex?: number }[] = [];
        newItems.forEach((r, i) => {
          items.push({ text: speakOneResult(spokenResult(r), shown + i + 1, langRef.current), cardIndex: shown + i });
        });
        items.push({ text: follow });
        speakSequence(items);
        return;
      }
      // No results on screen yet, but a search is pending/active: run it
      // instead of announcing "next" results that don't exist.
      const nextSearch = resolveNextSearch(pendingRef.current, activeRef.current, results !== null);
      if (nextSearch) {
        activeRef.current = nextSearch;
        pendingRef.current = null;
        presentResults(nextSearch, effectiveGeo);
        return;
      }
      // No results and no search to run: fall through to guideReply, which
      // asks what kind of care is needed.
    }
    if (turn.action === 'callFirst' && results?.[0]) {
      pushMsg('guide', turn.text);
      speakSequence([{ text: turn.speak }], () => {
        window.location.href = telHref(results[0].nearest.phone);
      });
      return;
    }
    if (turn.action === 'directionsFirst' && results?.[0]) {
      pushMsg('guide', turn.text);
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
      const merged = resolveResultsSearch(pendingRef.current, activeRef.current, turn.search);
      activeRef.current = merged;
      pendingRef.current = null;
      // The guide's "yes" turn has empty speak/text: presentResults speaks
      // the results intro instead (see voice.ts).
      presentResults(merged, effectiveGeo);
      return;
    }
    if (turn.search) {
      pendingRef.current = { ...(pendingRef.current ?? {}), ...turn.search };
    }
    setStepBoth(turn.step);
    pushMsg('guide', turn.text);
    if (turn.speak) speakSequence([{ text: turn.speak }]);
  }

  function onMicTap() {
    if (mic === 'listening') {
      recRef.current?.stop();
      recRef.current = null;
      setMic('idle');
      return;
    }
    if (mic === 'speaking') {
      stopAllSpeech();
      return;
    }
    if (!micSupported) {
      setMicNoteKind('noMic');
      inputRef.current?.focus();
      return;
    }
    setMicNoteKind(null);
    setInterim('');
    setMic('listening');
    const h = startListening({
      lang,
      onInterim: (t) => setInterim(t),
      onFinal: (t) => {
        setInterim('');
        setMic('thinking');
        handleUserText(t);
      },
      onError: (kind) => {
        setMic('idle');
        if (kind === 'denied') setMicNoteKind('denied');
      },
      onEnd: () => {
        setMic((m) => (m === 'listening' ? 'idle' : m));
      },
    });
    if (!h) {
      setMic('idle');
      setMicNoteKind('noMic');
      return;
    }
    recRef.current = h;
  }

  function onChipTap(label: string) {
    handleUserText(label);
  }

  function onRefine(phrase: string) {
    handleUserText(phrase);
  }

  function startOver() {
    stopAllSpeech();
    pendingRef.current = null;
    activeRef.current = { radius: 10 };
    setResults(null);
    setNotices([]);
    setShown(0);
    const g = greetingFor(new Date().getHours(), langRef.current);
    setMessages([]);
    pushMsg('guide', g.text);
    setStepBoth('askCare');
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

  // Greeting on first mount.
  useEffect(() => {
    if (greetedRef.current) return;
    greetedRef.current = true;
    const g = greetingFor(new Date().getHours(), langRef.current);
    pushMsg('guide', g.text);
    setStepBoth('askCare');
    // May be blocked by autoplay policy until the first tap; the greeting
    // text is always shown, and the mic invites the first interaction.
    speakSequence([{ text: g.speak }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When the language changes after mount, greet again in the new language
  // (the mount greeting and any earlier bubbles stay as they were). The
  // step is left alone — only the greeting is re-issued, in the new language.
  const langSeenRef = useRef(false);
  useEffect(() => {
    if (!langSeenRef.current) { langSeenRef.current = true; return; }
    const g = greetingFor(new Date().getHours(), langRef.current);
    pushMsg('guide', g.text);
    speakSequence([{ text: g.speak }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  // Keep the latest message in view.
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, interim]);

  const hour = new Date().getHours();
  const greetingWord = lang === 'es'
    ? hour < 12 ? 'Buenos días' : hour < 17 ? 'Buenas tardes' : 'Buenas noches'
    : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const micLabel = mic === 'listening' ? s.listening : mic === 'thinking' ? s.thinking : mic === 'speaking' ? s.speaking : s.tapToTalk;
  const shownResults = results?.slice(0, shown) ?? [];

  return (
    <main className="voice-page" data-voice-logic={VOICE_LOGIC_VERSION}>
      <div className="voice-col">
        {/* Guide header */}
        <section className="voice-hero" aria-label={s.guideName}>
          <div className="voice-avatar" aria-hidden="true">
            <svg viewBox="0 0 64 64" width="56" height="56" role="img" aria-label="Care Guide avatar">
              <circle cx="32" cy="32" r="30" fill="#dbeafe" />
              <circle cx="32" cy="32" r="30" fill="none" stroke="#7fb3e8" strokeWidth="2" />
              <circle cx="24" cy="28" r="3.5" fill="#1b3a5c" />
              <circle cx="40" cy="28" r="3.5" fill="#1b3a5c" />
              <path d="M22 38 Q32 47 42 38" fill="none" stroke="#1b3a5c" strokeWidth="3" strokeLinecap="round" />
              <path d="M14 22 Q20 12 32 12 Q44 12 50 22" fill="none" stroke="#7fb3e8" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </div>
          <div className="voice-hero-text">
            <h1>{s.guideName}</h1>
            <p>{greetingWord} — {s.guideRole}</p>
          </div>
          <div className="voice-tools">
            <div className="lang-toggle" role="group" aria-label={s.language}>
              <button className={lang === 'en' ? 'lang-btn active' : 'lang-btn'} onClick={() => onLangChange('en')} aria-pressed={lang === 'en'}>English</button>
              <button className={lang === 'es' ? 'lang-btn active' : 'lang-btn'} onClick={() => onLangChange('es')} aria-pressed={lang === 'es'}>Español</button>
            </div>
            <button
              className="tool-btn"
              onClick={toggleSound}
              aria-pressed={soundOn}
              title={soundOn ? s.soundOn : s.soundOff}
            >
              {soundOn ? '🔊' : '🔇'} <span>{soundOn ? s.soundOn : s.soundOff}</span>
            </button>
          </div>
        </section>

        {/* Location */}
        <section className="voice-location" aria-label={s.yourLocation}>
          <span>{s.yourLocation}: <strong>{locationLabel}</strong></span>
          <button className="inline-link" onClick={() => setZipOpen(!zipOpen)}>{s.changeLocation}</button>
          {zipOpen && (
            <span className="zip-inline">
              <input
                className="text-input zip-input"
                inputMode="numeric"
                maxLength={5}
                placeholder="21044"
                value={zipDraft}
                onChange={(e) => setZipDraft(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Enter') applyZip(); }}
                aria-label="ZIP code"
              />
              <button className="btn btn-primary btn-sm" onClick={applyZip}>OK</button>
            </span>
          )}
        </section>

        {/* Conversation */}
        <section className="voice-chat" aria-live="polite" aria-label="Conversation with Care Guide">
          {messages.map((m) => (
            <div key={m.id} className={m.from === 'guide' ? 'bubble bubble-guide' : 'bubble bubble-user'}>
              {m.from === 'guide' && <span className="bubble-avatar" aria-hidden="true">✦</span>}
              <p>{m.text}</p>
            </div>
          ))}
          {interim && (
            <div className="bubble bubble-interim" aria-label="Hearing you now">
              <p>“{interim}…”</p>
            </div>
          )}
          <div ref={chatEndRef} />
        </section>

        {micNote && (
          <p className="voice-note" role="status">{micNote}</p>
        )}

        {/* The mic — big, always visible, one tap to talk */}
        <section className="voice-mic-area">
          <button
            className={`mic-btn mic-${mic}`}
            onClick={onMicTap}
            aria-label={mic === 'speaking' ? 'Stop speaking' : mic === 'listening' ? 'Stop listening' : s.tapToTalk}
            aria-pressed={mic === 'listening'}
          >
            <span className="mic-ring" aria-hidden="true" />
            <span className="mic-icon" aria-hidden="true">{mic === 'speaking' ? '🔊' : '🎙️'}</span>
          </button>
          <p className="mic-status" aria-live="polite">{micLabel}</p>
          <p className="mic-hint">{s.tapMicHint}</p>
          {!micSupported && (
            <p className="voice-note">{s.noMicSupport}</p>
          )}
        </section>

        {/* Quick choices — tap instead of talking */}
        <section className="voice-chips" aria-label="Quick choices">
          {QUICK_CHIPS.map((chip) => (
            <button key={chip.id} className="chip" onClick={() => onChipTap(lang === 'es' ? chip.labelEs : chip.labelEn)}>
              {lang === 'es' ? chip.labelEs : chip.labelEn}
            </button>
          ))}
        </section>

        {/* Type instead */}
        <form
          className="voice-input-row"
          onSubmit={(e) => { e.preventDefault(); const t = input; setInput(''); handleUserText(t); }}
        >
          <input
            ref={inputRef}
            className="text-input voice-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={s.typePlaceholder}
            aria-label={s.typePlaceholder}
          />
          <button className="btn btn-primary" type="submit" disabled={!input.trim()}>{s.send}</button>
        </form>

        {/* Results — three large friendly cards at a time */}
        {results !== null && (
          <section className="voice-results" aria-label="Results">
            <div className="voice-results-head">
              <h2>{s.resultsCount(results.length)}</h2>
              <p className="count-sub">{results.length > 0 ? s.showing(1, shown, results.length) : ''}</p>
            </div>
            {notices.map((n, i) => (
              <p key={i} className="data-notice voice-notice-inline">{n}</p>
            ))}
            {results.length === 0 ? (
              <div className="empty-results">
                <h2>{lang === 'es' ? 'No encontré nada por aquí' : 'Nothing turned up nearby'}</h2>
                <p>{lang === 'es'
                  ? 'Prueba buscar más lejos, o dime otro tipo de atención.'
                  : 'Try searching farther out, or tell me a different kind of care.'}</p>
                <button className="btn btn-primary" onClick={() => onRefine(lang === 'es' ? 'más lejos' : 'farther')}>{s.farther}</button>
              </div>
            ) : (
              <>
                <ul className="voice-card-list">
                  {shownResults.map((r, i) => {
                    const p = r.provider;
                    const e = ENRICHMENTS[p.npi];
                    return (
                      <li key={p.npi + i} className={speakingCard === i ? 'voice-card speaking-now' : 'voice-card'}>
                        <div className="voice-card-top">
                          <span className="pc-photo voice-photo" aria-hidden="true">
                            {displayName(p.name, p.type).split(' ').map((w) => w[0]).slice(0, 2).join('')}
                          </span>
                          <div>
                            <button className="pc-name voice-card-name" onClick={() => navigate({ view: 'profile', npi: p.npi })}>
                              {displayName(p.name, p.type)}
                            </button>
                            <p className="pc-specialty">{titleCase(primarySpecialty(p))}</p>
                            <div className="pc-badges">
                              {isPCP(p) && <span className="badge badge-pcp">PCP</span>}
                              {isVirtual(p) && <span className="badge badge-virtual">Virtual Provider</span>}
                            </div>
                          </div>
                        </div>
                        {e?.rating ? (
                          <p className="pc-rating-real">★ {e.rating.average.toFixed(1)} · {e.rating.count} Rating <span className="provenance">(live capture Dec 4, 2026)</span></p>
                        ) : (
                          <p className="pc-rating">{s.beFirstReview}</p>
                        )}
                        <p className="pc-address">
                          {titleCase(r.nearest.address)}{r.nearest.address2 ? ` ${titleCase(r.nearest.address2)}` : ''}, {titleCase(r.nearest.city)}, {r.nearest.state} {r.nearest.zip}
                          {r.distance !== null && <> · <span className="pc-distance">{s.milesAway(r.distance)}</span></>}
                        </p>
                        {r.nearest.phone && <p className="pc-phone"><a href={telHref(r.nearest.phone)}>{r.nearest.phone}</a></p>}
                        {(p.accepting === 'accepting' || p.accepting === 'accepting in some locations') && (
                          <p className="pc-accepting">{s.acceptingNew}</p>
                        )}
                        <div className="pc-actions">
                          <a className="btn btn-outline btn-sm" href={directionsUrl(r.nearest.address, r.nearest.city, r.nearest.state, r.nearest.zip)} target="_blank" rel="noreferrer">{s.directions}</a>
                          {r.nearest.phone && <a className="btn btn-primary btn-sm" href={telHref(r.nearest.phone)}>{s.call}</a>}
                          <button className="btn btn-secondary btn-sm" onClick={() => navigate({ view: 'profile', npi: p.npi })}>{s.viewProfile}</button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <div className="voice-followups" role="group" aria-label="What next">
                  {shown < results.length && (
                    <button className="btn btn-primary" onClick={() => onRefine(lang === 'es' ? 'siguiente' : 'next')}>{s.nextResults}</button>
                  )}
                  <button className="btn btn-outline" onClick={() => onRefine(lang === 'es' ? 'llamar' : 'call')}>{s.callFirst}</button>
                  <button className="btn btn-outline" onClick={() => onRefine(lang === 'es' ? 'direcciones' : 'directions')}>{s.directionsFirst}</button>
                  <button className="btn btn-outline" onClick={() => onRefine(lang === 'es' ? 'más cerca' : 'nearer')}>{s.nearer}</button>
                  <button className="btn btn-outline" onClick={() => onRefine(lang === 'es' ? 'más lejos' : 'farther')}>{s.farther}</button>
                </div>
                <div className="voice-chips voice-refine-chips">
                  <button className="chip" onClick={() => onRefine(lang === 'es' ? 'acepta pacientes nuevos' : 'accepting new patients')}>{s.acceptingOnly}</button>
                  <button className="chip" onClick={() => onRefine(lang === 'es' ? 'doctora' : 'female provider')}>{lang === 'es' ? 'Doctora' : 'Female provider'}</button>
                  <button className="chip" onClick={() => onRefine(lang === 'es' ? 'hombre' : 'male provider')}>{lang === 'es' ? 'Doctor' : 'Male provider'}</button>
                </div>
              </>
            )}
          </section>
        )}

        {/* Escape hatches */}
        <section className="voice-footer-actions">
          <button className="btn btn-secondary" onClick={() => navigate({ view: 'home' })}>{s.browseFull}</button>
          <button className="inline-link" onClick={() => onRefine(lang === 'es' ? 'ayuda' : 'help')}>{s.help}</button>
          <button className="inline-link" onClick={startOver}>{s.startOver}</button>
        </section>
      </div>
    </main>
  );
}
