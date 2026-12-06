// Gemini Live voice layer — replaces the old SpeechRecognition +
// speechSynthesis layer (src/lib/speech.ts, deleted).
//
// The user's constraint is literal: NO Web Audio anywhere in this path —
// no AudioContext, no AudioWorklet, no ScriptProcessor, no Analyser.
// Capture is getUserMedia + MediaStreamTrackProcessor (WebCodecs AudioData
// frames, resampled to 16 kHz mono PCM in plain JS — see pcm.ts).
// Playback is HTMLAudioElement fed with chunked WAV blobs of Gemini's
// 24 kHz PCM output. Nothing here touches the Web Audio API.
//
// Architecture (see BUILD_NOTES.md for the full write-up):
// - The browser never holds the Gemini API key. A Cloudflare Pages
//   Function (functions/api/live-token.ts) mints a short-lived ephemeral
//   token server-side; the browser opens Gemini's Live WebSocket with
//   that token (BidiGenerateContentConstrained, access_token).
// - Gemini is the VOICE, not the brain. Its only jobs are to transcribe
//   the visitor's speech and to read aloud the replies the app hands it
//   (SPEAK: turns — the gia-relay pattern). Every provider fact still
//   comes from src/lib/assistant.ts over providers.json; Gemini never
//   answers a question itself and never invents provider data.
// - The session's input transcripts feed the same handleUserText pipeline
//   as typed messages, so voice and text stay one conversation.
//
// Wire facts (verified Dec 2026 against the official docs and against
// the workspace's own gia-relay implementation, which runs the same
// protocol server-side):
// - token mint: POST https://generativelanguage.googleapis.com/v1beta/auth_tokens
//   with x-goog-api-key; body {uses, expireTime, newSessionExpireTime};
//   the token is the response's `name` (defaults: 1 min to start a
//   session, 30 min to send messages).
// - WS (ephemeral token):
//   wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.
//   v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=<token>
// - first frame MUST be {"setup": {...}}; wait for {"setupComplete": {}}
// - mic input: {"realtimeInput": {"audio": {"mimeType":
//   "audio/pcm;rate=16000", "data": "<base64>"}}} — raw 16-bit PCM,
//   16 kHz, little-endian, mono
// - model audio: serverContent.modelTurn.parts[].inlineData.data — raw
//   16-bit PCM, 24 kHz, little-endian, mono
// - serverContent.interrupted → barge-in; turnComplete → turn finished
// - goAway {timeLeft} → server will disconnect; sessionResumptionUpdate
//   carries a handle to resume on a fresh connection. Audio-only Live
//   sessions cap at ~15 minutes without compression; this session enables
//   contextWindowCompression (sliding window) AND proactively reconnects
//   with its resumption handle after 9 minutes.

import type { Lang } from './voice';
import {
  base64ToPcm16, encodeWavPcm16, floatTo16BitPCM, mixToMono,
  pcm16ToBase64, resampleTo16k,
} from './pcm';

export const LIVE_MODEL_DEFAULT = 'gemini-4-live';
/** Proven fallback (gia-relay runs this in production): override with the
 * GEMINI_LIVE_MODEL env var on the token endpoint's project, or pass
 * `model` in the options. */
export const LIVE_MODEL_FALLBACK = 'gemini-3.8-live';

export const GOOGLE_LIVE_WS_CONSTRAINED =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';

export const LIVE_VOICES = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Aoede'] as const;
export const DEFAULT_VOICE = 'Aoede';

/** Reconnect before the ~15 min audio-only Live cap (docs: reconnect
 * every 10 minutes; 9 leaves margin). */
export const SESSION_REFRESH_AFTER_MS = 9 * 60 * 1000;

/** One spoken turn may not hang the guide forever: if Gemini reports no
 * turn completion within this long, the turn is treated as done. */
export const SPEAK_TURN_WATCHDOG_MS = 25_000;

/** A connect that never completes must surface, not hang: the WebSocket
 * open + setup handshake normally take 1–3 s. There is NO watchdog on
 * the connect path otherwise — the speak watchdog above only arms
 * during speak turns, so a hung handshake used to leave the mic stuck
 * on "Connecting…" forever (seen Dec 6 in a browser whose wss egress
 * hangs without ever firing open or error). On timeout the session
 * reports 'unavailable' and the visitor can tap Talk out loud to retry.
 * Override per attempt in tests via `connectTimeoutMs`. */
export const CONNECT_TIMEOUT_MS = 15_000;

export const LIVE_TOKEN_URL = '/api/live-token';

/** Mic states the UI renders (VoiceGuide / AssistantDock). */
export type MicState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'transcribing'
  | 'speaking'
  | 'unsupported'
  | 'denied'
  | 'needs-setup';

/** Session states reported by the voice layer. */
export type LiveStatus =
  | 'idle'
  | 'connecting'
  | 'ready'
  | 'reconnecting'
  | 'unavailable'
  | 'needs-setup'
  | 'denied'
  | 'unsupported';

export function liveVoiceSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof (w as { MediaStreamTrackProcessor?: unknown }).MediaStreamTrackProcessor === 'function' &&
    typeof WebSocket === 'function'
  );
}

export function careGuideSystemPrompt(lang: Lang): string {
  const spoken = lang === 'es' ? 'Spanish' : 'English';
  return (
    'You are the voice of Care Guide, a friendly guide that helps visitors find doctors, dentists, and other care near them. ' +
    'Your job is ONLY to be the voice: transcribe what the visitor says, and read aloud exactly the replies you are given. ' +
    'When the visitor speaks, transcribe their words faithfully. Do NOT answer them, do NOT greet them, do NOT ask questions, do NOT add commentary. ' +
    'When you receive a turn whose text starts with "SPEAK:", read the message after it aloud, verbatim, in a warm natural voice. ' +
    'Say nothing else: no commentary, no answers, no paraphrase, no extra words. ' +
    `The visitor speaks ${spoken}. Transcribe in that language and read SPEAK: replies in that language. ` +
    'Never mention model or provider names. Never invent provider names, phone numbers, addresses, or availability — the app supplies every fact you read aloud.'
  );
}

// ------------------------------------------------------------------ frames

export function buildGeminiSetup(opts: {
  model?: string;
  voice?: string;
  lang: Lang;
  resumeHandle?: string | null;
}): Record<string, unknown> {
  return {
    setup: {
      model: `models/${opts.model ?? LIVE_MODEL_DEFAULT}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: opts.voice ?? DEFAULT_VOICE } },
        },
      },
      systemInstruction: { parts: [{ text: careGuideSystemPrompt(opts.lang) }] },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      realtimeInputConfig: {
        automaticActivityDetection: { disabled: false },
        activityHandling: 'START_OF_ACTIVITY_INTERRUPTS',
      },
      contextWindowCompression: { slidingWindow: {} },
      sessionResumption: opts.resumeHandle ? { handle: opts.resumeHandle } : {},
    },
  };
}

/** One message for Gemini to speak. `turnComplete: true` makes Gemini
 * respond (speak) immediately instead of waiting for more input. */
export function buildSpeakTurn(text: string): Record<string, unknown> {
  return {
    clientContent: {
      turns: [{ role: 'user', parts: [{ text: `SPEAK: ${text}` }] }],
      turnComplete: true,
    },
  };
}

/** Raw 16 kHz PCM16 audio from the mic, for Gemini's realtime input. */
export function buildRealtimeAudioFrame(pcm16Base64: string): Record<string, unknown> {
  return {
    realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: pcm16Base64 } },
  };
}

// ------------------------------------------------------------------ server-message parsing (pure, tested)

export interface ParsedGeminiMessage {
  setupComplete: boolean;
  /** Base64 16-bit PCM @ 24 kHz, one entry per modelTurn part. */
  audio: string[];
  inputTranscript: string;
  outputTranscript: string;
  interrupted: boolean;
  turnComplete: boolean;
  /** goAway timeLeft in ms, or null when absent. */
  goAwayMs: number | null;
  resumptionHandle: string | null;
  error: string | null;
}

export function parseGeminiServerMessage(raw: unknown): ParsedGeminiMessage {
  const out: ParsedGeminiMessage = {
    setupComplete: false,
    audio: [],
    inputTranscript: '',
    outputTranscript: '',
    interrupted: false,
    turnComplete: false,
    goAwayMs: null,
    resumptionHandle: null,
    error: null,
  };
  if (!raw || typeof raw !== 'object') return out;
  const msg = raw as Record<string, unknown>;

  if (msg.setupComplete !== undefined) out.setupComplete = true;

  const sc = msg.serverContent as Record<string, unknown> | undefined;
  if (sc) {
    const mt = sc.modelTurn as { parts?: Array<{ inlineData?: { data?: string } }> } | undefined;
    for (const part of mt?.parts ?? []) {
      if (part.inlineData?.data) out.audio.push(part.inlineData.data);
    }
    const inT = sc.inputTranscription as { text?: string } | undefined;
    if (typeof inT?.text === 'string') out.inputTranscript = inT.text;
    const outT = sc.outputTranscription as { text?: string } | undefined;
    if (typeof outT?.text === 'string') out.outputTranscript = outT.text;
    if (sc.interrupted === true) out.interrupted = true;
    if (sc.turnComplete === true) out.turnComplete = true;
  }

  const goAway = msg.goAway as { timeLeft?: string } | undefined;
  if (goAway?.timeLeft) {
    const secs = parseFloat(String(goAway.timeLeft)) || 0;
    out.goAwayMs = Math.round(secs * 1000);
  }
  const resume = msg.sessionResumptionUpdate as { newHandle?: string } | undefined;
  if (typeof resume?.newHandle === 'string') out.resumptionHandle = resume.newHandle;
  const err = msg.error as { message?: string } | undefined;
  if (typeof err?.message === 'string') out.error = err.message;
  return out;
}

// ------------------------------------------------------------------ token fetch

export class TokenError extends Error {
  constructor(
    readonly kind: 'needs-setup' | 'error',
    message: string,
  ) {
    super(message);
    this.name = 'TokenError';
  }
}

export interface LiveToken {
  token: string;
  expireTime?: string;
}

export async function fetchLiveToken(
  url: string = LIVE_TOKEN_URL,
  timeoutMs = 10_000,
  fetchFn: typeof fetch = fetch,
): Promise<LiveToken> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { signal: ctrl.signal });
    if (res.status === 503 || res.status === 404) {
      throw new TokenError('needs-setup', 'voice is not set up on the server (no Gemini key configured)');
    }
    if (!res.ok) throw new TokenError('error', `token endpoint returned HTTP ${res.status}`);
    const data = (await res.json()) as { token?: unknown; expireTime?: unknown };
    if (typeof data?.token !== 'string' || !data.token) {
      throw new TokenError('error', 'token endpoint returned no token');
    }
    return { token: data.token, expireTime: typeof data.expireTime === 'string' ? data.expireTime : undefined };
  } catch (e) {
    if (e instanceof TokenError) throw e;
    throw new TokenError('error', `could not reach the voice token endpoint: ${(e as Error)?.message ?? e}`);
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------------ playback (no Web Audio)
//
// Gemini's 24 kHz PCM is chunked into small WAV blobs and played through
// a plain HTMLAudioElement, one blob after another. Trade-off, stated
// honestly: there can be a tiny gap between blobs (tens of ms) and the
// first blob needs ~340 ms of audio before it starts, so replies begin
// a beat later than a Web Audio graph would. What it never does is stall:
// the queue always drains, and interruption clears it instantly.

/** Minimal audio-element surface the player needs (injectable for tests). */
export interface AudioLike {
  src: string;
  onended: (() => void) | null;
  play(): Promise<void> | void;
  pause(): void;
}

/** Samples accumulated before a WAV blob is cut (~340 ms at 24 kHz). */
export const PLAYER_FLUSH_SAMPLES = 8192;

export class PcmAudioPlayer {
  private audio: AudioLike | null = null;
  private queue: string[] = [];
  private pending: Int16Array[] = [];
  private pendingLen = 0;
  private playing = false;
  private currentUrl: string | null = null;
  private speaking = false;
  private quietTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private onSpeakingChange?: (speaking: boolean) => void,
    private createAudio: () => AudioLike = () => new Audio() as unknown as AudioLike,
    private createObjectUrl: (blob: Blob) => string = (blob) => URL.createObjectURL(blob),
    private revokeObjectUrl: (url: string) => void = (url) => URL.revokeObjectURL(url),
  ) {}

  /** Call inside the mic-tap gesture: creates the element and unlocks
   * playback on iOS by playing a short silent WAV blob. */
  unlock(): void {
    try {
      const el = this.ensureAudio();
      const silence = encodeWavPcm16(new Int16Array(2400), 24000); // 0.1 s
      el.src = this.createObjectUrl(new Blob([silence as BlobPart], { type: 'audio/wav' }));
      void el.play()?.catch?.(() => undefined);
    } catch {
      /* playback stays locked until the first real chunk; not fatal */
    }
  }

  /** Feed model audio (base64 16-bit PCM @ 24 kHz), in order. */
  push(pcm24kBase64: string): void {
    if (!pcm24kBase64) return;
    const samples = base64ToPcm16(pcm24kBase64);
    this.pending.push(samples);
    this.pendingLen += samples.length;
    this.setSpeaking(true);
    if (this.pendingLen >= PLAYER_FLUSH_SAMPLES) this.flush();
  }

  /** Cut a WAV blob from whatever has accumulated and queue it. */
  flush(): void {
    if (this.pendingLen === 0) return;
    const all = new Int16Array(this.pendingLen);
    let at = 0;
    for (const chunk of this.pending) {
      all.set(chunk, at);
      at += chunk.length;
    }
    this.pending = [];
    this.pendingLen = 0;
    const wav = encodeWavPcm16(all, 24000);
    this.queue.push(this.createObjectUrl(new Blob([wav as BlobPart], { type: 'audio/wav' })));
    if (!this.playing) this.playNext();
  }

  /** Stop everything now (barge-in): drop the queue and the audio. */
  interrupt(): void {
    this.queue = [];
    this.pending = [];
    this.pendingLen = 0;
    if (this.audio) {
      try {
        this.audio.pause();
      } catch {
        /* already stopped */
      }
    }
    if (this.currentUrl) {
      this.revokeObjectUrl(this.currentUrl);
      this.currentUrl = null;
    }
    this.playing = false;
    this.setSpeaking(false);
  }

  stop(): void {
    this.interrupt();
  }

  get queuedBlobs(): number {
    return this.queue.length;
  }

  private ensureAudio(): AudioLike {
    if (!this.audio) {
      const el = this.createAudio();
      el.onended = () => this.playNext();
      this.audio = el;
    }
    return this.audio;
  }

  private playNext(): void {
    const url = this.queue.shift();
    if (this.currentUrl) {
      this.revokeObjectUrl(this.currentUrl);
      this.currentUrl = null;
    }
    if (!url) {
      this.playing = false;
      // A short quiet window before reporting "not speaking", so a pause
      // between model chunks doesn't flicker the UI.
      if (this.quietTimer) clearTimeout(this.quietTimer);
      this.quietTimer = setTimeout(() => {
        this.quietTimer = null;
        this.setSpeaking(false);
      }, 300);
      return;
    }
    if (this.quietTimer) {
      clearTimeout(this.quietTimer);
      this.quietTimer = null;
    }
    this.playing = true;
    this.currentUrl = url;
    const el = this.ensureAudio();
    el.src = url;
    try {
      const p = el.play();
      if (p && typeof (p as Promise<void>).catch === 'function') {
        (p as Promise<void>).catch(() => {
          // Playback rejected (e.g. not unlocked yet) — drop this blob and
          // move on instead of stalling the queue.
          this.playNext();
        });
      }
    } catch {
      this.playNext();
    }
  }

  private setSpeaking(speaking: boolean): void {
    if (this.speaking === speaking) return;
    this.speaking = speaking;
    this.onSpeakingChange?.(speaking);
  }
}

// ------------------------------------------------------------------ live session

/** Minimal WebSocket surface the session needs (injectable for tests). */
export interface GeminiSocketEvent {
  data?: unknown;
  code?: number;
  reason?: string;
}

export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (ev: GeminiSocketEvent) => void,
  ): void;
}

export interface GeminiLiveEvents {
  onStatus?: (status: LiveStatus) => void;
  /** Speech-to-text of visitor audio (latest transcript so far). */
  onInputTranscript?: (text: string) => void;
  /** Transcript of what Gemini itself just spoke. */
  onOutputTranscript?: (text: string) => void;
  /** Barge-in: visitor started speaking; stop playing queued audio. */
  onInterrupted?: () => void;
  /** A turn finished; accumulated input/output transcripts for the turn. */
  onTurnComplete?: (inputText: string, outputText: string) => void;
  onError?: (message: string) => void;
  onSpeakingChange?: (speaking: boolean) => void;
}

export interface GeminiLiveVoiceOptions {
  tokenUrl?: string;
  lang: Lang;
  model?: string;
  voice?: string;
  events?: GeminiLiveEvents;
  createSocket?: (url: string) => SocketLike;
  fetchTokenFn?: () => Promise<LiveToken>;
  createAudio?: () => AudioLike;
  /** False in tests / Node: skip mic capture entirely. */
  enableCapture?: boolean;
  maxReconnectAttempts?: number;
  reconnectDelayMs?: number;
  /** Bound for one connect attempt (WS open + setup handshake). */
  connectTimeoutMs?: number;
}

interface SpeakItem {
  text: string;
  onDone: () => void;
}

/**
 * One Gemini Live voice session for the Care Guide. Owns the WebSocket to
 * Google (opened with a short-lived ephemeral token), the mic capture
 * (MediaStreamTrackProcessor, no Web Audio) and the spoken replies
 * (SPEAK: turns played through the WAV-blobs player).
 *
 * The engine drives it: connect() on mic tap, speak() for every reply,
 * disconnect() on unmount / start-over. Speech never gates the UI — if
 * there is no session, speak() completes immediately and the text reply
 * is already on screen.
 */
export class GeminiLiveVoice {
  private socket: SocketLike | null = null;
  private setupComplete = false;
  private connecting = false;
  private closedIntentionally = false;
  private reconnecting = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private queuedFrames: string[] = [];
  private resumptionHandle: string | null = null;
  private token: string | null = null;
  private tokenExpiresAt = 0;
  private inputText = '';
  private outputText = '';
  private turnHadOutput = false;
  private startedAtMs = Date.now();
  private refreshing = false;
  private speakQueue: SpeakItem[] = [];
  private speakInFlight: SpeakItem | null = null;
  private speakWatchdog: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  /** A connect timeout closes the socket itself; the close handler must
   * report 'unavailable' once instead of scheduling a reconnect loop
   * the visitor cannot see. */
  private suppressReconnectOnce = false;
  private micStream: MediaStream | null = null;
  private captureReader: ReadableStreamDefaultReader<AudioData> | null = null;
  private captureActive = false;
  private captureAccum: Float32Array[] = [];
  private captureAccumLen = 0;
  private muted = false;
  private lang: Lang;
  private readonly model: string;
  private readonly voice: string;
  private readonly tokenUrl: string;
  private readonly enableCapture: boolean;
  private readonly maxReconnectAttempts: number;
  private readonly reconnectDelayMs: number;
  private readonly connectTimeoutMs: number;
  private readonly player: PcmAudioPlayer;

  constructor(private opts: GeminiLiveVoiceOptions) {
    this.lang = opts.lang;
    this.model = opts.model ?? LIVE_MODEL_DEFAULT;
    this.voice = opts.voice ?? DEFAULT_VOICE;
    this.tokenUrl = opts.tokenUrl ?? LIVE_TOKEN_URL;
    this.enableCapture = opts.enableCapture ?? true;
    this.maxReconnectAttempts = opts.maxReconnectAttempts ?? 5;
    this.reconnectDelayMs = opts.reconnectDelayMs ?? 1000;
    this.connectTimeoutMs = opts.connectTimeoutMs ?? CONNECT_TIMEOUT_MS;
    this.player = new PcmAudioPlayer(
      (speaking) => this.opts.events?.onSpeakingChange?.(speaking),
      opts.createAudio,
    );
  }

  get ready(): boolean {
    return this.setupComplete && this.socket?.readyState === 1;
  }

  get connected(): boolean {
    return this.socket !== null && this.socket.readyState === 1 && this.setupComplete;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** The mic language for the next session (system prompt). Applies on
   * the next connect; a live session keeps transcribing in whatever
   * language the visitor actually speaks. */
  setLang(lang: Lang): void {
    this.lang = lang;
  }

  /** Open the session: fetch an ephemeral token, open the WebSocket,
   * wait for setupComplete, then start mic capture. Reports progress
   * through onStatus; never throws for expected failures. */
  async connect(): Promise<void> {
    if (this.socket || this.connecting) return;
    this.closedIntentionally = false;
    this.connecting = true;
    this.opts.events?.onStatus?.('connecting');
    try {
      const token = await this.ensureToken();
      this.connectSocket(token);
      this.armConnectTimer();
    } catch (e) {
      this.connecting = false;
      if (e instanceof TokenError && e.kind === 'needs-setup') {
        this.opts.events?.onStatus?.('needs-setup');
        this.opts.events?.onError?.('Voice needs setup: no Gemini key is configured on the server yet.');
      } else {
        this.opts.events?.onStatus?.('unavailable');
        this.opts.events?.onError?.((e as Error)?.message ?? 'could not start the voice session');
      }
    }
  }

  /** Retry mic capture on a live session (e.g. the visitor enabled the
   * mic after a denial). No-op when nothing is connected. */
  retryCapture(): void {
    if (!this.connected || this.captureActive) return;
    void this.startCapture();
  }

  /** End the session and release mic/audio resources. */
  disconnect(): void {
    this.closedIntentionally = true;
    this.clearReconnect();
    this.clearRefreshTimer();
    this.clearSpeakWatchdog();
    this.clearConnectTimer();
    this.speakQueue = [];
    this.speakInFlight = null;
    try {
      this.socket?.close(1000, 'client disconnect');
    } catch {
      /* already gone */
    }
    this.socket = null;
    this.setupComplete = false;
    this.connecting = false;
    this.stopCapture();
    this.player.stop();
    this.opts.events?.onStatus?.('idle');
  }

  /** Drop outgoing mic audio without tearing down the session. */
  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  /** Read a reply aloud (verbatim, via a SPEAK: turn). Calls onDone when
   * the turn finishes speaking, or after the watchdog if Gemini never
   * reports completion — the caller must never wait forever. With no
   * session, onDone fires immediately: the text reply is already shown. */
  speak(text: string, onDone?: () => void): void {
    if (!text.trim()) {
      onDone?.();
      return;
    }
    if (!this.connected) {
      onDone?.();
      return;
    }
    this.speakQueue.push({ text, onDone: onDone ?? (() => undefined) });
    this.pumpSpeak();
  }

  /** Stop any spoken reply now (user tapped the mic while speaking, or
   * barged in): clears the local playback queue and the pending turns. */
  interruptSpeech(): void {
    this.player.interrupt();
    this.speakQueue = [];
    if (this.speakInFlight) {
      const item = this.speakInFlight;
      this.speakInFlight = null;
      this.clearSpeakWatchdog();
      item.onDone();
    }
  }

  /** Unlock <audio> playback. Call inside the mic-tap gesture (iOS). */
  unlockAudio(): void {
    this.player.unlock();
  }

  // ------------------------------------------------------------ internals

  private async ensureToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiresAt - 60_000) return this.token;
    const t = this.opts.fetchTokenFn
      ? await this.opts.fetchTokenFn()
      : await fetchLiveToken(this.tokenUrl);
    this.token = t.token;
    this.tokenExpiresAt = t.expireTime ? Date.parse(t.expireTime) : Date.now() + 30 * 60 * 1000;
    return this.token;
  }

  private connectSocket(token: string): void {
    const url = `${GOOGLE_LIVE_WS_CONSTRAINED}?access_token=${encodeURIComponent(token)}`;
    const socket = this.opts.createSocket
      ? this.opts.createSocket(url)
      : (new WebSocket(url) as unknown as SocketLike);
    this.socket = socket;
    this.setupComplete = false;
    socket.addEventListener('open', () => {
      try {
        socket.send(JSON.stringify(buildGeminiSetup({
          model: this.model,
          voice: this.voice,
          lang: this.lang,
          resumeHandle: this.resumptionHandle,
        })));
      } catch {
        /* send failed; close handler will reconnect */
      }
    });
    socket.addEventListener('message', (ev) => this.handleMessage(ev));
    socket.addEventListener('close', () => this.handleClose());
    socket.addEventListener('error', () => {
      if (!this.setupComplete) {
        this.clearConnectTimer();
        this.connecting = false;
        this.opts.events?.onStatus?.('unavailable');
        this.opts.events?.onError?.('voice connection error');
      }
    });
  }

  /** Bound one connect attempt: if the WebSocket never opens or the
   * setup handshake never completes, surface 'unavailable' instead of
   * leaving the mic on "Connecting…" forever. The speak watchdog does
   * NOT cover this — it only arms during speak turns. */
  private armConnectTimer(): void {
    this.clearConnectTimer();
    this.connectTimer = setTimeout(() => this.onConnectTimeout(), this.connectTimeoutMs);
  }

  private clearConnectTimer(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  private onConnectTimeout(): void {
    this.connectTimer = null;
    if (this.closedIntentionally || this.setupComplete || !this.connecting) return;
    this.connecting = false;
    this.suppressReconnectOnce = true;
    try {
      this.socket?.close(1000, 'connect timeout');
    } catch {
      /* already gone */
    }
    if (!this.socket || this.socket.readyState === 3) {
      // No close event will come: report now instead of waiting on it.
      this.suppressReconnectOnce = false;
      this.opts.events?.onStatus?.('unavailable');
      this.opts.events?.onError?.('voice connection timed out — tap Talk out loud to try again');
    }
  }

  private sendOrQueue(frame: string): void {
    if (this.setupComplete && this.socket?.readyState === 1) {
      try {
        this.socket.send(frame);
        return;
      } catch {
        /* fall through to queue */
      }
    }
    this.queuedFrames.push(frame);
  }

  private flushQueue(): void {
    if (!this.socket || this.socket.readyState !== 1) return;
    for (const frame of this.queuedFrames) {
      try {
        this.socket.send(frame);
      } catch {
        /* socket died mid-flush; close handler reconnects */
      }
    }
    this.queuedFrames = [];
  }

  private pumpSpeak(): void {
    if (this.speakInFlight) return;
    const item = this.speakQueue.shift();
    if (!item) return;
    this.speakInFlight = item;
    this.turnHadOutput = false;
    this.sendOrQueue(JSON.stringify(buildSpeakTurn(item.text)));
    this.armSpeakWatchdog();
  }

  private completeSpeakTurn(): void {
    if (!this.speakInFlight) return;
    const item = this.speakInFlight;
    this.speakInFlight = null;
    this.clearSpeakWatchdog();
    item.onDone();
    this.pumpSpeak();
  }

  private armSpeakWatchdog(): void {
    this.clearSpeakWatchdog();
    this.speakWatchdog = setTimeout(() => {
      this.speakWatchdog = null;
      // Gemini never reported the turn complete — move on anyway so the
      // guide can never stall waiting on audio.
      this.completeSpeakTurn();
    }, SPEAK_TURN_WATCHDOG_MS);
  }

  private clearSpeakWatchdog(): void {
    if (this.speakWatchdog) clearTimeout(this.speakWatchdog);
    this.speakWatchdog = null;
  }

  private handleMessage(ev: GeminiSocketEvent): void {
    let parsed: ParsedGeminiMessage;
    try {
      parsed = parseGeminiServerMessage(JSON.parse(String(ev.data ?? '')));
    } catch {
      return;
    }
    if (parsed.error) {
      this.opts.events?.onStatus?.('unavailable');
      this.opts.events?.onError?.(parsed.error);
      return;
    }
    if (parsed.setupComplete) {
      this.setupComplete = true;
      this.connecting = false;
      this.reconnectAttempts = 0;
      this.refreshing = false;
      this.clearConnectTimer();
      this.startedAtMs = Date.now();
      this.opts.events?.onStatus?.('ready');
      this.flushQueue();
      this.armRefreshTimer();
      void this.startCapture();
      return;
    }
    if (parsed.resumptionHandle) this.resumptionHandle = parsed.resumptionHandle;
    for (const audio of parsed.audio) {
      this.turnHadOutput = true;
      this.player.push(audio);
    }
    if (parsed.inputTranscript) {
      this.inputText = parsed.inputTranscript;
      this.opts.events?.onInputTranscript?.(parsed.inputTranscript);
    }
    if (parsed.outputTranscript) {
      this.outputText = parsed.outputTranscript;
      this.turnHadOutput = true;
      this.opts.events?.onOutputTranscript?.(parsed.outputTranscript);
    }
    if (parsed.interrupted) {
      // Visitor barged in: stop what we're playing, now.
      this.interruptSpeech();
      this.opts.events?.onInterrupted?.();
    }
    if (parsed.turnComplete) {
      const input = this.inputText;
      const output = this.outputText;
      this.inputText = '';
      this.outputText = '';
      // Only a turn that actually produced model output completes a
      // SPEAK: turn. A bare input turn (visitor spoke, Gemini only
      // transcribed) must not end the spoken reply early; the watchdog
      // covers the case where Gemini never speaks at all.
      if (this.speakInFlight && (this.turnHadOutput || output)) {
        this.player.flush();
        this.completeSpeakTurn();
      }
      this.turnHadOutput = false;
      this.opts.events?.onTurnComplete?.(input, output);
    }
    if (parsed.goAwayMs !== null) {
      this.scheduleReconnect(Math.min(Math.max(parsed.goAwayMs - 500, 0), 30_000));
    }
  }

  /** Proactive reconnect before the ~15 min Live cap, on a timer (not on
   * message arrival — a silent session must refresh too). */
  private armRefreshTimer(): void {
    this.clearRefreshTimer();
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      if (!this.closedIntentionally && this.setupComplete && !this.refreshing) this.refresh();
    }, SESSION_REFRESH_AFTER_MS);
  }

  private clearRefreshTimer(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
  }

  private handleClose(): void {
    this.socket = null;
    this.setupComplete = false;
    this.clearConnectTimer();
    this.clearRefreshTimer();
    this.stopCapture();
    if (this.closedIntentionally) return;
    if (this.suppressReconnectOnce) {
      // A connect timeout closed this socket: report once, do not loop.
      this.suppressReconnectOnce = false;
      this.opts.events?.onStatus?.('unavailable');
      this.opts.events?.onError?.('voice connection timed out — tap Talk out loud to try again');
      return;
    }
    if (this.reconnecting) {
      // Planned refresh: reconnect now, keeping the resumption handle.
      this.reconnecting = false;
      this.refreshing = false;
      void this.connect();
      return;
    }
    this.scheduleReconnect(this.reconnectDelayMs * Math.max(1, this.reconnectAttempts + 1));
  }

  private refresh(): void {
    if (this.refreshing || !this.socket) return;
    this.refreshing = true;
    this.reconnecting = true;
    try {
      this.socket.close(1000, 'session refresh');
    } catch {
      this.reconnecting = false;
      this.refreshing = false;
    }
  }

  private scheduleReconnect(delayMs: number): void {
    if (this.closedIntentionally) return;
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.connecting = false;
      this.opts.events?.onStatus?.('unavailable');
      this.opts.events?.onError?.('voice session ended — please tap Talk out loud to start again');
      return;
    }
    this.reconnectAttempts++;
    this.opts.events?.onStatus?.('reconnecting');
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedIntentionally) void this.connect();
    }, delayMs);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  // ------------------------------------------------------------ capture (no Web Audio)

  private async startCapture(): Promise<void> {
    if (!this.enableCapture) return;
    if (!liveVoiceSupported()) {
      this.opts.events?.onStatus?.('unsupported');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      const name = (e as Error)?.name ?? '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        this.opts.events?.onStatus?.('denied');
        this.opts.events?.onError?.('audio input access is off');
      } else {
        this.opts.events?.onStatus?.('unsupported');
        this.opts.events?.onError?.('no audio input was found');
      }
      return;
    }
    this.micStream = stream;
    const track = stream.getAudioTracks()[0];
    if (!track) {
      this.opts.events?.onStatus?.('unsupported');
      return;
    }
    try {
      const w = window as unknown as {
        MediaStreamTrackProcessor: new (opts: { track: MediaStreamTrack }) => {
          readable: ReadableStream<AudioData>;
        };
      };
      const processor = new w.MediaStreamTrackProcessor({ track });
      const reader = processor.readable.getReader();
      this.captureReader = reader;
      this.captureActive = true;
      // Consume AudioData frames until the session ends. Each frame is
      // mixed to mono, resampled to 16 kHz in plain JS, and buffered
      // into ~100 ms chunks before sending.
      for (;;) {
        if (!this.captureActive) break;
        const { value, done } = await reader.read();
        if (done || !value) break;
        try {
          this.handleAudioData(value);
        } finally {
          try {
            value.close();
          } catch {
            /* already closed */
          }
        }
      }
    } catch {
      // MediaStreamTrackProcessor unavailable after all — the session can
      // still speak typed replies; only live mic input is off.
      this.opts.events?.onStatus?.('unsupported');
      this.opts.events?.onError?.('this browser cannot stream audio input to the voice session');
    }
  }

  private handleAudioData(data: AudioData): void {
    if (this.muted || !this.connected) return;
    const frames = data.numberOfFrames;
    if (frames <= 0) return;
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < data.numberOfChannels; ch++) {
      const buf = new Float32Array(frames);
      data.copyTo(buf, { planeIndex: ch });
      channels.push(buf);
    }
    const mono = mixToMono(channels);
    const resampled = resampleTo16k(mono, data.sampleRate);
    if (resampled.length === 0) return;
    this.captureAccum.push(resampled);
    this.captureAccumLen += resampled.length;
    // ~100 ms of 16 kHz audio per frame sent to Gemini.
    if (this.captureAccumLen >= 1600) {
      const all = new Float32Array(this.captureAccumLen);
      let at = 0;
      for (const chunk of this.captureAccum) {
        all.set(chunk, at);
        at += chunk.length;
      }
      this.captureAccum = [];
      this.captureAccumLen = 0;
      const pcm = floatTo16BitPCM(all);
      this.sendOrQueue(JSON.stringify(buildRealtimeAudioFrame(pcm16ToBase64(pcm))));
    }
  }

  private stopCapture(): void {
    this.captureActive = false;
    this.captureAccum = [];
    this.captureAccumLen = 0;
    try {
      void this.captureReader?.cancel();
    } catch {
      /* already closed */
    }
    this.captureReader = null;
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;
  }
}
