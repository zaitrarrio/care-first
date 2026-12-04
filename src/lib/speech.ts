// Browser speech wrappers: SpeechRecognition for listening, speechSynthesis
// for spoken replies. Everything here is feature-detected — when the browser
// has no SpeechRecognition the UI falls back to typing/tapping, and when it
// has no speechSynthesis the guide answers in text only. Never a dead end.
//
// The hard lesson from the user's Nov 2025 prototype test: the mic must be
// big and obvious, and the guide MUST speak its replies out loud —
// transcription alone is not a conversation. So speak() is a first-class
// part of every guide turn, with a visible speaking state and an on/off toggle.

import type { Lang } from './voice';

export type MicState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'unsupported' | 'denied';

export function speechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return typeof w.SpeechRecognition === 'function' || typeof w.webkitSpeechRecognition === 'function';
}

export function speechSynthesisSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'speechSynthesis' in window && typeof window.speechSynthesis?.speak === 'function';
}

export function recognitionLang(lang: Lang): string {
  return lang === 'es' ? 'es-US' : 'en-US';
}

export function synthesisLang(lang: Lang): string {
  return lang === 'es' ? 'es-US' : 'en-US';
}

export interface RecognitionHandle {
  stop: () => void;
}

/** Start one listening turn. Calls onInterim with the live transcript and
 * onFinal once with the completed utterance. onError fires for 'not-allowed'
 * (mic denied) and other recognition errors. */
interface RecognitionResultItem { 0: { transcript: string }; isFinal: boolean }
interface RecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<RecognitionResultItem> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export function startListening(opts: {
  lang: Lang;
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (kind: 'denied' | 'error') => void;
  onEnd: () => void;
}): RecognitionHandle | null {
  const w = window as unknown as Record<string, unknown>;
  const Ctor = (w.SpeechRecognition || w.webkitSpeechRecognition) as
    | (new () => RecognitionInstance)
    | undefined;
  if (!Ctor) return null;
  let rec: RecognitionInstance | null = null;
  try {
    rec = new Ctor();
  } catch {
    return null;
  }
  rec.lang = recognitionLang(opts.lang);
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finished = false;
  rec.onresult = (e) => {
    let interim = '';
    let finalText = '';
    for (let i = 0; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    if (interim) opts.onInterim(interim);
    if (finalText) {
      finished = true;
      opts.onFinal(finalText.trim());
    }
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') opts.onError('denied');
    else if (e.error !== 'aborted' && e.error !== 'no-speech') opts.onError('error');
  };
  rec.onend = () => {
    if (!finished) opts.onEnd();
  };
  try {
    rec.start();
  } catch {
    return null;
  }
  return {
    stop: () => {
      try { rec?.stop(); } catch { /* already stopped */ }
    },
  };
}

export interface SpeakHandle {
  cancel: () => void;
}

// Watchdog generation: every speak() takes the next generation, and
// stopSpeaking() / a handle cancel invalidates the current one. A stale
// onend/onerror/watchdog from a cancelled utterance can therefore never
// advance the guide's speech queue after the fact.
let speechGeneration = 0;

/** Speak text aloud. Picks a voice matching the language when one exists.
 * onStart/onEnd drive the visible "speaking" state. Returns null when
 * speech synthesis is unavailable. */
export function speak(opts: {
  text: string;
  lang: Lang;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}): SpeakHandle | null {
  if (!speechSynthesisSupported() || !opts.text.trim()) return null;
  const synth = window.speechSynthesis;
  try {
    synth.cancel();
  } catch { /* ignore */ }
  const gen = ++speechGeneration;
  const utter = new SpeechSynthesisUtterance(opts.text);
  utter.lang = synthesisLang(opts.lang);
  utter.rate = 1;
  utter.pitch = 1.05;
  const voices = synth.getVoices();
  const match = voices.find((v) => v.lang?.toLowerCase().startsWith(opts.lang === 'es' ? 'es' : 'en'));
  if (match) utter.voice = match;
  let settled = false;
  let cancelled = false;
  // onEnd fires exactly once: from the real event, the real error, or the
  // watchdog below — whichever comes first. A stale callback from a
  // cancelled/superseded utterance is ignored via the generation check.
  const finish = (cb?: () => void) => {
    if (settled || cancelled || gen !== speechGeneration) return;
    settled = true;
    window.clearTimeout(watchdog);
    cb?.();
  };
  utter.onstart = () => { if (!cancelled && gen === speechGeneration) opts.onStart?.(); };
  utter.onend = () => finish(() => opts.onEnd?.());
  utter.onerror = () => finish(() => opts.onError?.());
  // Watchdog: in headless/cloud Chrome speechSynthesis often never fires
  // onend OR onerror (no voices, synthesis paused), which used to stall the
  // guide forever on "Care Guide is speaking…". Estimated duration at
  // ~2.5 words/sec + 1.5s buffer, 3s min, 25s max.
  const words = opts.text.trim().split(/\s+/).filter(Boolean).length;
  const watchdogMs = Math.min(25000, Math.max(3000, (words / 2.5) * 1000 + 1500));
  const watchdog = window.setTimeout(() => finish(() => opts.onEnd?.()), watchdogMs);
  // Some browsers need a small delay after cancel() or the utterance is dropped.
  window.setTimeout(() => {
    try {
      if (synth.paused) synth.resume();
      synth.speak(utter);
    } catch { finish(() => opts.onError?.()); }
  }, 30);
  return {
    cancel: () => {
      cancelled = true;
      window.clearTimeout(watchdog);
      try { synth.cancel(); } catch { /* ignore */ }
    },
  };
}

export function stopSpeaking(): void {
  // Invalidate any in-flight utterance's watchdog/onend so a cancelled
  // utterance can never advance the speech queue afterwards.
  speechGeneration++;
  if (!speechSynthesisSupported()) return;
  try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
}
