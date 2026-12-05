// Pure audio helpers for the Gemini Live voice layer — no browser APIs here,
// so every function is unit-testable in Node.
//
// The whole voice path is Web-Audio-free by the user's direction: capture
// comes from MediaStreamTrackProcessor (WebCodecs AudioData frames) and
// playback goes through <audio> elements fed with WAV blobs. These helpers
// do the only DSP the app needs: float32 <-> 16-bit PCM conversion,
// resampling to Gemini's 16 kHz mono input, base64 framing, and WAV
// encoding for playback of Gemini's 24 kHz PCM output.

/** Float32 samples in [-1, 1] -> little-endian 16-bit PCM samples. */
export function floatTo16BitPCM(frame: Float32Array): Int16Array {
  const pcm = new Int16Array(frame.length);
  for (let i = 0; i < frame.length; i++) {
    const v = Math.max(-1, Math.min(1, frame[i] ?? 0));
    pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return pcm;
}

/** 16-bit PCM samples -> float32 in [-1, 1]. */
export function pcm16ToFloat(pcm: Int16Array): Float32Array {
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = (pcm[i] ?? 0) / 0x8000;
  return out;
}

/** Mix planar channel frames down to one mono frame (simple average). */
export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const len = Math.min(...channels.map((c) => c.length));
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    let sum = 0;
    for (const c of channels) sum += c[i] ?? 0;
    out[i] = sum / channels.length;
  }
  return out;
}

/**
 * Resample mono float32 samples to 16 kHz with linear interpolation.
 * Passthrough when already 16 kHz. Naive but explicit — good enough for
 * speech, and a proper resampler is a future upgrade, not a hidden
 * assumption. (Typical mic rates: 44100, 48000.)
 */
export function resampleTo16k(samples: Float32Array, fromRate: number): Float32Array {
  if (fromRate === 16000) return samples;
  if (samples.length === 0 || fromRate <= 0) return new Float32Array(0);
  const ratio = fromRate / 16000;
  const outLen = Math.max(0, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = samples[idx] ?? 0;
    const b = samples[Math.min(idx + 1, samples.length - 1)] ?? 0;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

/** Base64-encode raw bytes (chunked so large buffers don't blow the stack). */
export function base64Encode(bytes: Uint8Array): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

/** Base64-decode to raw bytes. */
export function base64Decode(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** 16-bit PCM samples -> little-endian bytes. */
export function pcm16ToBytes(pcm: Int16Array): Uint8Array {
  return new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
}

/** Little-endian bytes -> 16-bit PCM samples (odd trailing byte dropped). */
export function bytesToPcm16(bytes: Uint8Array): Int16Array {
  const len = Math.floor(bytes.length / 2);
  const out = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    const lo = bytes[i * 2] ?? 0;
    const hi = bytes[i * 2 + 1] ?? 0;
    let v = (hi << 8) | lo;
    if (v >= 0x8000) v -= 0x10000;
    out[i] = v;
  }
  return out;
}

/** Base64 16-bit PCM -> samples. */
export function base64ToPcm16(b64: string): Int16Array {
  return bytesToPcm16(base64Decode(b64));
}

/** 16-bit PCM samples -> base64. */
export function pcm16ToBase64(pcm: Int16Array): string {
  return base64Encode(pcm16ToBytes(pcm));
}

/**
 * Encode mono 16-bit PCM samples as a WAV file (44-byte RIFF header).
 * This is what the <audio> playback path eats — no Web Audio needed.
 */
export function encodeWavPcm16(samples: Int16Array, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 2;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // audio format: PCM
  view.setUint16(22, 1, true); // channels: mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  out.set(pcm16ToBytes(samples), 44);
  return out;
}

/** Read the header fields of a WAV blob produced by encodeWavPcm16. */
export function readWavHeader(wav: Uint8Array): { sampleRate: number; dataBytes: number; riffSize: number } {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  return {
    sampleRate: view.getUint32(24, true),
    dataBytes: view.getUint32(40, true),
    riffSize: view.getUint32(4, true),
  };
}
