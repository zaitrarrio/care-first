// Smoke test for the voice-first conversation logic (src/lib/voice.ts).
// Transpiles the REAL file with the project's TypeScript and runs assertions
// against it — no copies of the logic live here.
//
// Usage: node scripts/smoke-voice.mjs
import { execSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = mkdtempSync(join(tmpdir(), 'voice-smoke-'));
const outDir2 = mkdtempSync(join(tmpdir(), 'assistant-smoke-'));
const require = createRequire(import.meta.url);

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
  const { parseInput, guideReply, greetingFor, speakResultsIntro, speakOneResult, speakFollowup, resolveResultsSearch, resolveNextSearch } = voice;

  console.log('Intent parsing:');
  eq('primary care doctor -> primary-care', parseInput('I need a primary care doctor', 'en').search?.categoryId, 'primary-care');
  eq('dentist -> dental', parseInput('I need a dentist', 'en').search?.categoryId, 'dental');
  eq('necesito un dentista (ES) -> dental', parseInput('necesito un dentista', 'es').search?.categoryId, 'dental');
  eq('terapeuta (ES) -> behavioral', parseInput('terapeuta', 'es').search?.categoryId, 'medical-specialties');
  eq('pediatrics -> primary-care', parseInput('pediatrics', 'en').search?.categoryId, 'primary-care');
  eq('cardiologist -> specialty', parseInput('I need a cardiologist', 'en').search?.specialty, 'CARDIOVASCULAR DISEASE');
  eq('urgent care -> urgent-care', parseInput('urgent care please', 'en').search?.categoryId, 'urgent-care');
  eq('ZIP -> location', parseInput('21044', 'en').zip, '21044');
  // Regression: care type + ZIP in one utterance must keep both (was: the
  // early ZIP return discarded the care type).
  eq('care type + ZIP keeps category', parseInput('I need a primary care doctor in 21044', 'en').search?.categoryId, 'primary-care');
  eq('care type + ZIP is a category intent', parseInput('I need a primary care doctor in 21044', 'en').kind, 'category');
  eq('care type + ZIP attaches zip', parseInput('I need a primary care doctor in 21044', 'en').zip, '21044');
  eq('dentist in 21042 -> dental', parseInput('dentist in 21042', 'en').search?.categoryId, 'dental');
  eq('dentist in 21042 attaches zip', parseInput('dentist in 21042', 'en').zip, '21042');
  eq('ZIP alone stays location', parseInput('21044', 'en').kind, 'location');
  check('ZIP alone has no search', parseInput('21044', 'en').search === undefined);
  eq('female provider -> refinementOnly', parseInput('a female provider', 'en').refinementOnly, true);
  eq('female provider -> gender Female', parseInput('a female provider', 'en').search?.gender, 'Female');
  eq('doctor alone is not male', parseInput('I need a doctor', 'en').search?.gender, undefined);
  eq('next -> command next', parseInput('next', 'en').command, 'next');
  eq('más cerca (ES) -> nearer', parseInput('más cerca', 'es').command, 'nearer');
  eq('start over -> command', parseInput('start over', 'en').command, 'startOver');
  eq('help -> command', parseInput('help', 'en').command, 'help');
  eq('Tin M Oo (name) -> providerName', parseInput('Tin M Oo', 'en').kind, 'providerName');
  eq('gibberish -> unknown', parseInput('blorp', 'en').kind, 'unknown');

  console.log('Conversational-assistant intents:');
  eq('show me the map -> navigate map', parseInput('show me the map', 'en').navigateTarget, 'map');
  eq('show me the map -> navigate kind', parseInput('show me the map', 'en').kind, 'navigate');
  eq('go to the directory -> navigate directory', parseInput('go to the directory', 'en').navigateTarget, 'directory');
  eq('browse the full directory -> directory', parseInput('browse the full directory', 'en').navigateTarget, 'directory');
  eq('back to the guide -> navigate guide', parseInput('back to the guide', 'en').navigateTarget, 'guide');
  eq('see all in the directory -> results', parseInput('see all in the directory', 'en').navigateTarget, 'results');
  const prof1 = parseInput("open the first one's profile", 'en');
  eq('open first profile -> navigate profile', prof1.navigateTarget, 'profile');
  eq('open first profile -> ordinal 0', prof1.ordinal, 0);
  const prof2 = parseInput('show the profile for Tin M Oo', 'en');
  eq('profile for name -> navigate profile', prof2.navigateTarget, 'profile');
  eq('profile for name -> nameQuery', prof2.nameQuery, 'tin m oo');
  eq('switch to Spanish -> language es', parseInput('switch to Spanish', 'en').languageTarget, 'es');
  eq('switch to Spanish -> language kind', parseInput('switch to Spanish', 'en').kind, 'language');
  eq('cambia a español -> language es', parseInput('cambia a español', 'es').languageTarget, 'es');
  eq('switch to English -> language en', parseInput('switch to English', 'en').languageTarget, 'en');
  const cnt1 = parseInput('how many dentists near 21044', 'en');
  eq('how many dentists -> count kind', cnt1.kind, 'count');
  eq('how many dentists -> dental', cnt1.search?.categoryId, 'dental');
  eq('how many dentists -> zip kept', cnt1.zip, '21044');
  const cnt2 = parseInput('how many cardiologists are there', 'en');
  eq('how many cardiologists -> count', cnt2.kind, 'count');
  eq('how many cardiologists -> specialty', cnt2.search?.specialty, 'CARDIOVASCULAR DISEASE');
  eq('how many providers -> count, no search', parseInput('how many providers are there near 21044', 'en').search, undefined);
  const ph1 = parseInput("what's the phone number for the first one", 'en');
  eq('phone first one -> lookup phone', ph1.lookupKind, 'phone');
  eq('phone first one -> ordinal 0', ph1.ordinal, 0);
  const ph2 = parseInput("what's the phone number for Tin M Oo", 'en');
  eq('phone for name -> lookup phone', ph2.lookupKind, 'phone');
  eq('phone for name -> nameQuery', ph2.nameQuery, 'tin m oo');
  const ad1 = parseInput("what's the address of Aasma Sheikh", 'en');
  eq('address of name -> lookup address', ad1.lookupKind, 'address');
  eq('address of name -> nameQuery', ad1.nameQuery, 'aasma sheikh');
  const ac1 = parseInput('is Tin M Oo accepting new patients', 'en');
  eq('accepting name -> lookup accepting', ac1.lookupKind, 'accepting');
  eq('accepting name -> nameQuery', ac1.nameQuery, 'tin m oo');
  eq('which is closest -> lookup closest', parseInput('which is closest', 'en').lookupKind, 'closest');
  eq('what does this cover -> about coverage', parseInput('what does this directory cover', 'en').aboutTopic, 'coverage');
  eq('what networks -> about networks', parseInput('what networks are there', 'en').aboutTopic, 'networks');
  eq('how do I use the filters -> about filters', parseInput('how do I use the filters', 'en').aboutTopic, 'filters');
  eq('how does the map work -> about filters', parseInput('how does the map work', 'en').aboutTopic, 'filters');
  eq('Be the First to Review -> about reviews', parseInput('what does Be the First to Review mean', 'en').aboutTopic, 'reviews');
  eq('do I need to sign in -> about guest', parseInput('do I need to sign in', 'en').aboutTopic, 'guest');
  eq('is this the official site -> about disclaimer', parseInput('is this the official CareFirst site', 'en').aboutTopic, 'disclaimer');
  eq('tell me about this directory -> about general', parseInput('tell me about this directory', 'en').aboutTopic, 'general');
  const sp1 = parseInput('someone who speaks Spanish', 'en');
  eq('speaks Spanish stays a refinement, not a switch', sp1.kind, 'category');
  eq('speaks Spanish -> language SPANISH', sp1.search?.language, 'SPANISH');
  const call2 = parseInput('call the second one', 'en');
  eq('call the second one -> command call', call2.command, 'call');
  eq('call the second one -> ordinal 1', call2.ordinal, 1);

  console.log('Flow:');
  const baseCtx = { step: 'askCare', locationLabel: 'Columbia, MD 21044', radius: 10, resultsTotal: 0, shownCount: 0, searchLabel: '', lastSpoken: '' };
  const t1 = guideReply(parseInput('I need a primary care doctor', 'en'), baseCtx, 'en');
  eq('care request -> confirmLocation', t1.step, 'confirmLocation');
  check('confirm reply mentions Columbia', t1.speak.includes('Columbia'));
  const t2 = guideReply(parseInput('yes', 'en'), { ...baseCtx, step: 'confirmLocation' }, 'en');
  eq('yes at confirm -> results', t2.step, 'results');
  // Regression: a bare "yes" at confirmLocation returns NO search of its
  // own — the UI must merge the pending search or nothing ever renders.
  // resolveResultsSearch is the merge the UI runs for the results step.
  const pending = { categoryId: 'primary-care', categoryLabel: 'Primary Care', radius: 10 };
  eq('bare yes merges pending category', resolveResultsSearch(pending, { radius: 10 }, t2.search).categoryId, 'primary-care');
  eq('bare yes merges pending radius', resolveResultsSearch(pending, { radius: 10 }, t2.search).radius, 10);
  eq('turn search overrides radius, keeps category', resolveResultsSearch(pending, { radius: 10 }, { radius: 5 }).radius, 5);
  eq('turn search keeps pending category', resolveResultsSearch(pending, { radius: 10 }, { radius: 5 }).categoryId, 'primary-care');
  eq('no pending falls back to active', resolveResultsSearch(null, { radius: 10, categoryId: 'dental' }, undefined).categoryId, 'dental');
  // Regression: "next" with no results on screen but a pending search must
  // yield a search to run, not an empty follow-up.
  eq('next with pending search yields it', resolveNextSearch(pending, { radius: 10 }, false)?.categoryId, 'primary-care');
  eq('next with results shown yields nothing', resolveNextSearch(pending, { radius: 10 }, true), null);
  eq('next with no search anywhere yields nothing', resolveNextSearch(null, { radius: 10 }, false), null);
  // Care type + ZIP flows to confirmLocation with the category intact.
  const t8 = guideReply(parseInput('I need a primary care doctor in 21044', 'en'), baseCtx, 'en');
  eq('care type + ZIP -> confirmLocation', t8.step, 'confirmLocation');
  eq('care type + ZIP keeps category in turn', t8.search?.categoryId, 'primary-care');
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

  // --- Assistant answer layer (src/lib/assistant.ts) ---
  // Compiled as CommonJS: data.ts imports JSON, which Node ESM cannot load
  // without import attributes but CJS require() handles. tsc does not copy
  // JSON, so copy src/data into the temp tree first.
  console.log('Assistant answers:');
  writeFileSync(join(outDir2, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'commonjs', target: 'es2022', resolveJsonModule: true, esModuleInterop: true, skipLibCheck: true, strict: true, outDir: outDir2, rootDir: join(root, 'src') },
    files: [join(root, 'src/lib/assistant.ts')],
  }));
  execSync(`npx tsc -p ${join(outDir2, 'tsconfig.json')}`, { cwd: root, stdio: 'pipe' });
  cpSync(join(root, 'src/data'), join(outDir2, 'data'), { recursive: true });
  const assistant = require(join(outDir2, 'lib', 'assistant.js'));
  const { countProviders, countAnswer, findProvidersByName, scoreNameMatch, answerLookup, answerClosest, answerAbout, searchRequestToDirectory } = assistant;

  const geo21044 = { lat: 39.214717, lng: -76.855986 };
  const loc = (address, address2, city, zip, phone, specialty, accepting) =>
    ({ address, address2, city, state: 'MD', zip, phone, specialty, facilityType: '', accepting });
  const prov = (npi, name, gender, accepting, specialties, locations) =>
    ({ npi, name, type: 'INDIVIDUAL', gender, languages: ['English'], accepting, specialties, planCount: 1, planYears: ['2026'], locations });
  const fixture = [
    prov('1', 'SHEIKH AASMA M', 'Female', 'accepting', ['INTERNAL MEDICINE'], [loc('5755 CEDAR LN', '', 'COLUMBIA', '21044', '(410) 740-7890', 'INTERNAL MEDICINE', 'accepting')]),
    prov('2', 'OO TIN M', 'Male', 'accepting in some locations', ['FAMILY PRACTICE'], [loc('11000 LITTLE PATUXENT PKWY', '', 'COLUMBIA', '21044', '(410) 555-0100', 'FAMILY PRACTICE', 'accepting in some locations')]),
    prov('3', 'VISWANATHAN DUSHYANT', 'Male', null, ['CARDIOVASCULAR DISEASE'], [loc('11085 LITTLE PATUXENT PKWY', 'STE 210', 'COLUMBIA', '21044', '(410) 955-9441', 'CARDIOVASCULAR DISEASE', null)]),
    prov('4', 'SMITH DENTAL LLC', 'Other', 'accepting', ['GENERAL DENTIST'], [loc('1 DENTAL WAY', '', 'ELLICOTT CITY', '21042', '', 'GENERAL DENTIST', 'accepting')]),
  ];
  fixture[3].type = 'GROUP';

  eq('fixture PC count 10mi', countProviders(fixture, { categoryId: 'primary-care', categoryLabel: 'Primary Care', radius: 10 }, geo21044).total, 2);
  eq('fixture cardio count 10mi', countProviders(fixture, { specialty: 'CARDIOVASCULAR DISEASE', categoryLabel: 'Cardiologist', radius: 10 }, geo21044).total, 1);
  eq('fixture dental count 10mi', countProviders(fixture, { categoryId: 'dental', categoryLabel: 'Dental', radius: 10 }, geo21044).total, 1);
  eq('fixture all-providers count 10mi', countProviders(fixture, { radius: 10 }, geo21044).total, 4);
  eq('fixture accepting cardio count', countProviders(fixture, { specialty: 'CARDIOVASCULAR DISEASE', accepting: true, radius: 10 }, geo21044).total, 0);
  check('count answer states the number', countAnswer(80, 'Cardiologist', 10, 'Columbia, MD 21044', 'en').speak.includes('80'));
  check('count answer zero is kind', /couldn't find any/i.test(countAnswer(0, 'Dental', 10, 'Columbia, MD 21044', 'en').speak));
  eq('name match Tin M Oo scores full', scoreNameMatch('Tin M Oo', fixture[1]), 6);
  eq('name match Tin M Oo misses others', scoreNameMatch('Tin M Oo', fixture[0]), 0);
  eq('name lookup Tin M Oo -> NPI 2', findProvidersByName(fixture, 'Tin M Oo')[0]?.provider.npi, '2');
  eq('name lookup Aasma Sheikh -> NPI 1', findProvidersByName(fixture, 'Aasma Sheikh')[0]?.provider.npi, '1');
  eq('name lookup unknown -> empty, graceful', findProvidersByName(fixture, 'Zzz Qqq').length, 0);
  check('phone lookup reads the real number', answerLookup('phone', fixture[0], geo21044, 'en').speak.includes('(410) 740-7890'));
  check('phone lookup with no number says so', /don't have a phone number/i.test(answerLookup('phone', fixture[3], geo21044, 'en').speak));
  check('address lookup reads the real address', answerLookup('address', fixture[0], geo21044, 'en').speak.includes('5755 Cedar Ln'));
  check('accepting some-locations is honest', /some locations/i.test(answerLookup('accepting', fixture[1], geo21044, 'en').speak));
  check('accepting unknown says the data lacks it', /doesn't list whether/i.test(answerLookup('accepting', fixture[2], geo21044, 'en').speak));
  const fixtureResults = assistant.runAssistantSearch(fixture, { categoryId: 'primary-care', categoryLabel: 'Primary Care', radius: 10 }, geo21044).results;
  check('closest answer names a real result', /Sheikh|Oo/.test(answerClosest(fixtureResults, 'en').speak));
  check('closest with no results is graceful', /don't have any results/i.test(answerClosest([], 'en').speak));
  const dirPC = searchRequestToDirectory({ categoryId: 'primary-care', categoryLabel: 'Primary Care', radius: 10 }, 'list');
  eq('directory mapping PC -> modal item', dirPC.categoryId, 'primary-care:All Primary Care');
  const dirCardio = searchRequestToDirectory({ specialty: 'CARDIOVASCULAR DISEASE', categoryLabel: 'Cardiologist', radius: 10 }, 'map');
  eq('directory mapping specialty -> query', dirCardio.query, 'CARDIOVASCULAR DISEASE');
  eq('directory mapping map view kept', dirCardio.searchView, 'map');
  const dirName = searchRequestToDirectory({ query: 'Tin M Oo', radius: 10 });
  eq('directory mapping name -> query', dirName.query, 'Tin M Oo');
  check('about coverage states real scope', /5,641/.test(answerAbout('coverage', 'en').text) && /2026-09-22/.test(answerAbout('coverage', 'en').text));
  check('about networks states 40 + guest limit', /40/.test(answerAbout('networks', 'en').text) && /guest/i.test(answerAbout('networks', 'en').text));
  check('about filters mentions map pins at ZIP centers', /ZIP-code centers/i.test(answerAbout('filters', 'en').text));
  check('about guest needs no account', /don't need an account/i.test(answerAbout('guest', 'en').text));
  check('about disclaimer says unofficial', /unofficial/i.test(answerAbout('disclaimer', 'en').text));

  // Real dataset: the assistant's counts must match the verified numbers
  // from BUILD_NOTES, and name lookup must resolve the two enriched NPIs.
  const real = JSON.parse(readFileSync(join(root, 'public/providers.json'), 'utf8')).providers;
  eq('real PC count 10mi 21044 = 851', countProviders(real, { categoryId: 'primary-care', categoryLabel: 'Primary Care', radius: 10 }, geo21044).total, 851);
  eq('real cardio count 10mi = 80', countProviders(real, { specialty: 'CARDIOVASCULAR DISEASE', categoryLabel: 'Cardiologist', radius: 10 }, geo21044).total, 80);
  eq('real dermatology count 10mi = 42', countProviders(real, { specialty: 'DERMATOLOGY', categoryLabel: 'Dermatologist', radius: 10 }, geo21044).total, 42);
  eq('real psychiatry count 10mi = 155', countProviders(real, { specialty: 'PSYCHIATRY', categoryLabel: 'Psychiatrist', radius: 10 }, geo21044).total, 155);
  eq('real dental count 10mi = 2', countProviders(real, { categoryId: 'dental', categoryLabel: 'Dental', radius: 10 }, geo21044).total, 2);
  eq('real name lookup Tin M Oo -> 1184612889', findProvidersByName(real, 'Tin M Oo')[0]?.provider.npi, '1184612889');
  eq('real name lookup Aasma Sheikh -> 1952417677', findProvidersByName(real, 'Aasma Sheikh')[0]?.provider.npi, '1952417677');
  check('real reviews answer names the rated provider', /Viswanathan/i.test(answerAbout('reviews', 'en', real).text));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
} finally {
  rmSync(outDir, { recursive: true, force: true });
  rmSync(outDir2, { recursive: true, force: true });
}
