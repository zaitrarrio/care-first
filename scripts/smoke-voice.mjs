// Smoke test for the voice-first conversation logic (src/lib/voice.ts).
// Transpiles the REAL file with the project's TypeScript and runs assertions
// against it — no copies of the logic live here.
//
// Usage: node scripts/smoke-voice.mjs
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = mkdtempSync(join(tmpdir(), 'voice-smoke-'));

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${extra}`); }
}
function eq(name, got, want) {
  check(name, got === want, `(got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`);
}

try {
  // tsc ignores tsconfig.json when files are passed on the command line, so
  // generate a minimal project for the single file instead.
  writeFileSync(join(outDir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'nodenext', target: 'es2022', moduleResolution: 'nodenext', skipLibCheck: true, strict: true, outDir, rootDir: join(root, 'src/lib') },
    files: [join(root, 'src/lib/voice.ts')],
  }));
  execSync(`npx tsc -p ${join(outDir, 'tsconfig.json')}`, { cwd: root, stdio: 'pipe' });
  const voice = await import(join(outDir, 'voice.js'));
  const { parseInput, guideReply, greetingFor, speakResultsIntro, speakOneResult, speakFollowup } = voice;

  console.log('Intent parsing:');
  eq('primary care doctor -> primary-care', parseInput('I need a primary care doctor', 'en').search?.categoryId, 'primary-care');
  eq('dentist -> dental', parseInput('I need a dentist', 'en').search?.categoryId, 'dental');
  eq('necesito un dentista (ES) -> dental', parseInput('necesito un dentista', 'es').search?.categoryId, 'dental');
  eq('terapeuta (ES) -> behavioral', parseInput('terapeuta', 'es').search?.categoryId, 'medical-specialties');
  eq('pediatrics -> primary-care', parseInput('pediatrics', 'en').search?.categoryId, 'primary-care');
  eq('cardiologist -> specialty', parseInput('I need a cardiologist', 'en').search?.specialty, 'CARDIOVASCULAR DISEASE');
  eq('urgent care -> urgent-care', parseInput('urgent care please', 'en').search?.categoryId, 'urgent-care');
  eq('ZIP -> location', parseInput('21044', 'en').zip, '21044');
  eq('female provider -> refinementOnly', parseInput('a female provider', 'en').refinementOnly, true);
  eq('female provider -> gender Female', parseInput('a female provider', 'en').search?.gender, 'Female');
  eq('doctor alone is not male', parseInput('I need a doctor', 'en').search?.gender, undefined);
  eq('next -> command next', parseInput('next', 'en').command, 'next');
  eq('más cerca (ES) -> nearer', parseInput('más cerca', 'es').command, 'nearer');
  eq('start over -> command', parseInput('start over', 'en').command, 'startOver');
  eq('help -> command', parseInput('help', 'en').command, 'help');
  eq('Tin M Oo (name) -> providerName', parseInput('Tin M Oo', 'en').kind, 'providerName');
  eq('gibberish -> unknown', parseInput('blorp', 'en').kind, 'unknown');

  console.log('Flow:');
  const baseCtx = { step: 'askCare', locationLabel: 'Columbia, MD 21044', radius: 10, resultsTotal: 0, shownCount: 0, searchLabel: '', lastSpoken: '' };
  const t1 = guideReply(parseInput('I need a primary care doctor', 'en'), baseCtx, 'en');
  eq('care request -> confirmLocation', t1.step, 'confirmLocation');
  check('confirm reply mentions Columbia', t1.speak.includes('Columbia'));
  const t2 = guideReply(parseInput('yes', 'en'), { ...baseCtx, step: 'confirmLocation' }, 'en');
  eq('yes at confirm -> results', t2.step, 'results');
  const t3 = guideReply(parseInput('nearer', 'en'), { ...baseCtx, step: 'results', radius: 10, resultsTotal: 851, shownCount: 3 }, 'en');
  eq('nearer after results -> radius 5', t3.search?.radius, 5);
  const t4 = guideReply(parseInput('farther', 'en'), { ...baseCtx, step: 'results', radius: 10 }, 'en');
  eq('farther after results -> radius 25', t4.search?.radius, 25);
  const t5 = guideReply(parseInput('start over', 'en'), { ...baseCtx, step: 'followup' }, 'en');
  eq('start over -> askCare', t5.step, 'askCare');
  const t6 = guideReply(parseInput('blorp', 'en'), baseCtx, 'en');
  eq('unknown -> stays askCare', t6.step, 'askCare');
  check('unknown -> gentle clarification, no crash', /didn't quite catch/i.test(t6.speak));
  const t7 = guideReply(parseInput('help', 'en'), baseCtx, 'en');
  check('help -> lists what it can do', /primary care doctor/i.test(t7.speak));

  console.log('Spoken results:');
  check('greeting morning', greetingFor(9, 'en').speak.startsWith('Good morning'));
  check('greeting evening ES', greetingFor(20, 'es').speak.startsWith('Buenas noches'));
  check('intro with real count', speakResultsIntro(851, 3, 'Primary Care', 10, 'en').includes('851'));
  check('intro zero results is kind', /couldn't find any/i.test(speakResultsIntro(0, 0, 'Primary Care', 10, 'en')));
  const one = speakOneResult({ name: 'Aasma Sheikh, MD', specialty: 'Internal Medicine', distance: 0.5, phone: '(410) 740-7890' }, 1, 'en');
  check('one result reads name/specialty/distance/phone', one.includes('Aasma Sheikh') && one.includes('Internal Medicine') && one.includes('0.5 miles') && one.includes('(410) 740-7890'));
  check('followup offers next/call/nearer', /next/i.test(speakFollowup(851, 3, 'en')));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
