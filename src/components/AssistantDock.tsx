// Floating Care Guide — the same conversational assistant as the full-page
// guide, docked in a panel on the directory / results / profile views.
// The conversation lives in the session store, so opening or closing this
// panel (or navigating between views) never loses a word of it.
//
// Closed, the dock is a visible peek card: presence pebble + "Care Guide"
// + one line of live preview (the guide's last message once there is a
// conversation, else a short static line) + a text button. The peek IS
// the button that opens the panel, and it hides while the panel is open.
// The panel is NON-MODAL by design (the dock exists so a visitor can keep
// browsing while chatting): no focus trap, background stays interactive
// and scrollable — but focus moves into the panel on open, returns to the
// peek on close, Escape closes it, and it is role="dialog" without
// aria-modal. It never auto-opens on navigation.
import { useEffect, useRef, useState } from 'react';
import { QUICK_CHIPS, VOICE_LOGIC_VERSION } from '../lib/voice';
import type { Lang } from '../lib/voice';
import { useAssistantEngine } from '../lib/useAssistantEngine';
import AssistantResultCard from './AssistantResultCard';
import TalkButton, { PresencePebble } from './TalkButton';
import { CloseIcon, SoundLineIcon } from './icons';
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
  const peekRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  // Keep the latest message in view — completed messages only, never on
  // interim updates, and never smooth-scrolling under reduced motion.
  useEffect(() => {
    if (!open) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    chatEndRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
  }, [session.messages, open]);

  // Focus into the panel on open; return focus to the peek on close.
  // (Only after it was actually open — never steal focus on first mount.)
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open) {
      closeRef.current?.focus();
      wasOpenRef.current = true;
    } else if (wasOpenRef.current) {
      peekRef.current?.focus();
      wasOpenRef.current = false;
    }
  }, [open]);

  // Escape closes the panel (non-modal: no trap, background stays live).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const shownResults = session.results?.slice(0, session.shown) ?? [];
  const lastGuide = [...session.messages].reverse().find((m) => m.from === 'guide');
  const hasConversation = session.messages.length > 1;
  // Empty state: a short static line, never the long greeting truncated
  // mid-word. Once there is a real conversation, preview the last reply.
  const preview = hasConversation ? lastGuide?.text ?? '' : s.peekPreviewEmpty;

  function submitInput() {
    const t = engine.input;
    engine.setInput('');
    engine.handleUserText(t);
  }

  // Tapping Talk from the closed dock opens the panel AND starts voice,
  // so the transcript is visible while listening. On an unsupported
  // browser the panel still opens and shows the "can't listen" note.
  function openPanelAndTalk() {
    setOpen(true);
    engine.onMicTap();
  }

  return (
    <>
      {/* The closed dock is a stack, not just the peek card: Talk sits
          above it so voice is visible on first paint on the directory
          views too — the peek alone reads as text chat. The stack hides
          while the panel is open; the panel foot carries its own Talk. */}
      {!open && (
        <div className="assistant-dock-closed">
          <div className="assistant-talk">
            <TalkButton mic={engine.mic} s={s} onTap={openPanelAndTalk} />
          </div>
          {engine.micNote && (
            <p className="voice-note" role="status">{engine.micNote}</p>
          )}
          <button
            ref={peekRef}
            type="button"
            className="assistant-peek"
            onClick={() => setOpen(true)}
            aria-expanded={open}
            aria-label={hasConversation ? s.continueChatting : s.chatWithGuide}
          >
            <PresencePebble />
            <span className="peek-body">
              <span className="peek-name">{s.guideName}</span>
              <span className="peek-preview">{preview}</span>
            </span>
            <span className="peek-action">{hasConversation ? s.continueChatting : s.chatWithGuide}</span>
          </button>
        </div>
      )}
      {open && (
        <section
          ref={panelRef}
          className="assistant-panel"
          role="dialog"
          aria-label={s.guideName}
          data-voice-logic={VOICE_LOGIC_VERSION}
        >
          <header className="assistant-panel-head">
            <PresencePebble />
            <div className="assistant-panel-title">
              <h2>{s.guideName}</h2>
              <span>{engine.locationLabel}</span>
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
            <button ref={closeRef} className="assistant-panel-close" onClick={() => setOpen(false)} aria-label={s.closeChat}>
              <CloseIcon size={20} />
            </button>
          </header>

          <div className="assistant-panel-body">
            <div className="voice-chat assistant-chat" aria-label="Conversation with Care Guide">
              {session.messages.map((m) => (
                <div key={m.id} className={m.from === 'guide' ? 'bubble bubble-guide' : 'bubble bubble-user'}>
                  {m.from === 'guide' && (
                    <div className="bubble-head">
                      <PresencePebble size={28} />
                      <span className="bubble-name">{s.guideName}</span>
                    </div>
                  )}
                  <p>{m.text}</p>
                </div>
              ))}
              {engine.interim && (
                <div className="bubble bubble-interim" aria-live="off" aria-label={s.hearingNow}>
                  <p>“{engine.interim}…”</p>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* One visually hidden polite status announces ONLY completed
                guide replies — the transcript itself carries no live region. */}
            <div className="visually-hidden" aria-live="polite">{lastGuide?.text ?? ''}</div>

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
              <div className="assistant-talk">
                <TalkButton mic={engine.mic} s={s} onTap={engine.onMicTap} />
              </div>
              <div className="assistant-input-row">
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
              </div>
            </div>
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
