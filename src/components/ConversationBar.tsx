// ONE conversation bar, one mount, owned by App.tsx.
//
// A single bar rendered once at App level, fixed to the bottom of the
// viewport on EVERY view (voice, landing, home, results, profile),
// present on first paint everywhere, never unmounting on navigation.
// One anchoring everywhere: a single centred bar, max-width equal to
// the conversation column (1120px), identical geometry on all views;
// on phones full-width minus 12px margins. The bar height is single
// and view-independent; App gives the app root bottom padding equal
// to the measured bar height so the Footer is never covered. Print
// CSS hides the bar (and the sheet).
//
//   Row A (identity + sheet trigger): presence pebble + "Care Guide" +
//     last guide line, truncated + chevron. Tapping toggles the sheet
//     (directory views) or scrolls to the latest turn (voice view —
//     the transcript IS the page there, so no sheet). When a reply
//     lands while the sheet is closed on a directory view, Row A shows
//     an unread indicator (dot + "New reply" text).
//   Row B: [Talk button] [text input, flex] [Send]. Talk is the shared
//     rectangular 56px button, visually PRIMARY; Send is visually
//     SECONDARY (outline/quiet, never a second accent-filled button).
//     On phones Row B stacks: Talk full-width on its own row above
//     input+Send. Talk is first in reading order and in tab order (the
//     bar sits in the DOM before the footer).
//   Row C (caption/status row): status line left (aria-live polite;
//     when spoken replies are off the idle line reads "Spoken replies
//     off — I'll answer in writing"), spoken-replies toggle right as
//     a quiet text toggle worded as a person ("I'll read replies out
//     loud", On/Off, aria-pressed). Mic-error notes live here,
//     replacing the status text.
// The bar lifts with visualViewport above the keyboard (single
// App-level implementation). Focusing the input changes nothing else:
// no expansion, no mode switch. The input draft persists across
// navigation (same bar, same mount — intended, not a leak).
//
// THE SHEET (directory views only): Row A toggles a sheet that expands
// UPWARD from the bar itself — the dock panel reborn as the bar's own
// expansion, same mount, same session, same Talk button (there is no
// second Talk mount when the sheet is open). Latest turn only (latest
// user bubble, latest guide bubble, that turn's cards max 3, suggestion
// chips) + a quiet "See the whole conversation" link (navigates to the
// voice view) + a quiet Start over link. It collapses back to the bar.
// It never auto-opens; it never scrolls the page; it never pushes the
// directory down (it overlays upward from the bar). The directory below
// stays fully usable and keeps its scroll position. If no conversation
// yet, the sheet shows the greeting + location line + starter chips.
// On profile views the sheet is text-only (the profile IS the card);
// if the latest turn is a different search, the sheet shows its text
// plus a "Show these providers" action that navigates to results.
import { useEffect, useRef, useState } from 'react';
import { QUICK_CHIPS, VOICE_LOGIC_VERSION, greetingFor } from '../lib/voice';
import type { Lang } from '../lib/voice';
import { latestTurn } from '../lib/chatSession';
import type { AssistantEngine } from '../lib/useAssistantEngine';
import AssistantResultCard from './AssistantResultCard';
import TalkButton, { PresencePebble, talkStatusLine } from './TalkButton';
import { ChevronIcon, CloseIcon } from './icons';
import type { Navigate, View } from '../App';

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export default function ConversationBar({ engine, view, navigate, lang, barRef }: {
  engine: AssistantEngine;
  view: View;
  navigate: Navigate;
  lang: Lang;
  /** App measures this element to size the app root's bottom padding. */
  barRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { session, s } = engine;
  const [sheetOpen, setSheetOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const rowARef = useRef<HTMLButtonElement | null>(null);
  const lastGuide = [...session.messages].reverse().find((m) => m.from === 'guide');
  const lastGuideId = lastGuide?.id ?? 0;
  const turn = latestTurn(session);
  const hasConversation = session.messages.length > 1;
  const isVoiceView = view === 'voice';
  const isProfileView = view === 'profile';

  // Unread: a reply that landed while the sheet was closed on a
  // directory view. On the voice view the visitor is looking at the
  // transcript, so replies are always "seen"; opening the sheet marks
  // them seen too.
  const seenGuideRef = useRef(0);
  useEffect(() => {
    if (isVoiceView) {
      seenGuideRef.current = lastGuideId;
      setUnread(false);
      return;
    }
    if (sheetOpen) {
      seenGuideRef.current = lastGuideId;
      setUnread(false);
      return;
    }
    if (lastGuideId > seenGuideRef.current) setUnread(true);
  }, [lastGuideId, sheetOpen, isVoiceView]);

  // Close the sheet when leaving for the voice view (the transcript IS
  // the page there) and when the view changes under it.
  useEffect(() => {
    if (isVoiceView) setSheetOpen(false);
  }, [isVoiceView]);

  // Lift the bar above the on-screen keyboard: the visual viewport
  // shrinks when the keyboard opens, and the fixed bar follows it.
  // Single App-level implementation (replaces the duplicated
  // composer-dock handling).
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      setKeyboardOffset(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    };
    vv.addEventListener('resize', onResize);
    onResize();
    return () => vv.removeEventListener('resize', onResize);
  }, []);

  // Escape closes the sheet (non-modal: no trap, background stays live).
  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSheetOpen(false);
        rowARef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheetOpen]);

  function submitInput() {
    const t = engine.input;
    engine.setInput('');
    engine.handleUserText(t);
  }

  function onRowA() {
    if (isVoiceView) {
      // The transcript IS the page: scroll to the latest turn.
      document.getElementById('latest-turn')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
      return;
    }
    setSheetOpen((v) => !v);
  }

  // Row C status: mic-error notes replace the status text; a
  // voice-unavailable browser shows the noMicSupport note; a fallback
  // recording distinguishes itself ("Recording — tap to stop"); when
  // spoken replies are off the idle line says so visibly.
  const statusText = !engine.voiceAvailable
    ? s.noMicSupport
    : engine.micNote ?? (engine.recording
      ? s.recordingStatus
      : !engine.soundOn && engine.mic === 'idle'
        ? s.spokenOffIdle
        : talkStatusLine(engine.mic, s));

  const preview = hasConversation ? lastGuide?.text ?? '' : s.hereToHelp;
  const shownResults = turn?.results?.slice(0, Math.min(3, turn.shown)) ?? [];
  const greetingText = greetingFor(new Date().getHours(), lang).text;

  return (
    <div
      className="conv-bar-wrap"
      data-voice-logic={VOICE_LOGIC_VERSION}
      style={keyboardOffset > 0 ? { transform: `translateY(${-keyboardOffset}px)` } : undefined}
    >
      {sheetOpen && !isVoiceView && (
        <section className="conversation-sheet" role="dialog" aria-label={s.guideName}>
          <header className="sheet-head">
            <PresencePebble />
            <div className="sheet-title">
              <h2>{s.guideName}</h2>
              <span>{engine.locationLabel}</span>
            </div>
            <button className="sheet-close" onClick={() => { setSheetOpen(false); rowARef.current?.focus(); }} aria-label={lang === 'es' ? 'Cerrar' : 'Close'}>
              <CloseIcon size={20} />
            </button>
          </header>
          <div className="sheet-body">
            {!hasConversation ? (
              <>
                <div className="bubble bubble-guide">
                  <div className="bubble-head">
                    <PresencePebble size={28} />
                    <span className="bubble-name">{s.guideName}</span>
                  </div>
                  <p>{greetingText}</p>
                </div>
                <p className="context-line">
                  <span>{s.yourLocation}: <strong>{engine.locationLabel}</strong></span>
                </p>
                <div className="voice-chips" aria-label="Quick choices">
                  {QUICK_CHIPS.map((chip) => (
                    <button key={chip.id} className="chip" onClick={() => engine.onChipTap(lang === 'es' ? chip.labelEs : chip.labelEn)}>
                      {lang === 'es' ? chip.labelEs : chip.labelEn}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                {(() => {
                  const turnMessages = session.messages.filter((m) => m.turnId === turn?.id);
                  const userMsg = turnMessages.find((m) => m.from === 'user');
                  const guideMsgs = turnMessages.filter((m) => m.from === 'guide');
                  const lastGuideMsg = guideMsgs[guideMsgs.length - 1];
                  return (
                    <>
                      {userMsg && (
                        <div className="bubble bubble-user"><p>{userMsg.text}</p></div>
                      )}
                      {lastGuideMsg && (
                        <div className="bubble bubble-guide">
                          <div className="bubble-head">
                            <PresencePebble size={28} />
                            <span className="bubble-name">{s.guideName}</span>
                          </div>
                          <p>{lastGuideMsg.text}</p>
                        </div>
                      )}
                    </>
                  );
                })()}
                {engine.interim && (
                  <div className="bubble bubble-interim" aria-live="off" aria-label={s.hearingNow}>
                    <p>“{engine.interim}…”</p>
                  </div>
                )}
                {/* Profile views are text-only (the profile IS the card).
                    If the latest turn is a different search, offer to
                    show its providers in the directory. */}
                {!isProfileView && turn && turn.results !== null && turn.results.length > 0 && (
                  <div className="sheet-results">
                    <p className="results-quiet">{s.resultsCount(turn.results.length)}</p>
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
                        />
                      ))}
                    </ul>
                  </div>
                )}
                {isProfileView && turn && turn.results !== null && turn.results.length > 0 && (
                  <div className="sheet-profile-action">
                    <button className="btn btn-secondary btn-sm" onClick={engine.seeAllInDirectory}>{s.showTheseProviders}</button>
                  </div>
                )}
                {turn && turn.suggestions.length > 0 && (
                  <div className="voice-suggestions" aria-label="Suggested replies">
                    {turn.suggestions.map((sug) => (
                      <button key={sug.label} className="chip chip-suggested" onClick={() => engine.onSuggestion(sug)}>
                        {sug.label}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
          <footer className="sheet-foot">
            <button className="inline-link" onClick={() => { setSheetOpen(false); navigate({ view: 'voice' }); }}>{s.seeWholeConversation}</button>
            <button className="inline-link" onClick={() => { setSheetOpen(false); engine.startOver(); }}>{s.startOver}</button>
          </footer>
        </section>
      )}

      <div className="conv-bar" ref={barRef}>
        {/* Row A: identity + sheet trigger. */}
        <button
          ref={rowARef}
          type="button"
          className="conv-row-a"
          onClick={onRowA}
          aria-expanded={isVoiceView ? undefined : sheetOpen}
        >
          <PresencePebble />
          <span className="conv-row-a-body">
            <span className="conv-row-a-name">{s.guideName}</span>
            <span className="conv-row-a-preview">{preview}</span>
          </span>
          {unread && !isVoiceView && (
            <span className="conv-unread"><span className="conv-unread-dot" aria-hidden="true" /><span>{s.newReply}</span></span>
          )}
          <ChevronIcon direction={sheetOpen && !isVoiceView ? 'up' : 'down'} size={18} />
        </button>

        {/* Row B: Talk (primary) + text input + Send (secondary). */}
        <div className="conv-row-b">
          <div className="conv-talk">
            <TalkButton mic={engine.mic} s={s} onTap={engine.onMicTap} unavailable={!engine.voiceAvailable} />
          </div>
          <input
            ref={engine.inputRef}
            className="text-input conv-input"
            value={engine.input}
            onChange={(e) => engine.setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitInput(); } }}
            placeholder={s.typePlaceholder}
            aria-label={s.typePlaceholder}
          />
          <button className="btn btn-secondary conv-send" type="button" disabled={!engine.input.trim()} onClick={submitInput}>{s.send}</button>
        </div>

        {/* Row C: status left, spoken-replies toggle right. */}
        <div className="conv-row-c">
          <p className="conv-status" aria-live="polite">{statusText}</p>
          <button
            className="conv-sound-toggle"
            onClick={engine.toggleSound}
            aria-pressed={engine.soundOn}
            aria-label={engine.soundOn ? s.spokenRepliesOn : s.spokenRepliesOff}
          >
            <span>{s.readAloud}</span>
            <span className="conv-sound-state">{engine.soundOn ? s.toggleOn : s.toggleOff}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
