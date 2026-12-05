// Voice-first home: a warm conversational guide ("Care Guide") that talks
// the user through finding care. Gemini Live listens and speaks every
// reply out loud (the Nov 2025 prototype failed exactly here:
// transcription only, no spoken reply — this screen never does that).
// Everything the voice can do is also tappable/typable, so a browser
// without voice support still works fully.
//
// The conversation logic lives in useAssistantEngine (shared with the
// floating AssistantDock on the directory views); this file is the
// full-page presentation. The conversation itself survives navigation
// because it lives in the session store, not in this component.
import { useEffect, useRef } from 'react';
import { QUICK_CHIPS, VOICE_LOGIC_VERSION } from '../lib/voice';
import type { Lang } from '../lib/voice';
import { useAssistantEngine } from '../lib/useAssistantEngine';
import AssistantResultCard from './AssistantResultCard';
import type { AppState, Navigate } from '../App';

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

  // Keep the latest message in view.
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [session.messages, engine.interim]);

  const hour = new Date().getHours();
  const greetingWord = lang === 'es'
    ? hour < 12 ? 'Buenos días' : hour < 17 ? 'Buenas tardes' : 'Buenas noches'
    : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const micLabel = engine.mic === 'listening' ? s.listening : engine.mic === 'thinking' ? s.thinking : engine.mic === 'speaking' ? s.speaking : engine.mic === 'connecting' ? s.connecting : s.tapToTalk;
  const shownResults = session.results?.slice(0, session.shown) ?? [];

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
              onClick={engine.toggleSound}
              aria-pressed={engine.soundOn}
              title={engine.soundOn ? s.soundOn : s.soundOff}
            >
              {engine.soundOn ? '🔊' : '🔇'} <span>{engine.soundOn ? s.soundOn : s.soundOff}</span>
            </button>
          </div>
        </section>

        {/* Location */}
        <section className="voice-location" aria-label={s.yourLocation}>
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
        </section>

        {/* Conversation */}
        <section className="voice-chat" aria-live="polite" aria-label="Conversation with Care Guide">
          {session.messages.map((m) => (
            <div key={m.id} className={m.from === 'guide' ? 'bubble bubble-guide' : 'bubble bubble-user'}>
              {m.from === 'guide' && <span className="bubble-avatar" aria-hidden="true">✦</span>}
              <p>{m.text}</p>
            </div>
          ))}
          {engine.interim && (
            <div className="bubble bubble-interim" aria-label="Hearing you now">
              <p>“{engine.interim}…”</p>
            </div>
          )}
          <div ref={chatEndRef} />
        </section>

        {engine.micNote && (
          <p className="voice-note" role="status">{engine.micNote}</p>
        )}

        {/* The mic — big, always visible, one tap to talk */}
        <section className="voice-mic-area">
          <button
            className={`mic-btn mic-${engine.mic}`}
            onClick={engine.onMicTap}
            aria-label={engine.mic === 'speaking' ? 'Stop speaking' : engine.mic === 'listening' ? 'Stop listening' : s.tapToTalk}
            aria-pressed={engine.mic === 'listening'}
          >
            <span className="mic-ring" aria-hidden="true" />
            <span className="mic-icon" aria-hidden="true">{engine.mic === 'speaking' ? '🔊' : '🎙️'}</span>
          </button>
          <p className="mic-status" aria-live="polite">{micLabel}</p>
          <p className="mic-hint">{s.tapMicHint}</p>
          {!engine.micSupported && (
            <p className="voice-note">{s.noMicSupport}</p>
          )}
        </section>

        {/* Quick choices — tap instead of talking */}
        <section className="voice-chips" aria-label="Quick choices">
          {QUICK_CHIPS.map((chip) => (
            <button key={chip.id} className="chip" onClick={() => engine.onChipTap(lang === 'es' ? chip.labelEs : chip.labelEn)}>
              {lang === 'es' ? chip.labelEs : chip.labelEn}
            </button>
          ))}
        </section>

        {/* Type instead */}
        <form
          className="voice-input-row"
          onSubmit={(e) => { e.preventDefault(); const t = engine.input; engine.setInput(''); engine.handleUserText(t); }}
        >
          <input
            ref={engine.inputRef}
            className="text-input voice-input"
            value={engine.input}
            onChange={(e) => engine.setInput(e.target.value)}
            placeholder={s.typePlaceholder}
            aria-label={s.typePlaceholder}
          />
          <button className="btn btn-primary" type="submit" disabled={!engine.input.trim()}>{s.send}</button>
        </form>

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

        {/* Results — three large friendly cards at a time */}
        {session.results !== null && (
          <section className="voice-results" aria-label="Results">
            <div className="voice-results-head">
              <h2>{s.resultsCount(session.results.length)}</h2>
              <p className="count-sub">{session.results.length > 0 ? s.showing(1, session.shown, session.results.length) : ''}</p>
            </div>
            {session.notices.map((n, i) => (
              <p key={i} className="data-notice voice-notice-inline">{n}</p>
            ))}
            {session.results.length === 0 ? (
              <div className="empty-results">
                <h2>{lang === 'es' ? 'No encontré nada por aquí' : 'Nothing turned up nearby'}</h2>
                <p>{lang === 'es'
                  ? 'Prueba buscar más lejos, o dime otro tipo de atención.'
                  : 'Try searching farther out, or tell me a different kind of care.'}</p>
                <button className="btn btn-primary" onClick={() => engine.handleUserText(lang === 'es' ? 'más lejos' : 'farther')}>{s.farther}</button>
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
                  <button className="chip" onClick={() => engine.handleUserText(lang === 'es' ? 'doctora' : 'female provider')}>{lang === 'es' ? 'Doctora' : 'Female provider'}</button>
                  <button className="chip" onClick={() => engine.handleUserText(lang === 'es' ? 'hombre' : 'male provider')}>{lang === 'es' ? 'Doctor' : 'Male provider'}</button>
                </div>
              </>
            )}
          </section>
        )}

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
