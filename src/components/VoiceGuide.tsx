// Voice-first home: a warm conversational guide ("Care Guide") that talks
// the user through finding care. Gemini Live listens and speaks every
// reply out loud. Everything the voice can do is also tappable/typable,
// so a browser without voice support still works fully.
//
// This file is a PURE RENDERER: the engine lives at App level
// (useAssistantEngine) and is passed in as a prop, with the session
// store as the single source of truth. First paint on a phone, in
// order: slim top bar (presence + language), the eyebrow + visible
// serif headline + warm hero photo, then the conversation — greeting
// bubble, location line, all six starter chips — with the single
// conversation bar fixed to the bottom of the viewport (owned by
// App.tsx, not this file).
//
// THE CONVERSATION IS THE PAGE'S SPINE: one vertical flow, each turn a
// group — user bubble → guide bubble → that turn's cards → follow-up
// chips. The guide's intro bubble sits immediately above the cards it
// introduces. There is no detached results section below the transcript:
// cards render INSIDE their turn. Order inside a results group: quiet
// count line → up to 3 cards → follow-ups → refine chips. Only the
// latest turn ever shows full cards; an older turn keeps its bubbles
// but its cards collapse to a one-line summary button ("3 dentists near
// 21044 — earlier search") that RE-RUNS that turn's search as a NEW
// turn — history is never mutated. Count-only and site-question turns
// have no cards, so they get no summary line. Turns older than the
// latest two collapse behind an "Earlier in this conversation"
// disclosure. Within one request, "next" appends to the SAME group
// (shown 3→6, count line updates); across requests a new search
// replaces the active set in the NEW turn's group.
//
// Motion (transitions only, zero keyframes): new cards enter opacity 0
// + translateY(12px) → final, 280ms cubic-bezier(0.22, 1, 0.36, 1);
// bubbles 220ms ease, translateY(8px); stagger 0/60/120ms capped at
// three ONLY on the first result set of the visit. Keys are the NPI
// alone, so an unchanged provider never remounts. Reduced motion
// collapses CSS durations to 0.01ms and the JS stagger timers to 0.
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { QUICK_CHIPS, VOICE_LOGIC_VERSION } from '../lib/voice';
import type { Lang } from '../lib/voice';
import type { AssistantEngine } from '../lib/useAssistantEngine';
import { BROWSE_CATEGORIES } from '../lib/data';
import { searchRequestToDirectory } from '../lib/assistant';
import type { ChatMessage, Turn } from '../lib/chatSession';
import AssistantResultCard from './AssistantResultCard';
import { PresencePebble } from './TalkButton';
import { ChevronIcon, HeartIcon } from './icons';
import type { Navigate } from '../App';

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** One chat bubble. New bubbles slide in (220ms ease, translateY(8px));
 * the state flip happens in an effect, so the enter state is painted
 * before the transition starts. */
function Bubble({ m, s, isLastGuide, lastGuideRef }: {
  m: ChatMessage;
  s: AssistantEngine['s'];
  isLastGuide: boolean;
  lastGuideRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setEntered(true), 0);
    return () => clearTimeout(t);
  }, []);
  if (m.from === 'guide') {
    return (
      <div ref={isLastGuide ? lastGuideRef : undefined} className={`bubble bubble-guide${entered ? '' : ' bubble-enter'}`}>
        <div className="bubble-head">
          <PresencePebble size={28} />
          <span className="bubble-name">{s.guideName}</span>
        </div>
        <p>{m.text}</p>
      </div>
    );
  }
  return (
    <div className={`bubble bubble-user${entered ? '' : ' bubble-enter'}`}>
      <p>{m.text}</p>
    </div>
  );
}

/** One turn group: its bubbles, then — for the latest turn only — its
 * cards; for older turns with cards, a one-line summary button that
 * restores the search as a new turn. */
function TurnGroup({ turn, messages, isLatest, staggerFirstSet, engine, navigate, lang, lastGuideMsgId, lastGuideRef }: {
  turn: Turn;
  messages: ChatMessage[];
  isLatest: boolean;
  staggerFirstSet: boolean;
  engine: AssistantEngine;
  navigate: Navigate;
  lang: Lang;
  lastGuideMsgId: number;
  lastGuideRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { s } = engine;
  const shownResults = turn.results?.slice(0, turn.shown) ?? [];
  return (
    <div className="turn-group" data-turn-id={turn.id} id={isLatest ? 'latest-turn' : undefined}>
      {messages.map((m) => (
        <Bubble key={m.id} m={m} s={s} isLastGuide={m.from === 'guide' && m.id === lastGuideMsgId} lastGuideRef={lastGuideRef} />
      ))}
      {/* A looked-up provider that is NOT among this turn's results gets
          a single standalone card, right after the bubbles. A provider
          already in the results is highlighted in place instead. */}
      {turn.highlightResult && (
        <ul className="voice-card-list">
          <AssistantResultCard
            key={turn.highlightResult.provider.npi}
            scored={turn.highlightResult}
            index={0}
            speaking={engine.speakingCardNpi === turn.highlightResult.provider.npi}
            highlighted={turn.highlightNpi === turn.highlightResult.provider.npi}
            s={s}
            navigate={navigate}
          />
        </ul>
      )}
      {isLatest && turn.results !== null && (
        <section className="voice-results" aria-label="Results">
          <p className="results-quiet">
            {s.resultsCount(turn.results.length)}
            {turn.results.length > 0 ? ` · ${s.showing(1, turn.shown, turn.results.length)}` : ''}
          </p>
          {turn.notices.map((n, i) => (
            <p key={i} className="data-notice voice-notice-inline">{n}</p>
          ))}
          {turn.results.length === 0 ? (
            <div className="empty-results">
              <h2>{s.emptyTitle}</h2>
              <p>{s.emptyBody}</p>
              <div className="voice-followups" style={{ justifyContent: 'center' }}>
                <button className="btn btn-primary" onClick={() => engine.handleUserText(lang === 'es' ? 'más lejos' : 'farther')}>{s.lookFarther}</button>
                <button className="btn btn-outline" onClick={engine.startOver}>{s.trySomethingElse}</button>
              </div>
            </div>
          ) : (
            <>
              <ul className="voice-card-list">
                {shownResults.map((r, i) => (
                  <AssistantResultCard
                    key={r.provider.npi}
                    scored={r}
                    index={i}
                    speaking={engine.speakingCardNpi === r.provider.npi}
                    highlighted={turn.highlightNpi === r.provider.npi}
                    s={s}
                    navigate={navigate}
                    animateIn
                    animateIndex={i}
                    firstSet={staggerFirstSet}
                  />
                ))}
              </ul>
              <div className="voice-chips voice-refine-chips">
                <button className="chip" onClick={() => engine.handleUserText(lang === 'es' ? 'acepta pacientes nuevos' : 'accepting new patients')}>{s.acceptingOnly}</button>
                <button className="chip" onClick={() => engine.handleUserText(lang === 'es' ? 'doctora' : 'female provider')}>{s.femaleDoctor}</button>
                <button className="chip" onClick={() => engine.handleUserText(lang === 'es' ? 'hombre' : 'male provider')}>{s.maleDoctor}</button>
              </div>
            </>
          )}
        </section>
      )}
      {/* Follow-up / suggestion chips for the latest turn only. */}
      {isLatest && turn.suggestions.length > 0 && (
        <section className="voice-suggestions" aria-label="Suggested replies">
          {turn.suggestions.map((sug) => (
            <button key={sug.label} className="chip chip-suggested" onClick={() => engine.onSuggestion(sug)}>
              {sug.label}
            </button>
          ))}
        </section>
      )}
      {/* Older turns keep their bubbles; their cards collapse to a
          one-line summary. Tapping it re-runs the search as a NEW turn
          — the old turn is never mutated. */}
      {!isLatest && turn.summary && (
        <button type="button" className="turn-summary" onClick={() => engine.restoreTurn(turn.id)}>
          {turn.summary}
          <ChevronIcon size={16} direction="right" />
        </button>
      )}
    </div>
  );
}

export default function VoiceGuide({ engine, navigate, lang, onLangChange }: {
  engine: AssistantEngine;
  navigate: Navigate;
  lang: Lang;
  onLangChange: (l: Lang) => void;
}) {
  const { session, s } = engine;
  const lastGuideRef = useRef<HTMLDivElement | null>(null);
  const [interimEntered, setInterimEntered] = useState(false);

  // Scroll to the new guide bubble BEFORE its cards enter: a layout
  // effect runs before the browser paints the entering cards (which
  // start at opacity 0 and take 280ms), so the bubble is in view
  // first. Completed messages only, never interim updates, and never
  // smooth-scrolling when the visitor asked for reduced motion.
  useLayoutEffect(() => {
    lastGuideRef.current?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  }, [session.messages]);

  // The interim transcript bubble gets opacity only, 140ms, no translate.
  useEffect(() => {
    if (!engine.interim) { setInterimEntered(false); return; }
    const t = setTimeout(() => setInterimEntered(true), 0);
    return () => clearTimeout(t);
  }, [engine.interim]);

  const turns = session.turns;
  const hasUserMessage = session.messages.some((m) => m.from === 'user');
  const lastGuide = [...session.messages].reverse().find((m) => m.from === 'guide');
  const lastGuideMsgId = lastGuide?.id ?? -1;
  const messagesByTurn = (turnId: number) => session.messages.filter((m) => m.turnId === turnId);
  // Stagger applies ONLY to the first result set of the visit: if more
  // than one turn has cards, the latest set enters together.
  const setsWithCards = turns.filter((t) => (t.results?.length ?? 0) > 0).length;
  const staggerFirstSet = setsWithCards <= 1;
  const latestTurnId = turns.length > 0 ? turns[turns.length - 1].id : -1;
  const visibleTurns = turns.slice(-2);
  const olderTurns = turns.slice(0, -2);
  const greetingTurn = turns.find((t) => t.kind === 'greeting');

  function renderTurn(turn: Turn) {
    return (
      <TurnGroup
        key={turn.id}
        turn={turn}
        messages={messagesByTurn(turn.id)}
        isLatest={turn.id === latestTurnId}
        staggerFirstSet={staggerFirstSet}
        engine={engine}
        navigate={navigate}
        lang={lang}
        lastGuideMsgId={lastGuideMsgId}
        lastGuideRef={lastGuideRef}
      />
    );
  }

  return (
    <main className="voice-page" id="main" data-voice-logic={VOICE_LOGIC_VERSION}>
      <div className="voice-col">
        {/* Slim top bar: presence + language. The spoken-replies toggle
            lives in the conversation bar's Row C, not here. */}
        <div className="guide-topbar">
          <span className="presence">
            <PresencePebble />
            <span className="presence-label">{s.guideName}</span>
          </span>
          <span className="presence-line">{s.hereToHelp}</span>
          <div className="guide-tools">
            <div className="lang-toggle" role="group" aria-label={s.language}>
              <button className={lang === 'en' ? 'lang-btn active' : 'lang-btn'} onClick={() => onLangChange('en')} aria-pressed={lang === 'en'}>English</button>
              <button className={lang === 'es' ? 'lang-btn active' : 'lang-btn'} onClick={() => onLangChange('es')} aria-pressed={lang === 'es'}>Español</button>
            </div>
          </div>
        </div>

        {/* Two-column hero on desktop: the promise + photo on the left,
            the conversation on the right. On a phone it stacks — eyebrow,
            headline, photo, then the chat. The photo is decorative and
            ambient (aria-hidden): it never stands in for a provider. */}
        <div className="voice-hero">
          <div className="voice-hero-intro">
            <p className="eyebrow"><HeartIcon size={18} />{s.eyebrow}</p>
            {/* The editorial headline, set in the Fraunces display face —
                the page's promise. The greeting bubble below it does the
                conversational work, so the two never repeat each other. */}
            <h1 className="voice-headline" tabIndex={-1}>{s.taskHeading}</h1>
            <figure className="hero-photo" aria-hidden="true">
              <img src="/images/hero-care.jpg" alt="" width={1100} height={619} fetchPriority="high" />
            </figure>
          </div>
          <div className="voice-hero-chat">
            {/* Conversation — the transcript is the page's spine: one
                vertical flow, each turn a group. */}
            <section className="voice-chat" aria-label="Conversation with Care Guide">
              {olderTurns.length > 0 && (
                <details className="earlier-disclosure">
                  <summary>{s.earlierConversation}</summary>
                  {olderTurns.map(renderTurn)}
                </details>
              )}
              {visibleTurns.map((turn) => (
                <Fragment key={turn.id}>
                  {renderTurn(turn)}
                  {/* Quiet context line + starter chips, directly under
                      the greeting, only until the first user message. */}
                  {greetingTurn && turn.id === greetingTurn.id && !hasUserMessage && (
                    <>
                      <p className="context-line">
                        <span>{s.yourLocation}: <strong>{engine.locationLabel}</strong></span>
                        <button className="inline-link" onClick={() => engine.setZipOpen(!engine.zipOpen)}>{s.changeLocation}</button>
                        {engine.zipOpen && (
                          <span className="zip-inline">
                            <input
                              className="text-input zip-input"
                              inputMode="numeric"
                              maxLength={5}
                              placeholder="21044"
                              value={engine.zipDraft}
                              onChange={(e) => engine.setZipDraft(e.target.value.replace(/\D/g, ''))}
                              onKeyDown={(e) => { if (e.key === 'Enter') engine.applyZip(); }}
                              aria-label="ZIP code"
                            />
                            <button className="btn btn-primary btn-sm" onClick={engine.applyZip}>OK</button>
                          </span>
                        )}
                      </p>
                      <div className="voice-chips" aria-label="Quick choices">
                        {QUICK_CHIPS.map((chip) => (
                          <button key={chip.id} className="chip" onClick={() => engine.onChipTap(lang === 'es' ? chip.labelEs : chip.labelEn)}>
                            {lang === 'es' ? chip.labelEs : chip.labelEn}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </Fragment>
              ))}
              {engine.interim && (
                <div className={`bubble bubble-interim${interimEntered ? '' : ' interim-enter'}`} aria-live="off" aria-label={s.hearingNow}>
                  <p>“{engine.interim}…”</p>
                </div>
              )}
            </section>

            {/* One visually hidden polite status announces ONLY completed
                guide replies — the transcript itself carries no live region. */}
            <div className="visually-hidden" aria-live="polite">{lastGuide?.text ?? ''}</div>
          </div>
        </div>

        {/* Quiet category shortcuts: one calm strip below the hero so the
            desktop page feels complete. Same mapping the chat's "see all"
            uses — modal categories open at their first item (e.g. All
            Primary Care), direct ones at the category itself. */}
        <section className="voice-categories" aria-label={s.browseByCategory}>
          <h2>{s.browseByCategory}</h2>
          <div className="voice-category-row">
            {BROWSE_CATEGORIES.map((c) => (
              <button
                key={c.id}
                className="chip voice-category-chip"
                onClick={() => {
                  const dir = searchRequestToDirectory({ categoryId: c.id }, 'list');
                  navigate({ view: 'results', categoryId: dir.categoryId, categoryLabel: dir.categoryLabel, query: dir.query, radius: dir.radius, sort: dir.sort, page: 1, searchView: 'list' });
                }}
              >
                {c.title} <ChevronIcon size={16} direction="right" />
              </button>
            ))}
          </div>
        </section>

        <p className="scope-footnote">{s.scopeFootnote}</p>

        {/* Escape hatches */}
        <section className="voice-footer-actions">
          <button className="btn btn-secondary" onClick={() => navigate({ view: 'home' })}>{s.browseFull}</button>
          <button className="inline-link" onClick={() => engine.handleUserText(lang === 'es' ? 'ayuda' : 'help')}>{s.help}</button>
          <button className="inline-link" onClick={engine.startOver}>{s.startOver}</button>
        </section>
      </div>
    </main>
  );
}
