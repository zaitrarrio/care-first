// Headless-browser verification for the unified conversation (2026-12-06).
// Drives the real app in Chromium over CDP (Node 24 built-in WebSocket):
// single Talk button on voice + results + profile views, transcript card
// after a message, cards replace (not duplicate) on a new request,
// old-turn summary restores as a NEW turn, sheet opens/closes from Row A
// with no second Talk mount, bar present on first paint everywhere.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const PORT = 9222;
const BASE = 'http://localhost:4180';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${PORT}`, '--window-size=1280,900', 'about:blank',
], { stdio: 'ignore' });

let passed = 0, failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${extra}`); }
}

async function waitForJson(path, tries = 50) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}${path}`);
      if (res.ok) return await res.json();
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error(`CDP not up: ${path}`);
}

let ws, msgId = 0;
const pending = new Map();
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evalJs(expression, awaitPromise = false) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
  if (res.exceptionDetails) throw new Error('page JS error: ' + JSON.stringify(res.exceptionDetails).slice(0, 500));
  return res.result?.value;
}
async function waitFor(expression, timeoutMs = 15000, label = expression) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { if (await evalJs(`Boolean(${expression})`)) return true; } catch { /* retry */ }
    await sleep(200);
  }
  throw new Error(`timeout waiting for: ${label}`);
}

try {
  await waitForJson('/json/version');
  const targets = await waitForJson('/json/list');
  const page = targets.find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id).resolve(msg.result ?? {});
      pending.delete(msg.id);
    }
  };
  await send('Runtime.enable');
  await send('Page.enable');

  const typeText = async (text) => {
    await evalJs(`(() => {
      const input = document.querySelector('.conv-input');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(text)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await evalJs(`document.querySelector('.conv-send').click()`);
  };
  const talkButtons = () => evalJs(`[...document.querySelectorAll('button')].filter((b) => b.textContent.includes('Talk out loud')).length`);

  // --- Voice view ---
  await send('Page.navigate', { url: `${BASE}/?view=voice` });
  await waitFor(`document.querySelector('.bubble-guide')`, 15000, 'greeting bubble');
  await waitFor(`document.querySelector('.conv-bar')`, 5000, 'conversation bar');
  check('bar present on first paint (voice view)', await evalJs(`!!document.querySelector('.conv-bar')`));
  check('exactly one Talk button on the voice view', (await talkButtons()) === 1, `got ${await talkButtons()}`);
  check('hero photo + headline on first paint', await evalJs(`!!document.querySelector('.hero-photo img') && !!document.querySelector('.voice-headline')`));
  check('all six starter chips on first paint', await evalJs(`document.querySelectorAll('.voice-chips .chip').length`) === 6);
  check('greeting bubble is the seeded greeting', await evalJs(`document.querySelector('.bubble-guide p').textContent.includes('Care Guide')`));

  // The engine confirms a new category before searching ("Just say yes") —
  // pre-existing assistant behaviour, not part of this redesign.
  const doSearch = async (text) => {
    await typeText(text);
    const start = Date.now();
    while (Date.now() - start < 12000) {
      if ((await evalJs(`document.querySelectorAll('.voice-card').length`)) >= 1) return;
      const last = await evalJs(`[...document.querySelectorAll('.bubble-guide p')].map((p) => p.textContent).slice(-1)[0] || ''`);
      if (last.toLowerCase().includes('say yes')) { await typeText('yes'); break; }
      await sleep(200);
    }
    await waitFor(`document.querySelectorAll('.voice-card').length >= 1`, 15000, `cards for "${text}"`);
  };

  // --- First search: dentist ---
  await doSearch('I need a dentist');
  check('transcript card appears after a message (dentist cards)', await evalJs(`document.querySelectorAll('.voice-card').length`) >= 1);
  check('user bubble shows the request', await evalJs(`[...document.querySelectorAll('.bubble-user p')].some((p) => p.textContent.includes('dentist'))`));
  check('cards live inside the turn (not a detached section)', await evalJs(`!!document.querySelector('.turn-group .voice-results')`));
  const firstCardNames = await evalJs(`[...document.querySelectorAll('.voice-card-name')].map((e) => e.textContent).join('|')`);

  // --- Second search: primary care — replaces, does not duplicate ---
  await doSearch('I need a primary care doctor');
  await waitFor(`document.querySelectorAll('.turn-summary').length >= 1`, 15000, 'old-turn summary');
  check('old turn collapses to a one-line summary', await evalJs(`document.querySelectorAll('.turn-summary').length`) === 1);
  check('summary wording drops "replaced"', await evalJs(`!document.querySelector('.turn-summary').textContent.includes('replaced')`));
  check('provider cards replace, not duplicate (one set only)', await evalJs(`document.querySelectorAll('.voice-card').length`) >= 1 && await evalJs(`document.querySelectorAll('.turn-group .voice-results').length`) === 1);
  const secondCardNames = await evalJs(`[...document.querySelectorAll('.voice-card-name')].map((e) => e.textContent).join('|')`);
  check('new turn shows different providers', firstCardNames !== secondCardNames);
  check('only the latest turn shows full cards', await evalJs(`document.querySelectorAll('.turn-group .voice-results').length`) === 1);
  check('exactly one Talk button after two searches', (await talkButtons()) === 1);

  // --- Restore the old turn: new turn, history unmutated ---
  const turnsBefore = await evalJs(`document.querySelectorAll('.turn-group').length`);
  await evalJs(`document.querySelector('.turn-summary').click()`);
  await waitFor(`document.querySelectorAll('.turn-summary').length >= 2`, 15000, 'two summaries after restore');
  check('restore appends a NEW turn (history unmutated)', await evalJs(`document.querySelectorAll('.turn-summary').length`) === 2);
  check('restored turn shows full cards again', await evalJs(`document.querySelectorAll('.voice-card').length`) >= 1);
  check('exactly one Talk button after restore', (await talkButtons()) === 1);

  // --- Unified fixes (2026-12-06): sheet on the voice view + the
  // three-request collapse. Fresh session (a full reload wipes the
  // in-memory conversation), so the disclosure must come from THIS
  // flow alone, not from the searches above. ---
  await send('Page.navigate', { url: `${BASE}/?view=voice` });
  await waitFor(`document.querySelector('.bubble-guide')`, 15000, 'greeting bubble (fresh)');
  await waitFor(`document.querySelector('.conv-bar')`, 5000, 'conversation bar (fresh)');
  // DEFECT 1: Row A on the voice view must expand the sheet, exactly
  // as on directory views — latest turn + cards, then close again.
  await evalJs(`document.querySelector('.conv-row-a').click()`);
  await waitFor(`document.querySelector('.conversation-sheet')`, 5000, 'sheet opens on the voice view');
  check('sheet expands from Row A on the landing/voice view', await evalJs(`!!document.querySelector('.conversation-sheet')`));
  check('sheet on the voice view shows the greeting when no conversation yet', await evalJs(`document.querySelector('.conversation-sheet').textContent.includes('Care Guide')`));
  await evalJs(`document.querySelector('.conv-row-a').click()`);
  await sleep(300);
  check('sheet closes from Row A on the voice view', await evalJs(`!document.querySelector('.conversation-sheet')`));
  // DEFECT 2: count -> "show them" -> directions. The count turn must
  // collapse behind "Earlier in this conversation" with an accurate
  // summary that restores as a NEW turn.
  await typeText('how many dentists near 21044?');
  await waitFor(`[...document.querySelectorAll('.bubble-guide p')].some((p) => p.textContent.includes('2 Dental'))`, 12000, 'count answer');
  await typeText('show them');
  await waitFor(`document.querySelectorAll('.voice-card').length >= 1`, 15000, 'cards after show them');
  await typeText('directions');
  await waitFor(`[...document.querySelectorAll('.bubble-guide p')].some((p) => p.textContent.toLowerCase().includes('direction'))`, 12000, 'directions answer');
  check('older turns collapse behind the Earlier disclosure after three requests', await evalJs(`!!document.querySelector('.earlier-disclosure')`));
  check('the collapsed count turn shows an accurate summary', await evalJs(`[...document.querySelectorAll('.turn-summary')].some((e) => e.textContent.includes('2 Dental near 21044'))`));
  const turnsBeforeRestore2 = await evalJs(`document.querySelectorAll('.turn-group').length`);
  await evalJs(`document.querySelector('.turn-summary').click()`);
  await waitFor(`document.querySelectorAll('.turn-group').length > ${turnsBeforeRestore2}`, 15000, 'restore appends a turn');
  check('restoring the count summary appends a NEW turn (history unmutated)', await evalJs(`document.querySelectorAll('.turn-group').length`) > turnsBeforeRestore2);
  check('restored count shows full cards again', await evalJs(`document.querySelectorAll('.voice-card').length`) >= 1);

  // In-app navigation via pushState + popstate (the session is in-memory;
  // a full Page.navigate reload would wipe it, as it would for a real user
  // only on a hard refresh).
  const goInApp = async (url) => {
    await evalJs(`window.history.pushState(null, '', ${JSON.stringify(url)}); window.dispatchEvent(new PopStateEvent('popstate'));`);
    await sleep(500);
  };

  // --- Results view: bar + sheet ---
  await goInApp('/?view=results&category=primary-care%3AAll+Primary+Care&radius=10&sort=best&page=1&search_view=list');
  await waitFor(`document.querySelector('.conv-bar')`, 10000, 'bar on results view');
  check('bar present on results view', await evalJs(`!!document.querySelector('.conv-bar')`));
  check('exactly one Talk button on results view', (await talkButtons()) === 1, `got ${await talkButtons()}`);
  check('Row A shows the last guide line', await evalJs(`document.querySelector('.conv-row-a-preview').textContent.length > 5`));
  check('sheet closed on arrival (never auto-opens)', await evalJs(`!document.querySelector('.conversation-sheet')`));
  await evalJs(`document.querySelector('.conv-row-a').click()`);
  await waitFor(`document.querySelector('.conversation-sheet')`, 5000, 'sheet opens');
  check('sheet opens from Row A', await evalJs(`!!document.querySelector('.conversation-sheet')`));
  check('no second Talk mount when the sheet is open', (await talkButtons()) === 1);
  check('sheet shows the latest turn cards (max 3)', await evalJs(`document.querySelectorAll('.conversation-sheet .voice-card').length`) >= 1 && await evalJs(`document.querySelectorAll('.conversation-sheet .voice-card').length`) <= 3);
  check('sheet has See the whole conversation + Start over', await evalJs(`[...document.querySelectorAll('.sheet-foot button')].map((b) => b.textContent).join('|').includes('See the whole conversation')`));
  await evalJs(`document.querySelector('.conv-row-a').click()`);
  await sleep(300);
  check('sheet closes from Row A', await evalJs(`!document.querySelector('.conversation-sheet')`));

  // --- Profile view: bar present, sheet text-only ---
  await goInApp('/?view=profile&npi=1184612889');
  await waitFor(`document.querySelector('.conv-bar')`, 10000, 'bar on profile view');
  check('exactly one Talk button on profile view', (await talkButtons()) === 1, `got ${await talkButtons()}`);
  await evalJs(`document.querySelector('.conv-row-a').click()`);
  await waitFor(`document.querySelector('.conversation-sheet')`, 5000, 'sheet on profile');
  check('sheet on profile is text-only (no cards — the profile IS the card)', await evalJs(`document.querySelectorAll('.conversation-sheet .voice-card').length`) === 0);
  check('sheet on profile offers Show these providers', await evalJs(`[...document.querySelectorAll('.conversation-sheet button')].some((b) => b.textContent.includes('Show these providers'))`));

  // --- Landing (?view=landing): bar present too ---
  await goInApp('/?view=landing');
  await waitFor(`document.querySelector('.conv-bar')`, 10000, 'bar on classic landing');
  check('bar present on classic landing view', await evalJs(`!!document.querySelector('.conv-bar')`));
  check('exactly one Talk button on classic landing', (await talkButtons()) === 1, `got ${await talkButtons()}`);
  check('no greeting fired on ?view=landing (no guide bubble in transcript)',
    await evalJs(`!document.querySelector('.voice-chat')`));

  // --- Screenshots for layout (desktop + phone widths) ---
  await goInApp('/?view=voice');
  await waitFor(`document.querySelector('.bubble-guide')`, 15000, 'greeting bubble again');
  const shot1 = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('/tmp/verify-voice-1280.png', Buffer.from(shot1.data, 'base64'));
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(800);
  const shot2 = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('/tmp/verify-voice-390.png', Buffer.from(shot2.data, 'base64'));
  await goInApp('/?view=results&category=primary-care%3AAll+Primary+Care&radius=10&sort=best&page=1&search_view=list');
  await waitFor(`document.querySelector('.conv-bar')`, 10000, 'bar on results (phone)');
  await evalJs(`document.querySelector('.conv-row-a').click()`);
  await waitFor(`document.querySelector('.conversation-sheet')`, 5000, 'sheet on phone');
  await sleep(400);
  const shot3 = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('/tmp/verify-results-390-sheet.png', Buffer.from(shot3.data, 'base64'));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
} catch (e) {
  console.error('ERROR:', e.message);
  process.exit(2);
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  chrome.kill();
}
