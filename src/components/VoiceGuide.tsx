// Voice-first home: a warm conversational guide ("Care Guide") that talks
// the user through finding care. Gemini Live listens and speaks every
// reply out loud (the Nov 2025 prototype failed exactly here:
// transcription only, no spoken reply — this screen never does that).
// Everything the voice can do is also tappable/typable, so a browser
// without voice support still works fully.
//
// First paint on a phone, in order: slim top bar (presence + language +
// spoken-replies toggle), the eyebrow + visible serif headline + warm hero
// photo, then the conversation — greeting bubble, location line, all six
// starter chips — with the composer at the end of the transcript, plus a
// collapsed bar pinned to the bottom that carries the Talk button beside
// the text placeholder and expands into the full composer on focus/tap. On desktop the hero is two columns (photo + promise on the
// left, conversation on the right) so the page feels complete instead of
// a narrow column in a wide viewport.
//
// The conversation logic lives in useAssistantEngine (shared with the
// floating AssistantDock on the directory views); this file is the
// full-page presentation. The conversation itself survives navigation
// because it lives in the session store, not in this component.
import { useEffect, useRef, useState } from 'react';
import { QUICK_CHIPS, VOICE_LOGIC_VERSION } from '../lib/voice';
import type { Lang } from '../lib/voice';
import { useAssistantEngine } from '../lib/useAssistantEngine';
import { BROWSE_CATEGORIES } from '../lib/data';
import { searchRequestToDirectory } from '../lib/assistant';
import AssistantResultCard from './AssistantResultCard';
import TalkButton, { PresencePebble, talkStatusLine } from './TalkButton';
import { ChevronIcon, HeartIcon, SoundLineIcon } from './icons';
import type { AppState, Navigate } from '../App';

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export default function VoiceGuide({ providers, state, navigate, lang, onLangChange }: {
  providers: Parameters<typeof useAssistantEngine>[0]['providers'];
  state: AppState;
  navigate: Navigate;
  lang: Lang;
  onLangChange: (l: Lang) => void;
}) {
  const engine = useAssistantEngine({ providers, state, navigate, lang, onLangChange });
  const { session, s } = engine;
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);

  // Keep the latest message in view — on completed messages only, never
  // on interim transcript updates, and never smooth-scrolling when the
  // visitor asked for reduced motion.
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  }, [session.messages]);

  // Lift the composer above the on-screen keyboard: the visual viewport
  // shrinks when the keyboard opens, and the sticky composer follows it.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      setKeyboardOffset(composerOpen ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0);
    };
    vv.addEventListener('resize', onResize);
    onResize();
    return () => vv.removeEventListener('resize', onResize);
  }, [composerOpen]);

  useEffect(() => {
    if (composerOpen) engine.inputRef.current?.focus();
  }, [composerOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const shownResults = session.results?.slice(0, session.shown) ?? [];
  const hasUserMessage = session.messages.some((m) => m.from === 'user');
  const firstMessage = session.messages[0];
  const restMessages = session.messages.slice(1);
  const lastGuide = [...session.messages].reverse().find((m) => m.from === 'guide');

  function renderBubble(m: { id: number; from: 'guide' | 'user'; text: string }) {
    if (m.from === 'guide') {
      return (
        <div key={m.id} className="bubble bubble-guide">
          <div className="bubble-head">
            <PresencePebble size={28} />
            <span className="bubble-name">{s.guideName}</span>
          </div>
          <p>{m.text}</p>
        </div>
      );
    }
    return (
      <div key={m.id} className="bubble bubble-user">
        <p>{m.text}</p>
      </div>
    );
  }

  function submitInput() {
    const t = engine.input;
    engine.setInput('');
    engine.handleUserText(t);
  }

  const composer = composerOpen ? (
    <div className="composer-full">
      <div className="composer-row">
        <input
          ref={engine.inputRef}
          className="text-input voice-input"
          value={engine.input}
          onChange={(e) => engine.setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitInput(); } }}
          placeholder={s.typePlaceholder}
          aria-label={s.typePlaceholder}
        />
        <button className="btn btn-primary" type="button" disabled={!engine.input.trim()} onClick={submitInput}>{s.send}</button>
        <div className="composer-talk">
          <TalkButton mic={engine.mic} s={s} onTap={engine.onMicTap} />
        </div>
      </div>
      <p className="talk-status" aria-live="polite">{talkStatusLine(engine.mic, s)}</p>
    </div>
  ) : (
    // Collapsed dock: the Talk button sits beside the text placeholder
    // so voice is visible on first paint — the old collapsed bar looked
    // like a text-only input, and visitors looking for voice had no
    // reason to tap it. One composer, not two: tapping the placeholder
    // expands the same full composer (which also carries Talk).
    <div className="composer-collapsed-row">
      <div className="composer-talk">
        <TalkButton mic={engine.mic} s={s} onTap={engine.onMicTap} />
      </div>
      <button
        type="button"
        className="composer-collapsed"
        onClick={() => setComposerOpen(true)}
        aria-label={s.typePlaceholder}
      >
        {s.typePlaceholder}
      </button>
    </div>
  );

  return (
    <main className="voice-page" id="main" data-voice-logic={VOICE_LOGIC_VERSION}>
      <div className="voice-col">
        {/* Slim top bar: presence, language, voice toggle. */}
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
            <button
              className="tool-btn"
              onClick={engine.toggleSound}
              aria-pressed={engine.soundOn}
              aria-label={engine.soundOn ? s.spokenRepliesOn : s.spokenRepliesOff}
            >
              <SoundLineIcon size={18} />
              <span>{engine.soundOn ? s.spokenRepliesOn : s.spokenRepliesOff}</span>
            </button>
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
            {/* Conversation — the greeting bubble is the single seeded greeting. */}
            <section className="voice-chat" aria-label="Conversation with Care Guide">
          {firstMessage && renderBubble(firstMessage)}

          {/* Quiet context line directly under the greeting. */}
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

          {/* Starter chips in first-person voice, under the greeting — all
              six, so the column feels complete on first paint instead of
              ending in empty space. */}
          {!hasUserMessage && (
            <div className="voice-chips" aria-label="Quick choices">
              {QUICK_CHIPS.map((chip) => (
                <button key={chip.id} className="chip" onClick={() => engine.onChipTap(lang === 'es' ? chip.labelEs : chip.labelEn)}>
                  {lang === 'es' ? chip.labelEs : chip.labelEn}
                </button>
              ))}
            </div>
          )}

          {restMessages.map(renderBubble)}
          {engine.interim && (
            <div className="bubble bubble-interim" aria-live="off" aria-label={s.hearingNow}>
              <p>“{engine.interim}…”</p>
            </div>
          )}
          <div ref={chatEndRef} />
        </section>

        {/* One visually hidden polite status announces ONLY completed guide
            replies — the transcript itself carries no live region. */}
        <div className="visually-hidden" aria-live="polite">{lastGuide?.text ?? ''}</div>

        {/* The tap-triggered mic note lives in the sticky dock, right
            above the Talk button, not in the transcript flow: on an
            unsupported browser the "can't listen" note is impossible to
            miss after tapping, wherever the transcript has scrolled to.
            (The always-on "this browser can't listen" line below only
            renders when NO voice path works — Live streaming or the
            MediaRecorder fallback — so iPhones with the fallback never
            see it.) */}
        {!engine.voiceAvailable && (
          <p className="voice-note">{s.noMicSupport}</p>
        )}

        {/* Contextual quick replies — follow-ups for the last answer */}
        {session.suggestions.length > 0 && (
          <section className="voice-suggestions" aria-label="Suggested replies">
            {session.suggestions.map((sug) => (
              <button key={sug.label} className="chip chip-suggested" onClick={() => engine.onSuggestion(sug)}>
                {sug.label}
              </button>
            ))}
          </section>
        )}

        {/* Results as recommendations: the guide's intro is already a bubble
            in the flow above; the cards render directly beneath it here. */}
        {session.results !== null && (
          <section className="voice-results" aria-label="Results">
            <p className="results-quiet">
              {s.resultsCount(session.results.length)}
              {session.results.length > 0 ? ` · ${s.showing(1, session.shown, session.results.length)}` : ''}
            </p>
            {session.notices.map((n, i) => (
              <p key={i} className="data-notice voice-notice-inline">{n}</p>
            ))}
            {session.results.length === 0 ? (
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
                      key={r.provider.npi + i}
                      scored={r}
                      index={i}
                      speaking={engine.speakingCard === i}
                      s={s}
                      navigate={navigate}
                    />
                  ))}
                </ul>
                <div className="voice-followups" role="group" aria-label="What next">
                  {session.shown < session.results.length && (
                    <button className="btn btn-primary" onClick={() => engine.handleUserText(lang === 'es' ? 'siguiente' : 'next')}>{s.nextResults}</button>
                  )}
                  <button className="btn btn-outline" onClick={() => engine.handleUserText(lang === 'es' ? 'llamar' : 'call')}>{s.callFirst}</button>
                  <button className="btn btn-outline" onClick={() => engine.handleUserText(lang === 'es' ? 'direcciones' : 'directions')}>{s.directionsFirst}</button>
                  <button className="btn btn-outline" onClick={() => engine.handleUserText(lang === 'es' ? 'más cerca' : 'nearer')}>{s.nearer}</button>
                  <button className="btn btn-outline" onClick={() => engine.handleUserText(lang === 'es' ? 'más lejos' : 'farther')}>{s.farther}</button>
                  <button className="btn btn-secondary" onClick={engine.seeAllInDirectory}>{s.seeAllResults}</button>
                </div>
                <div className="voice-chips voice-refine-chips">
                  <button className="chip" onClick={() => engine.handleUserText(lang === 'es' ? 'acepta pacientes nuevos' : 'accepting new patients')}>{s.acceptingOnly}</button>
                  <button className="chip" onClick={() => engine.handleUserText(lang === 'es' ? 'doctora' : 'female provider')}>{s.femaleDoctor}</button>
                  <button className="chip" onClick={() => engine.handleUserText(lang === 'es' ? 'hombre' : 'male provider')}>{s.maleDoctor}</button>
                </div>
              </>
            )}
          </section>
        )}

        {/* Composer at the end of the transcript + collapsed bar pinned
            to the bottom that expands into it on focus/tap. The
            tap-triggered mic note sits in the dock, directly above the
            Talk button, so a tap that can't listen still answers. */}
        <div
          className="composer-dock"
          style={keyboardOffset > 0 ? { transform: `translateY(${-keyboardOffset}px)` } : undefined}
        >
          {engine.micNote && (
            <p className="voice-note composer-note" role="status">{engine.micNote}</p>
          )}
          {composer}
        </div>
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
