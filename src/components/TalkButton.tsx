// Shared voice affordance + guide presence. ONE Talk button, rendered
// exactly once, in the App-level conversation bar — never in a view, a
// dock, or a composer. One rectangular button (10px radius, accent fill,
// white text, 56px tall) whose label itself changes with state; the
// status line lives in the bar's Row C, not here. No mic disc, no
// pulsing ring, no animation — state is the label text plus a tint
// background on the container when active. The guide's presence is one
// consistent non-face mark: a 32px soft pebble in tint containing only
// the sound-line mark, always paired with the full text label "Care
// Guide" beside it, never the mark alone.
import { SoundLineIcon } from './icons';
import type { MicState } from '../lib/geminiLive';
import type { UiStrings } from '../lib/i18n';

export function PresencePebble({ size = 32 }: { size?: number }) {
  return (
    <span className={size === 28 ? 'presence-pebble presence-pebble-sm' : 'presence-pebble'} aria-hidden="true">
      <SoundLineIcon size={size === 28 ? 18 : 20} />
    </span>
  );
}

export function talkLabel(mic: MicState, s: UiStrings): string {
  switch (mic) {
    case 'listening': return s.talkListening;
    case 'speaking': return s.talkSpeaking;
    case 'transcribing': return s.transcribingStatus;
    case 'thinking':
    case 'connecting': return s.talkConnecting;
    default: return s.talkOutLoud;
  }
}

export function talkStatusLine(mic: MicState, s: UiStrings): string {
  switch (mic) {
    case 'listening': return s.listeningStatus;
    case 'speaking': return s.speakingStatus;
    case 'transcribing': return s.transcribingStatus;
    case 'thinking':
    case 'connecting': return s.connectingStatus;
    default: return s.idleStatus;
  }
}

export default function TalkButton({ mic, s, onTap, unavailable }: {
  mic: MicState;
  s: UiStrings;
  onTap: () => void;
  /** No voice path works on this browser (no Live, no MediaRecorder):
   * the button stays visible but renders as a white secondary button,
   * disabled — never hidden. */
  unavailable?: boolean;
}) {
  const busy = mic === 'thinking' || mic === 'connecting' || mic === 'transcribing';
  const active = mic === 'listening' || mic === 'speaking';
  const disabled = busy || !!unavailable;
  return (
    <div className={active ? 'talk-wrap talk-wrap-active' : 'talk-wrap'}>
      <button
        type="button"
        className={unavailable ? 'talk-btn talk-btn-unavailable' : 'talk-btn'}
        onClick={onTap}
        disabled={disabled}
        aria-disabled={disabled}
        aria-pressed={mic === 'listening'}
        aria-label={talkLabel(mic, s)}
      >
        <SoundLineIcon size={20} />
        <span>{talkLabel(mic, s)}</span>
      </button>
    </div>
  );
}
