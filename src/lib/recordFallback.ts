// MediaRecorder fallback — voice input for browsers that cannot stream
// mic audio to Gemini Live.
//
// The problem: the Live capture path needs the audio flavour of
// MediaStreamTrackProcessor, which WebKit/Safari does not implement
// (Chrome-only; Safari 18's standard version is video-only and
// worker-only). On iPhone, liveVoiceSupported() is false and tapping
// Talk out loud used to do nothing. This module is the fallback that
// keeps Gemini Live as the ONLY voice:
//
//   tap Talk -> MediaRecorder records (iOS Safari 14.5+ has it) ->
//   tap again (or 30 s max) stops -> the recording goes to
//   POST /api/transcribe, which transcribes it with Gemini
//   (server-side key, generateContent — still Gemini, never another
//   provider or on-device model) -> the transcript feeds the exact
//   same handleUserText pipeline as a Live transcript -> the reply is
//   still spoken by the Gemini Live session over its audio output
//   (plain HTMLAudioElement, as today).
//
// No Web Audio anywhere in this path either: MediaRecorder is not the
// Web Audio API — no AudioContext, no AudioWorklet, no ScriptProcessor,
// no Analyser. Silence auto-stop is NOT possible here: MediaRecorder
// yields opaque chunks with no audio levels, and analysing samples
// would need Web Audio (or a wasm decoder), both ruled out — so the
// stop is tap-to-stop plus the 30 s cap.
import type { Lang } from './voice';

/** Which voice input path this browser can use. The Live streaming path
 * is primary; the recorder fallback only engages where it is
 * unavailable; 'none' means neither works and the "can't listen" note
 * is the honest answer. */
export type VoicePath = 'live' | 'record' | 'none';

export function pickVoicePath(opts: {
  liveSupported: boolean;
  recorderSupported: boolean;
}): VoicePath {
  if (opts.liveSupported) return 'live';
  if (opts.recorderSupported) return 'record';
  return 'none';
}

/** MediaRecorder + getUserMedia: the fallback's only requirements. */
export function recordFallbackSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { MediaRecorder?: unknown };
  return (
    typeof w.MediaRecorder === 'function' &&
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

/** Mime types to try, in order. iOS Safari records audio/mp4 (AAC in an
 * MP4 container) — that is first, and Gemini's audio understanding
 * accepts audio/mp4. Chrome prefers Opus in WebM. A browser with no
 * isTypeSupported gets '' (let it choose its own default). */
export const RECORD_MIME_TYPES = [
  'audio/mp4',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
] as const;

export function pickRecordingMimeType(
  isTypeSupported?: (mimeType: string) => boolean,
): string {
  if (typeof isTypeSupported !== 'function') return '';
  for (const t of RECORD_MIME_TYPES) {
    try {
      if (isTypeSupported(t)) return t;
    } catch {
      /* a lying implementation: try the next one */
    }
  }
  return '';
}

/** One recording may not run forever: tap-to-stop, plus this cap. */
export const RECORD_MAX_MS = 30_000;

export const TRANSCRIBE_URL = '/api/transcribe';

export class TranscribeError extends Error {
  constructor(
    readonly kind: 'not-configured' | 'bad-audio' | 'failed',
    message: string,
  ) {
    super(message);
    this.name = 'TranscribeError';
  }
}

/** Send a recorded blob to the server transcription endpoint and get the
 * transcript back. The transcript is marked `source: 'fallback'` — an
 * internal debugging flag only; it is never shown to the visitor. */
export async function transcribeRecording(
  blob: Blob,
  lang: Lang,
  fetchFn: typeof fetch = fetch,
  url: string = TRANSCRIBE_URL,
  signal?: AbortSignal,
): Promise<{ transcript: string; source: 'fallback' }> {
  const res = await fetchFn(`${url}?lang=${lang}`, {
    method: 'POST',
    headers: { 'Content-Type': blob.type || 'audio/webm' },
    body: blob,
    ...(signal ? { signal } : {}),
  });
  if (res.status === 503) {
    throw new TranscribeError('not-configured', 'voice transcription is not set up on the server');
  }
  if (res.status === 400 || res.status === 413) {
    throw new TranscribeError('bad-audio', `recording was rejected (HTTP ${res.status})`);
  }
  if (!res.ok) {
    throw new TranscribeError('failed', `transcription endpoint returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as { transcript?: unknown };
  if (typeof data?.transcript !== 'string') {
    throw new TranscribeError('failed', 'transcription endpoint returned no transcript');
  }
  return { transcript: data.transcript, source: 'fallback' };
}

/** Minimal MediaRecorder surface this wrapper needs (injectable for tests).
 * The real MediaRecorder is cast at the default factory: its event
 * handlers carry a `this: MediaRecorder` binding the structural type
 * below does not. */
export interface RecorderLike {
  readonly state: string;
  readonly mimeType: string;
  ondataavailable: ((ev: { data: Blob }) => void) | null;
  onerror: (() => void) | null;
  onstop: (() => void) | null;
  start(timeslice?: number): void;
  stop(): void;
}

/**
 * One tap-to-talk recording. record() resolves with the audio blob when
 * stop() is called — or when the max duration is reached, whichever
 * comes first. The caller owns the MediaStream and stops its tracks
 * after record() settles.
 */
export class RecordFallback {
  private recorder: RecorderLike | null = null;
  private chunks: Blob[] = [];
  private maxTimer: ReturnType<typeof setTimeout> | null = null;
  private resolve: ((blob: Blob) => void) | null = null;
  private reject: ((e: Error) => void) | null = null;
  private done = false;

  constructor(
    private createRecorder: (
      stream: MediaStream,
      opts: MediaRecorderOptions,
    ) => RecorderLike = (stream, opts) =>
      new MediaRecorder(stream, opts) as unknown as RecorderLike,
    private maxMs: number = RECORD_MAX_MS,
  ) {}

  record(stream: MediaStream): Promise<Blob> {
    const w = typeof window !== 'undefined'
      ? (window as unknown as { MediaRecorder?: { isTypeSupported?: (t: string) => boolean } })
      : undefined;
    const isTypeSupported =
      typeof w?.MediaRecorder?.isTypeSupported === 'function'
        ? (t: string) => (w.MediaRecorder as { isTypeSupported: (t: string) => boolean }).isTypeSupported(t)
        : undefined;
    const mimeType = pickRecordingMimeType(isTypeSupported);
    return new Promise<Blob>((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
      this.done = false;
      this.chunks = [];
      let recorder: RecorderLike;
      try {
        recorder = this.createRecorder(stream, mimeType ? { mimeType } : {});
      } catch (e) {
        reject(e as Error);
        return;
      }
      this.recorder = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
      };
      recorder.onerror = () => this.finish(new Error('recording failed'));
      recorder.onstop = () => this.finish(null);
      try {
        recorder.start(250);
      } catch (e) {
        reject(e as Error);
        return;
      }
      this.maxTimer = setTimeout(() => this.stop(), this.maxMs);
    });
  }

  /** Stop now (the tap-to-stop). Resolves the pending record() promise. */
  stop(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        /* already stopped */
      }
    } else {
      this.finish(null);
    }
  }

  private finish(err: Error | null): void {
    if (this.done) return;
    this.done = true;
    if (this.maxTimer) {
      clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
    const blob = new Blob(this.chunks, { type: this.recorder?.mimeType || '' });
    if (err) this.reject?.(err);
    else this.resolve?.(blob);
    this.resolve = null;
    this.reject = null;
  }
}
