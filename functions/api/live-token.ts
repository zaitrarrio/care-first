// Pages Function: mint a short-lived Gemini Live ephemeral token.
//
// The browser never holds the Gemini API key. This endpoint (GET
// /api/live-token) calls Google's token provisioning service with the
// server-side key and returns the ephemeral token, which the browser
// uses to open Gemini's Live WebSocket directly (client-to-server,
// Google's documented pattern — lower latency, no audio proxying).
//
// Token: POST https://generativelanguage.googleapis.com/v1beta/auth_tokens
// with x-goog-api-key; body {uses, expireTime, newSessionExpireTime}.
// The token is the response's `name`. Defaults give 1 minute to start a
// session and 30 minutes to send messages; resuming a session with the
// same token does not count against `uses: 1`.
//
// Setup required (NOT in this repo — never commit a key):
//   wrangler pages secret put GEMINI_API_KEY --project-name cared-for
// (value via stdin; the same Gemini API key this workspace already uses
// for gia-relay works). Until the secret exists this endpoint answers
// 503 {"error":"voice_not_configured"} and the site's mic button shows a
// "voice needs setup" note while text chat keeps working.
//
// Security note, stated honestly: this endpoint is unauthenticated by
// design for this demo — anyone who finds it can mint tokens against the
// project's Gemini quota (each token is single-use and 30 minutes, so the
// exposure is bounded but real). If abuse appears, gate it behind a
// shared secret (e.g. require an Authorization header matching a second
// Pages secret) before spending more on it.

const GOOGLE_AUTH_TOKENS = 'https://generativelanguage.googleapis.com/v1beta/auth_tokens';

interface LiveTokenEnv {
  GEMINI_API_KEY?: string;
  GOOGLE_API_KEY?: string;
  GEMINI_LIVE_MODEL?: string;
}

interface PagesContext {
  request: Request;
  env: LiveTokenEnv;
}

function isoPlus(ms: number): string {
  return new Date(Date.now() + ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const key = context.env.GEMINI_API_KEY ?? context.env.GOOGLE_API_KEY;
  if (!key) {
    return Response.json({ error: 'voice_not_configured' }, { status: 503 });
  }
  let res: Response;
  try {
    res = await fetch(GOOGLE_AUTH_TOKENS, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uses: 1,
        expireTime: isoPlus(30 * 60 * 1000),
        newSessionExpireTime: isoPlus(60 * 1000),
      }),
    });
  } catch {
    return Response.json({ error: 'token_mint_failed' }, { status: 502 });
  }
  if (!res.ok) {
    return Response.json({ error: 'token_mint_failed' }, { status: 502 });
  }
  const data = (await res.json()) as { name?: unknown; expireTime?: unknown; newSessionExpireTime?: unknown };
  if (typeof data.name !== 'string' || !data.name) {
    return Response.json({ error: 'token_mint_failed' }, { status: 502 });
  }
  return Response.json({
    token: data.name,
    expireTime: data.expireTime ?? isoPlus(30 * 60 * 1000),
    newSessionExpireTime: data.newSessionExpireTime ?? isoPlus(60 * 1000),
    model: context.env.GEMINI_LIVE_MODEL ?? 'gemini-4-live',
  });
}
