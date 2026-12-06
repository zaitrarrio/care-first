// Pages Function: transcribe a short voice recording with Gemini.
//
// This is the server half of the MediaRecorder fallback (see
// src/lib/recordFallback.ts): browsers that cannot stream mic audio to
// Gemini Live — iOS Safari has no MediaStreamTrackProcessor audio path —
// record with MediaRecorder instead, and this endpoint transcribes the
// recording with Gemini's generateContent (audio understanding). The
// transcript goes back to the browser, which feeds it into the same
// conversation pipeline as a Live transcript; the spoken reply still
// comes from the Gemini Live session. Gemini remains the ONLY voice:
// transcription here is Gemini only, never another provider or an
// on-device model.
//
// The browser never holds the Gemini API key. This endpoint (POST
// /api/transcribe) calls Google's generateContent with the server-side
// key and returns {transcript, source: 'fallback'}. An empty transcript
// means no intelligible speech was heard — the browser shows its
// "couldn't catch that" note and does not feed empty text into the
// conversation.
//
// Audio formats: the browser sends whatever MediaRecorder produced —
// audio/mp4 on iOS Safari (AAC in MP4), audio/webm (Opus) on Chrome.
// Gemini's audio understanding accepts audio/mp4, audio/m4a,
// audio/webm, audio/ogg, audio/opus, audio/wav, audio/aac, audio/mpeg
// and audio/flac; anything else is rejected here with a clean 400
// instead of a confusing Google error.
//
// Setup required (NOT in this repo — never commit a key):
//   wrangler pages secret put GEMINI_API_KEY --project-name cared-for
// (value via stdin; the same Gemini API key this workspace already uses
// for gia-relay works). Until the secret exists this endpoint answers
// 503 {"error":"voice_not_configured"} and the browser shows its
// "couldn't catch that" note. The transcription model defaults to
// gemini-2.5-flash (multimodal, audio in); override with the
// GEMINI_TRANSCRIBE_MODEL env var on the Pages project.
//
// Security note, stated honestly (same as live-token.ts): this endpoint
// is unauthenticated by design for this demo — anyone who finds it can
// transcribe short clips against the project's Gemini quota. The cap is
// 5 MB per request and the model only ever returns a transcript, so the
// exposure is bounded but real; gate it behind a shared secret if abuse
// appears.

const GOOGLE_GENERATE = 'https://generativelanguage.googleapis.com/v1beta/models';

/** One recording may not be longer than ~30 s of phone audio; 5 MB is
 * far above that and stops abuse from sending large files. */
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;

const ALLOWED_AUDIO_TYPES = new Set([
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/webm',
  'audio/ogg',
  'audio/opus',
  'audio/wav',
  'audio/aac',
  'audio/x-aac',
  'audio/mpeg',
  'audio/mp3',
  'audio/flac',
  'audio/aiff',
]);

interface TranscribeEnv {
  GEMINI_API_KEY?: string;
  GOOGLE_API_KEY?: string;
  GEMINI_TRANSCRIBE_MODEL?: string;
}

interface PagesContext {
  request: Request;
  env: TranscribeEnv;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[]);
  }
  return btoa(bin);
}

export async function onRequest(context: PagesContext): Promise<Response> {
  if (context.request.method !== 'POST') {
    return Response.json({ error: 'method_not_allowed' }, { status: 405 });
  }
  const key = context.env.GEMINI_API_KEY ?? context.env.GOOGLE_API_KEY;
  if (!key) {
    return Response.json({ error: 'voice_not_configured' }, { status: 503 });
  }
  const mime = (context.request.headers.get('content-type') ?? '')
    .split(';')[0].trim().toLowerCase() || 'audio/mp4';
  if (!ALLOWED_AUDIO_TYPES.has(mime)) {
    return Response.json({ error: 'unsupported_audio_type' }, { status: 400 });
  }
  let buf: ArrayBuffer;
  try {
    buf = await context.request.arrayBuffer();
  } catch {
    return Response.json({ error: 'bad_audio' }, { status: 400 });
  }
  if (buf.byteLength === 0) {
    return Response.json({ error: 'empty_audio' }, { status: 400 });
  }
  if (buf.byteLength > MAX_AUDIO_BYTES) {
    return Response.json({ error: 'audio_too_large' }, { status: 413 });
  }
  const url = new URL(context.request.url);
  const lang = url.searchParams.get('lang') === 'es' ? 'es' : 'en';
  const model = context.env.GEMINI_TRANSCRIBE_MODEL ?? 'gemini-2.5-flash';
  const prompt = lang === 'es'
    ? 'Transcribe este audio exactamente como se habló, palabra por palabra, en español. Devuelve solo la transcripción, sin comentarios, sin comillas, sin explicaciones. Si no hay habla inteligible, devuelve una cadena vacía.'
    : 'Transcribe this audio exactly as spoken, word for word, in English. Return only the transcription, no commentary, no quotation marks, no explanation. If there is no intelligible speech, return an empty string.';
  let res: Response;
  try {
    res = await fetch(`${GOOGLE_GENERATE}/${model}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { inlineData: { mimeType: mime, data: arrayBufferToBase64(buf) } },
            { text: prompt },
          ],
        }],
        generationConfig: { temperature: 0 },
      }),
    });
  } catch {
    return Response.json({ error: 'transcribe_failed' }, { status: 502 });
  }
  if (!res.ok) {
    return Response.json({ error: 'transcribe_failed' }, { status: 502 });
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim();
  return Response.json({ transcript: text, source: 'fallback' });
}
