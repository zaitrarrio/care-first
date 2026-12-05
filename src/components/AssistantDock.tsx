// Floating Care Guide — the same conversational assistant as the full-page
// guide, docked in a panel on the directory / results / profile views.
// The conversation lives in the session store, so opening or closing this
// panel (or navigating between views) never loses a word of it. The panel
// starts closed; the floating button is always visible on classic views.
import { useEffect, useRef, useState } from 'react';
import { QUICK_CHIPS, VOICE_LOGIC_VERSION } from '../lib/voice';
import type { Lang } from '../lib/voice';
import { useAssistantEngine } from '../lib/useAssistantEngine';
import AssistantResultCard from './AssistantResultCard';
import type { AppState, Navigate } from '../App';

export default function AssistantDock({ providers, state, navigate, lang, onLangChange }: {
  providers: Parameters<typeof useAssistantEngine>[0]['providers'];
  state: AppState;
  navigate: Navigate;
  lang: Lang;
  onLangChange: (l: Lang) => void;
}) {
  const engine = useAssistantEngine({ providers, state, navigate, lang, onLangChange });
  const { session, s } = engine;
  const [open, setOpen] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [session.messages, engine.interim, open]);

  const micLabel = engine.mic === 'listening' ? s.listening : engine.mic === 'thinking' ? s.thinking : engine.mic === 'speaking' ? s.speaking : engine.mic === 'connecting' ? s.connecting : s.tapToTalk;
  const shownResults = session.results?.slice(0, session.shown) ?? [];

  return (
    <>
      <button
        className="assistant-fab"
        onClick={() => setOpen(!open)}
        aria-label={open ? s.closeChat : s.askGuide}
        aria-expanded={open}
        title={s.askGuide}
      >
        <span aria-hidden="true">{open ? '×' : '✦'}</span>
      </button>
      {open && (
        <section className="assistant-panel" aria-label={s.guideName} data-voice-logic={VOICE_LOGIC_VERSION}>
          <header className="assistant-panel-head">
            <span className="assistant-panel-avatar" aria-hidden="true">✦</span>
            <div className="assistant-panel-title">
              <strong>{s.guideName}</strong>
              <span>{engine.locationLabel}</span>
            </div>
            <button
              className="tool-btn"
              onClick={engine.toggleSound}
              aria-pressed={engine.soundOn}
              title={engine.soundOn ? s.soundOn : s.soundOff}
            >
              {engine.soundOn ? '🔊' : '🔇'}
            </button>
            <button className="assistant-panel-close" onClick={() => setOpen(false)} aria-label={s.closeChat}>×</button>
          </header>

          <div className="assistant-panel-body">
            <div className="voice-chat assistant-chat" aria-live="polite">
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
            </div>

            {engine.micNote && (
              <p className="voice-note" role="status">{engine.micNote}</p>
            )}

            {session.results !== null && session.results.length > 0 && (
              <div className="assistant-mini-results">
                <h2>{s.resultsCount(session.results.length)}</h2>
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
                <div className="voice-followups">
                  {session.shown < session.results.length && (
                    <button className="btn btn-primary btn-sm" onClick={() => engine.handleUserText(lang === 'es' ? 'siguiente' : 'next')}>{s.nextResults}</button>
                  )}
                  <button className="btn btn-secondary btn-sm" onClick={engine.seeAllInDirectory}>{s.seeAllResults}</button>
                </div>
              </div>
            )}

            {session.suggestions.length > 0 && (
              <div className="voice-suggestions" aria-label="Suggested replies">
                {session.suggestions.map((sug) => (
                  <button key={sug.label} className="chip chip-suggested" onClick={() => engine.onSuggestion(sug)}>
                    {sug.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="assistant-panel-foot">
            <div className="assistant-mic-row">
              <button
                className={`mic-btn mic-btn-sm mic-${engine.mic}`}
                onClick={engine.onMicTap}
                aria-label={engine.mic === 'speaking' ? 'Stop speaking' : engine.mic === 'listening' ? 'Stop listening' : s.tapToTalk}
                aria-pressed={engine.mic === 'listening'}
              >
                <span className="mic-icon" aria-hidden="true">{engine.mic === 'speaking' ? '🔊' : '🎙️'}</span>
              </button>
              <form
                className="assistant-input-row"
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
            </div>
            <p className="mic-status assistant-mic-status" aria-live="polite">{micLabel}</p>
            <div className="voice-chips assistant-quick-chips">
              {QUICK_CHIPS.slice(0, 3).map((chip) => (
                <button key={chip.id} className="chip" onClick={() => engine.onChipTap(lang === 'es' ? chip.labelEs : chip.labelEn)}>
                  {lang === 'es' ? chip.labelEs : chip.labelEn}
                </button>
              ))}
              <button className="inline-link" onClick={() => navigate({ view: 'voice' })}>{s.backToGuide}</button>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
