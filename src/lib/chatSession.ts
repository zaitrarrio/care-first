// Shared conversation session — the assistant's memory within a visit.
// The Care Guide lives on the voice view AND on the directory / results /
// profile views, behind one conversation bar owned by App.tsx. The
// conversation itself (messages, per-turn results, current search) lives
// here, in a module singleton with a tiny pub/sub, instead of inside any
// component. Navigating never loses the conversation; only a page reload
// — or Start over — starts a fresh one. Ephemeral UI state (mic, input
// text, the speech queue) stays in the engine, not here.
//
// PER-TURN MODEL (2026-12-06, unified conversation): the store used to
// be flat — one messages[] plus one global results/shown/suggestions/
// lastMentionedIndex — which cannot represent per-turn cards (a new
// search would overwrite the previous turn's cards, and an ordinal like
// "the second one" had no turn to resolve against). The model is now
// turn groups, stored EXPLICITLY in `turns`:
//
//   Turn = one user message + the guide replies + the results it
//   produced: { id, userMessageId, kind, searchRequest, results,
//   notices, shown, suggestions, lastMentionedIndex, highlightNpi,
//   highlightResult, summary }.
//
// - messages[] remains the transcript source of truth. Every message
//   carries the turnId of the turn it belongs to (attached automatically
//   by pushSessionMessage from the latest turn), so the transcript
//   groups into turns without re-deriving anything from text.
// - A user message starts a new turn, EXCEPT follow-ups that continue
//   the turn they answer: paging ("next" / "show me a few more"),
//   lookups ("what's the phone number for the first one?"),
//   call/directions, yes/no at confirmLocation, and navigation — the
//   engine decides (see useAssistantEngine). "Show them" after a count
//   is the one exception to the exception: revealing a count's results
//   starts a NEW search turn (the count turn keeps its summary and
//   collapses behind "Earlier in this conversation"). A new search or
//   refinement always starts a new turn.
// - Ordinal resolution ("call the first one") is against the LATEST
//   turn's results only.
// - A turn's results are written once, by the turn that produced them,
//   and never mutated afterwards. Restoring an old turn (tapping its
//   summary) RE-RUNS its search and appends it as a NEW turn; history
//   is never rewritten.
// - Only turns whose results are non-empty get a summary line (count-
//   only and site-question turns have no cards, so they have no summary).
// - `step`, `pending`, `active`, `lastSpoken`, `greeted` stay global:
//   they describe the conversation as a whole (what search is current,
//   where the guided flow is), not any one turn.
import type { ScoredProvider } from './data';
import type { SearchRequest, VoiceStep } from './voice';
import type { Lang } from './voice';

/** A message in the transcript. `transcriptSource` is an internal
 * debugging flag only — set to 'fallback' for user messages that
 * arrived as a MediaRecorder-fallback transcript (see recordFallback),
 * left unset for typed messages and Live transcripts. It is never
 * rendered. `turnId` is the turn the message belongs to, attached
 * automatically by pushSessionMessage. */
export interface ChatMessage {
  id: number;
  from: 'guide' | 'user';
  text: string;
  transcriptSource?: 'live' | 'fallback';
  turnId?: number;
}

/** A contextual quick reply. `action` runs an engine method directly
 * (show the results, open the directory, call the first one); otherwise
 * `phrase` is sent as the user's next message. Labels are computed in the
 * current language when the suggestion is made. */
export interface Suggestion {
  label: string;
  phrase: string;
  action?: 'showResults' | 'seeAll' | 'next' | 'callFirst' | 'directionsFirst' | 'profileMentioned' | 'callMentioned' | 'directionsMentioned' | 'startOver';
}

/** What kind of turn this is — what produced it, so the UI knows
 * whether it can have cards (search), a summary (search with results),
 * or neither (count / lookup / about / greeting). */
export type TurnKind = 'greeting' | 'search' | 'count' | 'lookup' | 'about' | 'other';

export interface Turn {
  id: number;
  /** The user message that started this turn, or null for the greeting
   * turn and for restored turns (which re-run a search with no new
   * user message). */
  userMessageId: number | null;
  kind: TurnKind;
  /** The search this turn ran, if any — the restore key. */
  searchRequest: SearchRequest | null;
  /** The providers this turn produced, or null when it produced none
   * (count answers, lookups, site questions). Written once, never
   * mutated afterwards — except `shown`, which grows when the visitor
   * pages ("next") within the same turn. */
  results: ScoredProvider[] | null;
  notices: string[];
  /** How many of `results` are shown (3, then 6, … on "next"). */
  shown: number;
  suggestions: Suggestion[];
  /** Index into this turn's `results` of the provider most recently
   * mentioned by the guide, so "call them" / "what's their phone
   * number?" resolve against THIS turn. */
  lastMentionedIndex: number;
  /** NPI of the card a lookup highlighted in this turn, if any. The
   * highlight is by NPI, never by index, so it cannot land on the
   * wrong card after navigation. */
  highlightNpi: string | null;
  /** A looked-up provider that is NOT in this turn's results, scored
   * for display as a single standalone card. Null when the looked-up
   * provider is already among the results (then it is highlighted
   * in place instead). */
  highlightResult: ScoredProvider | null;
  /** One-line collapsed summary for turns that had cards, e.g.
   * "3 dentists near 21044 — earlier search". Null for turns with
   * no cards. Computed when the turn's results land. */
  summary: string | null;
}

export interface ChatSession {
  messages: ChatMessage[];
  turns: Turn[];
  step: VoiceStep;
  pending: SearchRequest | null;
  active: SearchRequest;
  lastSpoken: string;
  greeted: boolean;
}

function freshTurn(id: number, kind: TurnKind, userMessageId: number | null): Turn {
  return {
    id,
    userMessageId,
    kind,
    searchRequest: null,
    results: null,
    notices: [],
    shown: 0,
    suggestions: [],
    lastMentionedIndex: -1,
    highlightNpi: null,
    highlightResult: null,
    summary: null,
  };
}

function freshSession(): ChatSession {
  return {
    messages: [],
    turns: [],
    step: 'greeting',
    pending: null,
    active: { radius: 10 },
    lastSpoken: '',
    greeted: false,
  };
}

let session: ChatSession = freshSession();
let msgId = 0;
let turnId = 0;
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

/** The latest turn — the one the visitor is talking to. Every engine
 * read of "the results on screen" goes through this, never through a
 * global results field (there is none any more). */
export function latestTurn(s: ChatSession = session): Turn | null {
  return s.turns.length > 0 ? s.turns[s.turns.length - 1] : null;
}

/** Start a new turn and make it the latest. The caller pushes the user
 * message afterwards; pushSessionMessage attaches it to this turn
 * automatically. */
export function createTurn(kind: TurnKind, userMessageId: number | null = null): Turn {
  turnId += 1;
  const turn = freshTurn(turnId, kind, userMessageId);
  session = { ...session, turns: [...session.turns, turn] };
  notify();
  return turn;
}

/** Patch one turn by id. The turn's results are written once when they
 * land and never rewritten afterwards — except `shown`, which grows on
 * "next" within the same turn. Restoring an old turn never calls this
 * on the old turn; it creates a new one. */
export function updateTurn(id: number, patch: Partial<Turn>): void {
  session = {
    ...session,
    turns: session.turns.map((t) => (t.id === id ? { ...t, ...patch } : t)),
  };
  notify();
}

export function pushSessionMessage(from: ChatMessage['from'], text: string, transcriptSource?: 'live' | 'fallback'): number {
  if (!text) return -1;
  msgId += 1;
  const turn = latestTurn();
  session = {
    ...session,
    messages: [
      ...session.messages,
      { id: msgId, from, text, ...(transcriptSource ? { transcriptSource } : {}), ...(turn ? { turnId: turn.id } : {}) },
    ],
  };
  notify();
  return msgId;
}

export function resetSession(): void {
  session = freshSession();
  notify();
}

/** Collapsed-summary wording for a turn that had cards. The word
 * "replaced" is deliberately absent: the old turn is history, not
 * something taken away. */
export function buildTurnSummary(count: number, label: string, zip: string, lang: Lang): string {
  const noun = lang === 'es'
    ? `${count} ${label}`
    : `${count} ${label}`;
  return lang === 'es'
    ? `${noun} cerca de ${zip} — búsqueda anterior`
    : `${noun} near ${zip} — earlier search`;
}
