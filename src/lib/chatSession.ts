// Shared conversation session — the assistant's memory within a visit.
// The Care Guide lives on the voice view AND as a floating dock on the
// directory / results / profile views. Both are separate React mounts, so
// the conversation itself (messages, current search, results on screen,
// which provider was last mentioned) lives here, in a module singleton
// with a tiny pub/sub, instead of inside either component. Closing the
// dock or navigating never loses the conversation; only a page reload
// starts a fresh one. Ephemeral UI state (mic, input text, the speech
// queue) stays local to whichever component is mounted.
import type { ScoredProvider } from './data';
import type { SearchRequest, VoiceStep } from './voice';

/** A message in the transcript. `transcriptSource` is an internal
 * debugging flag only — set to 'fallback' for user messages that
 * arrived as a MediaRecorder-fallback transcript (see recordFallback),
 * left unset for typed messages and Live transcripts. It is never
 * rendered. */
export interface ChatMessage { id: number; from: 'guide' | 'user'; text: string; transcriptSource?: 'live' | 'fallback' }

/** A contextual quick reply. `action` runs an engine method directly
 * (show the results, open the directory, call the first one); otherwise
 * `phrase` is sent as the user's next message. Labels are computed in the
 * current language when the suggestion is made. */
export interface Suggestion {
  label: string;
  phrase: string;
  action?: 'showResults' | 'seeAll' | 'next' | 'callFirst' | 'directionsFirst' | 'profileMentioned' | 'callMentioned' | 'directionsMentioned' | 'startOver';
}

export interface ChatSession {
  messages: ChatMessage[];
  step: VoiceStep;
  pending: SearchRequest | null;
  active: SearchRequest;
  results: ScoredProvider[] | null;
  notices: string[];
  shown: number;
  lastSpoken: string;
  /** Index into `results` of the provider most recently mentioned by the
   * guide, so "call them" / "what's their phone number?" resolve. */
  lastMentionedIndex: number;
  greeted: boolean;
  suggestions: Suggestion[];
}

function freshSession(): ChatSession {
  return {
    messages: [],
    step: 'greeting',
    pending: null,
    active: { radius: 10 },
    results: null,
    notices: [],
    shown: 0,
    lastSpoken: '',
    lastMentionedIndex: -1,
    greeted: false,
    suggestions: [],
  };
}

let session: ChatSession = freshSession();
let msgId = 0;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

export function getSession(): ChatSession {
  return session;
}

export function subscribeSession(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function updateSession(patch: Partial<ChatSession>): void {
  session = { ...session, ...patch };
  notify();
}

export function pushSessionMessage(from: ChatMessage['from'], text: string, transcriptSource?: 'live' | 'fallback'): void {
  if (!text) return;
  msgId += 1;
  session = { ...session, messages: [...session.messages, { id: msgId, from, text, ...(transcriptSource ? { transcriptSource } : {}) }] };
  notify();
}

export function resetSession(): void {
  session = freshSession();
  notify();
}
