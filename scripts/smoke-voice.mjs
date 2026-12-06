// Smoke test for the voice-first conversation logic (src/lib/voice.ts).
// Transpiles the REAL file with the project's TypeScript and runs assertions
// against it — no copies of the logic live here.
//
// Usage: node scripts/smoke-voice.mjs
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = mkdtempSync(join(tmpdir(), 'voice-smoke-'));
const outDir2 = mkdtempSync(join(tmpdir(), 'assistant-smoke-'));
const outDir3 = mkdtempSync(join(tmpdir(), 'live-smoke-'));
const outDir4 = mkdtempSync(join(tmpdir(), 'token-smoke-'));
const outDir7 = mkdtempSync(join(tmpdir(), 'fallback-smoke-'));
const outDir8 = mkdtempSync(join(tmpdir(), 'transcribe-smoke-'));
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
  const { parseInput, guideReply, greetingFor, speakResultsIntro, speakOneResult, speakFollowup, resolveResultsSearch, resolveNextSearch, QUICK_CHIPS, VOICE_LOGIC_VERSION } = voice;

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
  // Regression (live iPhone check, 2026-12-04): typed "show them" after a
  // count answer must list the providers — it used to fall through to
  // providerName ("show them" as a name query) and "yes" then searched for
  // it literally: 0 providers. The "Show them" button already worked.
  eq('show them -> command showResults', parseInput('show them', 'en').command, 'showResults');
  eq('show them -> command kind', parseInput('show them', 'en').kind, 'command');
  eq('show me -> command showResults', parseInput('show me', 'en').command, 'showResults');
  eq('list them -> command showResults', parseInput('list them', 'en').command, 'showResults');
  eq('show me them -> command showResults', parseInput('show me them', 'en').command, 'showResults');
  eq('muéstralos (ES) -> command showResults', parseInput('muéstralos', 'es').command, 'showResults');
  eq('show me the map still navigates, not showResults', parseInput('show me the map', 'en').navigateTarget, 'map');
  eq('show me dentists stays a dental search', parseInput('show me dentists', 'en').search?.categoryId, 'dental');
  eq('show more still -> next', parseInput('show more', 'en').command, 'next');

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

  console.log('Design overhaul (2026-12-05):');
  // i18n.ts imports './voice' without an extension, which nodenext/ESM
  // rejects (TS2835) — compile it as CommonJS like assistant.ts, in its
  // own temp tree, and require it there.
  const outDir5 = mkdtempSync(join(tmpdir(), 'i18n-smoke-'));
  writeFileSync(join(outDir5, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'commonjs', target: 'es2022', skipLibCheck: true, strict: true, outDir: outDir5, rootDir: join(root, 'src/lib') },
    files: [join(root, 'src/lib/i18n.ts')],
  }));
  execSync(`npx tsc -p ${join(outDir5, 'tsconfig.json')}`, { cwd: root, stdio: 'pipe' });
  const i18n = require(join(outDir5, 'i18n.js'));
  eq('logic version bumped to the unified-fixes round', VOICE_LOGIC_VERSION, '2026-12-06-unified-fixes');
  check('starter chips are first-person', QUICK_CHIPS.every((c) => c.labelEn.startsWith('I need ')));
  eq('starter chip "I need a dentist" parses as dental', parseInput('I need a dentist', 'en').search?.categoryId, 'dental');
  eq('starter chip "I need a doctor for a check-up" parses as primary care', parseInput('I need a doctor for a check-up', 'en').search?.categoryId, 'primary-care');
  eq('starter chip "I need urgent care" parses as urgent care', parseInput('I need urgent care', 'en').search?.categoryId, 'urgent-care');
  const stopTurn = guideReply(parseInput('stop', 'en'), { ...baseCtx, step: 'results' }, 'en');
  check('stop reply says Talk out loud, not microphone', /Talk out loud/.test(stopTurn.speak) && !/microphone/i.test(stopTurn.speak));
  const enStrings = i18n.STRINGS.en;
  const esStrings = i18n.STRINGS.es;
  eq('talk button label is Talk out loud', enStrings.talkOutLoud, 'Talk out loud');
  eq('listening label states the stop action', enStrings.talkListening, 'Listening — tap to stop');
  check('voice error says Talk out loud, not microphone', /Talk out loud/.test(enStrings.voiceError) && !/microphone/i.test(enStrings.voiceError));
  check('microphone survives only in the permission copy', /microphone/i.test(enStrings.micDenied) && !/microphone/i.test(esStrings.voiceError));
  check('type placeholder never mentions the mic', !/mic/i.test(enStrings.typePlaceholder));
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2726}\u{2B50}]/u;
  const allUiText = [...Object.values(enStrings), ...Object.values(esStrings)]
    .flatMap((v) => (typeof v === 'string' ? [v] : []));
  check('no emoji or dingbats in any UI string', allUiText.every((v) => !emojiRe.test(v)));
  check('scope footnote keeps the honest data anchors', /5,641/.test(enStrings.scopeFootnote) && /2026-09-22/.test(enStrings.scopeFootnote) && /guest/i.test(enStrings.scopeFootnote));
  eq('eyebrow names personal care', enStrings.eyebrow, 'Personal care, close to home');
  check('eyebrow translated', esStrings.eyebrow === 'Atención personal, cerca de casa');
  eq('bar empty preview is short and static', enStrings.hereToHelp, 'Here to help');
  check('bar empty preview translated', esStrings.hereToHelp === 'Aquí para ayudarte');
  check('bar empty preview is short enough not to truncate', enStrings.hereToHelp.length <= 40 && esStrings.hereToHelp.length <= 45);
  // Hero photo is self-hosted and web-sized; the headshot-style portrait
  // was deleted in the imagery-fixes round (read as a specific provider).
  const heroPath = join(root, 'public/images', 'hero-care.jpg');
  check('image hero-care.jpg exists in public/images', existsSync(heroPath));
  if (existsSync(heroPath)) check('image hero-care.jpg under 150 KB', statSync(heroPath).size < 150 * 1024);
  check('image doctor-smiling.jpg is deleted from public/images', !existsSync(join(root, 'public/images', 'doctor-smiling.jpg')));
  // Omit-if-unknown, extended: profile never prints the unknown rows.
  const profileSrc = readFileSync(join(root, 'src/components/Profile.tsx'), 'utf8');
  check('profile never prints No/Unknown', !/No\/Unknown/.test(profileSrc));
  check('profile never prints office-hours dataset note', !/Office hours are not included/.test(profileSrc));
  check('profile never prints accessibility dataset note', !/Accessibility details are not included/.test(profileSrc));
  rmSync(outDir5, { recursive: true, force: true });

  console.log('Spoken results:');
  check('greeting morning', greetingFor(9, 'en').speak.startsWith('Good morning'));
  check('greeting evening ES', greetingFor(20, 'es').speak.startsWith('Buenas noches'));
  check('intro with real count', speakResultsIntro(851, 3, 'Primary Care', 10, 'en').includes('851'));
  check('intro zero results is kind', /couldn't find any/i.test(speakResultsIntro(0, 0, 'Primary Care', 10, 'en')));
  const one = speakOneResult({ name: 'Aasma Sheikh, MD', specialty: 'Internal Medicine', distance: 0.5, phone: '(410) 740-7890' }, 1, 'en');
  check('one result reads name/specialty/distance/phone', one.includes('Aasma Sheikh') && one.includes('Internal Medicine') && one.includes('0.5 miles') && one.includes('(410) 740-7890'));
  check('followup offers next/call/nearer', /next/i.test(speakFollowup(851, 3, 'en')));

  // --- Profile display facts (src/lib/profileFacts.ts) ---
  // Omit-if-unknown: only Female/Male is a real gender value ("Other" is
  // how the feed marks organisations), and only the three known accepting
  // states produce a label. Compiled like i18n.ts, in its own temp tree.
  console.log('Profile facts:');
  const outDir6 = mkdtempSync(join(tmpdir(), 'profilefacts-smoke-'));
  writeFileSync(join(outDir6, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'commonjs', target: 'es2022', skipLibCheck: true, strict: true, outDir: outDir6, rootDir: join(root, 'src/lib') },
    files: [join(root, 'src/lib/profileFacts.ts')],
  }));
  execSync(`npx tsc -p ${join(outDir6, 'tsconfig.json')}`, { cwd: root, stdio: 'pipe' });
  const profileFacts = require(join(outDir6, 'profileFacts.js'));
  eq('gender Female stays', profileFacts.displayGender('Female'), 'Female');
  eq('gender Male stays', profileFacts.displayGender('Male'), 'Male');
  eq('gender Other is omitted', profileFacts.displayGender('Other'), null);
  eq('gender missing is omitted', profileFacts.displayGender(null), null);
  eq('gender undefined is omitted', profileFacts.displayGender(undefined), null);
  eq('accepting -> Yes', profileFacts.acceptingLabel('accepting'), 'Yes');
  eq('accepting in some locations -> Yes, at some locations', profileFacts.acceptingLabel('accepting in some locations'), 'Yes, at some locations');
  eq('not accepting -> No', profileFacts.acceptingLabel('not accepting'), 'No');
  eq('accepting missing is omitted', profileFacts.acceptingLabel(null), null);
  eq('accepting unknown value is omitted', profileFacts.acceptingLabel('maybe'), null);
  rmSync(outDir6, { recursive: true, force: true });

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
  // Regression: the full count -> "show them" sequence, end to end at the
  // pure-logic level. The count's search is what "show them" must run.
  const countSearch = { categoryId: 'dental', categoryLabel: 'Dental', radius: 10 };
  eq('count -> show them yields the counted search', resolveNextSearch(null, countSearch, false)?.categoryId, 'dental');
  eq('count -> show them runs 2 real dentists', assistant.runAssistantSearch(real, countSearch, geo21044).results.length, 2);
  eq('show them parses as the command that runs it', parseInput('show them', 'en').command, 'showResults');

  // Sentence endings: provider names ending in a period ("…Inc.") must not
  // gain a second one ("Opening the profile for Maryland Sleep Doc Inc..").
  const format = require(join(outDir2, 'lib', 'format.js'));
  eq('endSentence keeps an existing period', format.endSentence('Maryland Sleep Doc Inc.'), 'Maryland Sleep Doc Inc.');
  eq('endSentence adds a missing period', format.endSentence('Tin M Oo'), 'Tin M Oo.');
  check('real reviews answer names the rated provider', /Viswanathan/i.test(answerAbout('reviews', 'en', real).text));

  // --- Gemini Live voice layer (src/lib/pcm.ts + src/lib/geminiLive.ts) ---
  // Compiled as CommonJS like assistant.ts (geminiLive imports ./pcm with
  // an extensionless specifier, which Node ESM cannot resolve).
  console.log('Gemini Live voice layer:');
  writeFileSync(join(outDir3, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'commonjs', target: 'es2022', skipLibCheck: true, strict: true, outDir: outDir3, rootDir: join(root, 'src/lib') },
    files: [join(root, 'src/lib/geminiLive.ts'), join(root, 'src/lib/pcm.ts')],
  }));
  execSync(`npx tsc -p ${join(outDir3, 'tsconfig.json')}`, { cwd: root, stdio: 'pipe' });
  const live = require(join(outDir3, 'geminiLive.js'));
  const pcm = require(join(outDir3, 'pcm.js'));

  // PCM helpers.
  eq('float 0.5 -> 16383', pcm.floatTo16BitPCM(new Float32Array([0.5]))[0], 16383);
  eq('float -0.5 -> -16384', pcm.floatTo16BitPCM(new Float32Array([-0.5]))[0], -16384);
  eq('float 1 -> 32767', pcm.floatTo16BitPCM(new Float32Array([1]))[0], 32767);
  eq('float -1 -> -32768', pcm.floatTo16BitPCM(new Float32Array([-1]))[0], -32768);
  eq('resample 16k passthrough keeps length', pcm.resampleTo16k(new Float32Array(160), 16000).length, 160);
  eq('resample 48k -> 16k divides by 3', pcm.resampleTo16k(new Float32Array(480), 48000).length, 160);
  eq('resample 44.1k -> 16k approx', pcm.resampleTo16k(new Float32Array(441), 44100).length, 160);
  eq('mixToMono averages channels', pcm.mixToMono([new Float32Array([1, 1]), new Float32Array([0, 0.5])])[1], 0.75);
  eq('pcm base64 round-trips', pcm.base64ToPcm16(pcm.pcm16ToBase64(new Int16Array([1, -2, 32767]))).join(','), '1,-2,32767');
  const wav = pcm.encodeWavPcm16(new Int16Array([0, 1000, -1000]), 24000);
  const wavHead = pcm.readWavHeader(wav);
  eq('wav header is RIFF/WAVE', String.fromCharCode(...wav.subarray(0, 4)) + String.fromCharCode(...wav.subarray(8, 12)), 'RIFFWAVE');
  eq('wav header sample rate 24000', wavHead.sampleRate, 24000);
  eq('wav header data bytes = samples * 2', wavHead.dataBytes, 6);
  eq('wav total length = 44 + data', wav.length, 50);

  // Frame builders + system prompt.
  const setup = live.buildGeminiSetup({ lang: 'en' });
  eq('setup model is gemini-4-live', setup.setup.model, 'models/gemini-4-live');
  eq('setup response modality is AUDIO', setup.setup.generationConfig.responseModalities[0], 'AUDIO');
  eq('setup voice is Aoede', setup.setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Aoede');
  check('setup system prompt is transcribe + SPEAK only', /SPEAK:/.test(setup.setup.systemInstruction.parts[0].text) && /Do NOT answer/.test(setup.setup.systemInstruction.parts[0].text));
  check('setup ES prompt names Spanish', /Spanish/.test(live.careGuideSystemPrompt('es')));
  eq('speak turn prefixes SPEAK:', live.buildSpeakTurn('Hello there').clientContent.turns[0].parts[0].text, 'SPEAK: Hello there');
  check('speak turn completes immediately', live.buildSpeakTurn('Hi').clientContent.turnComplete === true);
  eq('realtime frame mime is 16k PCM', live.buildRealtimeAudioFrame('AAAA').realtimeInput.audio.mimeType, 'audio/pcm;rate=16000');

  // Server-message parsing.
  const parsed1 = live.parseGeminiServerMessage({ setupComplete: {} });
  check('parse setupComplete', parsed1.setupComplete === true);
  const parsed2 = live.parseGeminiServerMessage({
    serverContent: {
      modelTurn: { parts: [{ inlineData: { data: 'AAAA' } }, { inlineData: { data: 'BBBB' } }] },
      inputTranscription: { text: 'hola' },
      outputTranscription: { text: 'Hello' },
      interrupted: true,
      turnComplete: true,
    },
    goAway: { timeLeft: '12.5' },
    sessionResumptionUpdate: { newHandle: 'handle-1' },
  });
  eq('parse two audio parts', parsed2.audio.length, 2);
  eq('parse input transcript', parsed2.inputTranscript, 'hola');
  eq('parse output transcript', parsed2.outputTranscript, 'Hello');
  check('parse interrupted + turnComplete', parsed2.interrupted && parsed2.turnComplete);
  eq('parse goAway seconds -> ms', parsed2.goAwayMs, 12500);
  eq('parse resumption handle', parsed2.resumptionHandle, 'handle-1');
  eq('parse error message', live.parseGeminiServerMessage({ error: { message: 'boom' } }).error, 'boom');
  check('parse garbage is safe', live.parseGeminiServerMessage(null).setupComplete === false);

  // Session state machine with a fake socket (no browser, no network).
  class FakeSocket {
    constructor() { this.readyState = 0; this.sent = []; this.listeners = {}; }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    send(data) { this.sent.push(data); }
    close() { this.readyState = 3; (this.listeners.close ?? []).forEach((f) => f({})); }
    open() { this.readyState = 1; (this.listeners.open ?? []).forEach((f) => f({})); }
    deliver(obj) { (this.listeners.message ?? []).forEach((f) => f({ data: JSON.stringify(obj) })); }
    fail() { (this.listeners.error ?? []).forEach((f) => f({})); }
  }
  const sockets = [];
  const statuses = [];
  const inputs = [];
  const turns = [];
  const fakeAudioForVoice = () => ({ src: '', onended: null, play() { return Promise.resolve(); }, pause() {} });
  const liveVoice = new live.GeminiLiveVoice({
    lang: 'en',
    enableCapture: false,
    reconnectDelayMs: 10,
    fetchTokenFn: async () => ({ token: 'tok-123', expireTime: new Date(Date.now() + 30 * 60 * 1000).toISOString() }),
    createSocket: (url) => { const s = new FakeSocket(); s.url = url; sockets.push(s); return s; },
    createAudio: fakeAudioForVoice,
    events: {
      onStatus: (st) => statuses.push(st),
      onInputTranscript: (t) => inputs.push(t),
      onTurnComplete: (i, o) => turns.push([i, o]),
    },
  });
  await liveVoice.connect();
  eq('connect uses the constrained endpoint', sockets[0].url.includes('BidiGenerateContentConstrained'), true);
  eq('connect passes the ephemeral token', sockets[0].url.includes('access_token=tok-123'), true);
  sockets[0].open();
  const setupFrame = JSON.parse(sockets[0].sent[0]);
  eq('first frame is the setup', setupFrame.setup.model, 'models/gemini-4-live');
  sockets[0].deliver({ setupComplete: {} });
  check('setupComplete -> ready', statuses.includes('ready') && liveVoice.connected);
  // A spoken reply: speak() sends a SPEAK turn; the turn completes when
  // Gemini's audio + turnComplete arrive, and onDone fires exactly once.
  let doneCount = 0;
  liveVoice.speak('Hello there', () => { doneCount++; });
  const speakFrame = JSON.parse(sockets[0].sent[sockets[0].sent.length - 1]);
  eq('speak sends a SPEAK turn', speakFrame.clientContent.turns[0].parts[0].text, 'SPEAK: Hello there');
  sockets[0].deliver({ serverContent: { modelTurn: { parts: [{ inlineData: { data: 'AAAA' } }] }, outputTranscription: { text: 'Hello there' }, turnComplete: true } });
  eq('spoken turn completes its onDone once', doneCount, 1);
  check('turnComplete carries the output transcript', turns[turns.length - 1][1] === 'Hello there');
  // A visitor turn: input transcript accumulates, turnComplete delivers it.
  sockets[0].deliver({ serverContent: { inputTranscription: { text: 'I need a dentist' } } });
  eq('input transcript reported', inputs[inputs.length - 1], 'I need a dentist');
  sockets[0].deliver({ serverContent: { turnComplete: true } });
  check('visitor turn completes with its input', turns[turns.length - 1][0] === 'I need a dentist');
  // goAway with a resumption handle: the server closes the socket, and the
  // session reconnects on a fresh socket carrying the handle.
  sockets[0].deliver({ sessionResumptionUpdate: { newHandle: 'handle-9' } });
  sockets[0].deliver({ goAway: { timeLeft: '0.05' } });
  sockets[0].close();
  await new Promise((r) => setTimeout(r, 100));
  eq('goAway reconnects on a new socket', sockets.length, 2);
  sockets[1].open();
  const setup2 = JSON.parse(sockets[1].sent[0]);
  eq('reconnect resumes with the handle', setup2.setup.sessionResumption.handle, 'handle-9');
  // speak() with no session completes immediately (text-only, never stalls).
  liveVoice.disconnect();
  check('disconnect reports idle', statuses[statuses.length - 1] === 'idle');
  let idleDone = false;
  liveVoice.speak('no session', () => { idleDone = true; });
  check('speak with no session completes at once', idleDone);
  // Token fetch failure: needs-setup when the server has no key.
  const statuses2 = [];
  const liveVoice2 = new live.GeminiLiveVoice({
    lang: 'en',
    enableCapture: false,
    fetchTokenFn: async () => { throw new live.TokenError('needs-setup', 'no key'); },
    createSocket: (url) => { const s = new FakeSocket(); sockets.push(s); return s; },
    events: { onStatus: (st) => statuses2.push(st) },
  });
  await liveVoice2.connect();
  eq('missing server key -> needs-setup', statuses2[statuses2.length - 1], 'needs-setup');
  eq('missing server key opens no socket', sockets.length, 2);
  // Connect timeout: a handshake that never completes must surface
  // 'unavailable' instead of leaving the mic on "Connecting…" forever.
  // (The 25 s speak watchdog does NOT cover connect — it only arms
  // during speak turns, so this timer is the only bound here. Seen Dec 6
  // in a browser whose wss egress hangs without ever firing open or
  // error: ~15–20 s on "Connecting…", no error, reset only by typing.)
  const statuses3 = [];
  const errors3 = [];
  const timeoutVoice = new live.GeminiLiveVoice({
    lang: 'en',
    enableCapture: false,
    connectTimeoutMs: 60,
    reconnectDelayMs: 10,
    fetchTokenFn: async () => ({ token: 'tok-123', expireTime: new Date(Date.now() + 30 * 60 * 1000).toISOString() }),
    createSocket: (url) => { const s = new FakeSocket(); sockets.push(s); return s; },
    createAudio: fakeAudioForVoice,
    events: { onStatus: (st) => statuses3.push(st), onError: (m) => errors3.push(m) },
  });
  await timeoutVoice.connect();
  eq('hung handshake reports connecting first', statuses3[0], 'connecting');
  await new Promise((r) => setTimeout(r, 200));
  eq('hung handshake times out to unavailable', statuses3[statuses3.length - 1], 'unavailable');
  check('timeout error names the retry', /try again/.test(errors3[errors3.length - 1] ?? ''));
  eq('timeout opens no reconnect loop', sockets.length, 3);
  await new Promise((r) => setTimeout(r, 200));
  eq('timeout stays unavailable (no silent loop)', sockets.length, 3);
  timeoutVoice.disconnect();
  // Open, but setupComplete never arrives: same timeout, same outcome.
  const statuses4 = [];
  const timeoutVoice2 = new live.GeminiLiveVoice({
    lang: 'en',
    enableCapture: false,
    connectTimeoutMs: 60,
    reconnectDelayMs: 10,
    fetchTokenFn: async () => ({ token: 'tok-123', expireTime: new Date(Date.now() + 30 * 60 * 1000).toISOString() }),
    createSocket: (url) => { const s = new FakeSocket(); sockets.push(s); return s; },
    createAudio: fakeAudioForVoice,
    events: { onStatus: (st) => statuses4.push(st) },
  });
  await timeoutVoice2.connect();
  sockets[sockets.length - 1].open();
  await new Promise((r) => setTimeout(r, 200));
  eq('open-but-no-setupComplete also times out', statuses4[statuses4.length - 1], 'unavailable');
  timeoutVoice2.disconnect();
  // And a setupComplete that lands before the timeout clears it: no
  // spurious 'unavailable' afterwards.
  const statuses5 = [];
  const okVoice = new live.GeminiLiveVoice({
    lang: 'en',
    enableCapture: false,
    connectTimeoutMs: 60,
    reconnectDelayMs: 10,
    fetchTokenFn: async () => ({ token: 'tok-123', expireTime: new Date(Date.now() + 30 * 60 * 1000).toISOString() }),
    createSocket: (url) => { const s = new FakeSocket(); sockets.push(s); return s; },
    createAudio: fakeAudioForVoice,
    events: { onStatus: (st) => statuses5.push(st) },
  });
  await okVoice.connect();
  sockets[sockets.length - 1].open();
  sockets[sockets.length - 1].deliver({ setupComplete: {} });
  await new Promise((r) => setTimeout(r, 150));
  check('setupComplete before the timeout clears it', statuses5.includes('ready') && !statuses5.includes('unavailable'));
  okVoice.disconnect();

  // Playback player with a fake <audio> element (no Web Audio anywhere).
  let playCalls = 0;
  let paused = false;
  let fakeEl;
  const mkFakeAudio = () => {
    fakeEl = { src: '', onended: null, play() { playCalls++; return Promise.resolve(); }, pause() { paused = true; } };
    return fakeEl;
  };
  const speakingStates = [];
  const player = new live.PcmAudioPlayer((s) => speakingStates.push(s), mkFakeAudio);
  const pcmChunk = pcm.pcm16ToBase64(new Int16Array(8192).fill(100));
  player.push(pcmChunk);
  eq('player cuts a blob at the flush threshold', player.queuedBlobs, 0); // playing: blob left the queue
  eq('player played the first blob', playCalls, 1);
  check('player reports speaking while audio flows', speakingStates.includes(true));
  fakeEl.onended();
  await new Promise((r) => setTimeout(r, 400));
  check('player reports quiet after the queue drains', speakingStates[speakingStates.length - 1] === false);
  player.push(pcmChunk);
  player.interrupt();
  eq('interrupt clears the queue', player.queuedBlobs, 0);
  check('interrupt pauses the element', paused);

  // --- Token endpoint (functions/api/live-token.ts) ---
  // Compiled standalone (no imports) and invoked with a stubbed fetch.
  console.log('Token endpoint:');
  writeFileSync(join(outDir4, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'commonjs', target: 'es2022', skipLibCheck: true, strict: true, outDir: outDir4, rootDir: join(root, 'functions') },
    files: [join(root, 'functions/api/live-token.ts')],
  }));
  execSync(`npx tsc -p ${join(outDir4, 'tsconfig.json')}`, { cwd: root, stdio: 'pipe' });
  const tokenFn = require(join(outDir4, 'api/live-token.js'));
  const seenFetches = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    seenFetches.push({ url, init });
    return { ok: true, json: async () => ({ name: 'auth_tokens/abc', expireTime: '2026-12-04T01:00:00Z', newSessionExpireTime: '2026-12-04T00:31:00Z' }) };
  };
  try {
    const okRes = await tokenFn.onRequest({ request: new Request('http://localhost/api/live-token'), env: { GEMINI_API_KEY: 'test-key' } });
    const okBody = await okRes.json();
    eq('token endpoint returns the token name', okBody.token, 'auth_tokens/abc');
    eq('token mint hits the Google endpoint', seenFetches[0].url, 'https://generativelanguage.googleapis.com/v1beta/auth_tokens');
    eq('token mint sends the key as x-goog-api-key', seenFetches[0].init.headers['x-goog-api-key'], 'test-key');
    const mintBody = JSON.parse(seenFetches[0].init.body);
    eq('token mint is single-use', mintBody.uses, 1);
    const noKeyRes = await tokenFn.onRequest({ request: new Request('http://localhost/api/live-token'), env: {} });
    eq('missing server key -> 503', noKeyRes.status, 503);
    eq('missing server key -> voice_not_configured', (await noKeyRes.json()).error, 'voice_not_configured');
  } finally {
    globalThis.fetch = realFetch;
  }

  // --- MediaRecorder fallback (2026-12-06) ---
  // Browsers without the Live audio capture path (iPhone: no
  // MediaStreamTrackProcessor) record with MediaRecorder instead, the
  // server transcribes with Gemini, and the transcript feeds the same
  // conversation pipeline — the reply is still spoken by the Live
  // session. Live stays the primary path wherever it works.
  console.log('MediaRecorder fallback:');
  writeFileSync(join(outDir7, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'commonjs', target: 'es2022', skipLibCheck: true, strict: true, outDir: outDir7, rootDir: join(root, 'src/lib') },
    files: [join(root, 'src/lib/recordFallback.ts'), join(root, 'src/lib/chatSession.ts')],
  }));
  execSync(`npx tsc -p ${join(outDir7, 'tsconfig.json')}`, { cwd: root, stdio: 'pipe' });
  const fb = require(join(outDir7, 'recordFallback.js'));
  const chat = require(join(outDir7, 'chatSession.js'));
  eq('live available -> live path', fb.pickVoicePath({ liveSupported: true, recorderSupported: true }), 'live');
  eq('no live + recorder -> record path', fb.pickVoicePath({ liveSupported: false, recorderSupported: true }), 'record');
  eq('neither path -> none', fb.pickVoicePath({ liveSupported: false, recorderSupported: false }), 'none');
  eq('mime prefers mp4 (iOS) first', fb.pickRecordingMimeType((t) => t === 'audio/mp4' || t === 'audio/webm'), 'audio/mp4');
  eq('mime falls through to webm', fb.pickRecordingMimeType((t) => t.startsWith('audio/webm')), 'audio/webm;codecs=opus');
  eq('mime with no support -> empty (browser default)', fb.pickRecordingMimeType(() => false), '');
  eq('mime without isTypeSupported -> empty', fb.pickRecordingMimeType(undefined), '');
  eq('no window in Node -> fallback unsupported', fb.recordFallbackSupported(), false);
  // Fake recorder: behaves like the real one (data on start, onstop on stop).
  class FakeRecorder {
    constructor(stream, opts) { this.stream = stream; this.mimeType = opts.mimeType || 'audio/webm'; this.state = 'inactive'; this.ondataavailable = null; this.onerror = null; this.onstop = null; }
    start() { this.state = 'recording'; if (this.ondataavailable) this.ondataavailable({ data: new Blob(['chunk-a']) }); }
    stop() { this.state = 'inactive'; if (this.onstop) this.onstop(); }
  }
  const fakeStream = {};
  const rec = new fb.RecordFallback((s, o) => new FakeRecorder(s, o), 5000);
  const blob = await rec.record(fakeStream);
  check('recording resolves to a blob of the chunks', blob.size > 0);
  const rec2 = new fb.RecordFallback((s, o) => new FakeRecorder(s, o), 50);
  const blob2 = await rec2.record(fakeStream);
  check('max duration auto-stops the recording', blob2.size > 0);
  class SilentRecorder extends FakeRecorder { start() { this.state = 'recording'; } }
  const rec3 = new fb.RecordFallback((s, o) => new SilentRecorder(s, o), 5000);
  const p3 = rec3.record(fakeStream);
  rec3.stop();
  const blob3 = await p3;
  eq('no audio chunks -> empty blob', blob3.size, 0);
  // transcribeRecording: the client half of the server endpoint.
  const okFetch = async (url, init) => ({ status: 200, ok: true, json: async () => ({ transcript: 'I need a dentist' }) });
  const got = await fb.transcribeRecording(new Blob(['x'], { type: 'audio/mp4' }), 'en', okFetch);
  eq('transcribe returns the transcript', got.transcript, 'I need a dentist');
  eq('transcript is flagged as fallback internally', got.source, 'fallback');
  let seenUrl;
  let seenType;
  await fb.transcribeRecording(new Blob(['x'], { type: 'audio/mp4' }), 'es', async (url, init) => {
    seenUrl = url; seenType = init.headers['Content-Type'];
    return { status: 200, ok: true, json: async () => ({ transcript: '' }) };
  });
  eq('transcribe sends the language', seenUrl, '/api/transcribe?lang=es');
  eq('transcribe sends the recording mime type', seenType, 'audio/mp4');
  const errFetch = (status) => async () => ({ status, ok: false, json: async () => ({}) });
  let kind503;
  try { await fb.transcribeRecording(new Blob(['x']), 'en', errFetch(503)); } catch (e) { kind503 = e.kind; }
  eq('503 -> not-configured', kind503, 'not-configured');
  let kind400;
  try { await fb.transcribeRecording(new Blob(['x']), 'en', errFetch(400)); } catch (e) { kind400 = e.kind; }
  eq('400 -> bad-audio', kind400, 'bad-audio');
  let kind500;
  try { await fb.transcribeRecording(new Blob(['x']), 'en', errFetch(500)); } catch (e) { kind500 = e.kind; }
  eq('500 -> failed', kind500, 'failed');
  let kindNo;
  try { await fb.transcribeRecording(new Blob(['x']), 'en', async () => ({ status: 200, ok: true, json: async () => ({}) })); } catch (e) { kindNo = e.kind; }
  eq('no transcript in response -> failed', kindNo, 'failed');
  // Transcript-source flag: stored on the message, never rendered.
  chat.pushSessionMessage('user', 'I need a dentist', 'fallback');
  const lastMsg = chat.getSession().messages[chat.getSession().messages.length - 1];
  eq('fallback transcript is flagged on the message', lastMsg.transcriptSource, 'fallback');
  chat.pushSessionMessage('user', 'typed text');
  const lastMsg2 = chat.getSession().messages[chat.getSession().messages.length - 1];
  eq('typed messages carry no source flag', lastMsg2.transcriptSource, undefined);
  // Engine wiring (source-level: the hook itself is React, not Node-runnable).
  const engineSrc = readFileSync(join(root, 'src/lib/useAssistantEngine.ts'), 'utf8');
  check('engine feeds fallback transcripts with the source flag', engineSrc.includes("transcriptSource: 'fallback'"));
  check('engine opens the Live session speak-only in fallback mode', engineSrc.includes('enableCapture: micSupported'));
  check('fallback recording connects Live for spoken replies', engineSrc.includes('if (!live.connected) void live.connect();'));
  check('fallback statuses never drive the mic', engineSrc.includes("if (voicePathRef.current === 'record') return;"));
  check('voiceAvailable gates the bar\'s noMicSupport note in Row C',
    readFileSync(join(root, 'src/components/ConversationBar.tsx'), 'utf8').includes('!engine.voiceAvailable'));
  const talkSrc = readFileSync(join(root, 'src/components/TalkButton.tsx'), 'utf8');
  check('transcribing state has a label and status', talkSrc.includes("case 'transcribing'"));
  check('transcribing disables the Talk button', talkSrc.includes("mic === 'transcribing'"));
  check('new strings exist in both languages, warm, no microphone word',
    enStrings.transcribingStatus === 'Got it — let me hear that back…'
    && esStrings.transcribingStatus === 'Entendido — déjame escuchar eso de nuevo…'
    && /tap Talk out loud/i.test(enStrings.voiceTranscribeError) && !/microphone/i.test(enStrings.voiceTranscribeError)
    && /Hablar en voz alta/.test(esStrings.voiceTranscribeError));

  // --- Transcribe endpoint (functions/api/transcribe.ts) ---
  // Compiled standalone like live-token.ts and invoked with stubbed fetch.
  console.log('Transcribe endpoint:');
  writeFileSync(join(outDir8, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'commonjs', target: 'es2022', skipLibCheck: true, strict: true, outDir: outDir8, rootDir: join(root, 'functions') },
    files: [join(root, 'functions/api/transcribe.ts')],
  }));
  execSync(`npx tsc -p ${join(outDir8, 'tsconfig.json')}`, { cwd: root, stdio: 'pipe' });
  const trFn = require(join(outDir8, 'api/transcribe.js'));
  const mkReq = (body, type = 'audio/mp4', method = 'POST', url = 'http://localhost/api/transcribe?lang=en') =>
    new Request(url, { method, headers: type ? { 'Content-Type': type } : {}, body });
  const googleSeen = [];
  const realFetch2 = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    googleSeen.push({ url, init });
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'I need a dentist' }] } }] }) };
  };
  try {
    const noKey = await trFn.onRequest({ request: mkReq(new Uint8Array([1, 2, 3])), env: {} });
    eq('transcribe without a key -> 503', noKey.status, 503);
    const get = await trFn.onRequest({ request: mkReq(null, undefined, 'GET'), env: { GEMINI_API_KEY: 'k' } });
    eq('transcribe GET -> 405', get.status, 405);
    const empty = await trFn.onRequest({ request: mkReq(new Uint8Array(0)), env: { GEMINI_API_KEY: 'k' } });
    eq('transcribe empty audio -> 400', empty.status, 400);
    const wrongType = await trFn.onRequest({ request: mkReq(new Uint8Array([1]), 'text/plain'), env: { GEMINI_API_KEY: 'k' } });
    eq('transcribe wrong content type -> 400', wrongType.status, 400);
    const big = await trFn.onRequest({ request: mkReq(new Uint8Array(5 * 1024 * 1024 + 1)), env: { GEMINI_API_KEY: 'k' } });
    eq('transcribe oversized audio -> 413', big.status, 413);
    const okTr = await trFn.onRequest({ request: mkReq(new Uint8Array([1, 2, 3]), 'audio/mp4'), env: { GEMINI_API_KEY: 'test-key' } });
    const okTrBody = await okTr.json();
    eq('transcribe returns the transcript', okTrBody.transcript, 'I need a dentist');
    eq('transcribe flags the fallback source', okTrBody.source, 'fallback');
    check('transcribe calls Gemini generateContent', googleSeen[0].url.includes('gemini-2.5-flash:generateContent'));
    check('transcribe sends the key as x-goog-api-key', googleSeen[0].init.headers['x-goog-api-key'] === 'test-key');
    const sentBody = JSON.parse(googleSeen[0].init.body);
    eq('transcribe sends the audio mime type to Gemini', sentBody.contents[0].parts[0].inlineData.mimeType, 'audio/mp4');
    check('transcribe prompt asks for verbatim transcription', /Transcribe this audio exactly/.test(sentBody.contents[0].parts[1].text));
    globalThis.fetch = async () => ({ ok: false, status: 500 });
    const gErr = await trFn.onRequest({ request: mkReq(new Uint8Array([1, 2, 3])), env: { GEMINI_API_KEY: 'k' } });
    eq('Google failure -> 502', gErr.status, 502);
  } finally {
    globalThis.fetch = realFetch2;
  }

  // --- Imagery fixes (2026-12-05) ---
  // Source-level rules: no portrait photo in the directory home, the hero
  // stacks explicitly below 960px, the peek preview is short enough to
  // fit, and the hero file is optimised.
  console.log('Imagery fixes:');
  const homeSrc = readFileSync(join(root, 'src/components/Home.tsx'), 'utf8');
  check('directory home has no <img> (portrait removed, not replaced)', !homeSrc.includes('<img'));
  check('directory home has no doctor-smiling reference', !homeSrc.includes('doctor-smiling'));
  check('deleted portrait file is gone from public/images', !existsSync(join(root, 'public/images/doctor-smiling.jpg')));
  const heroStat = statSync(join(root, 'public/images/hero-care.jpg'));
  check('hero photo exists and is optimised (<= 150 KB)', heroStat.size <= 150 * 1024, `(${heroStat.size} bytes)`);
  const cssSrc = readFileSync(join(root, 'src/index.css'), 'utf8');
  check('hero declares its single column explicitly (not an implicit default)',
    cssSrc.includes('.voice-hero { display: grid; grid-template-columns: minmax(0, 1fr);'));
  check('hero restates single column below 960px',
    cssSrc.includes('@media (max-width: 959px) {\n  .voice-hero { grid-template-columns: minmax(0, 1fr); }'));
  check('hero photo container has a warm tint while loading',
    cssSrc.includes('.hero-photo { margin: 0; border-radius: 16px; overflow: hidden; aspect-ratio: 4 / 3; box-shadow: var(--shadow-sm); border: 1px solid var(--border); background: #e9e2d3; }'));
  const i18nSrc = readFileSync(join(root, 'src/lib/i18n.ts'), 'utf8');
  // The dock peek is gone: Row A of the single bar shows the last guide
  // line, or the short static line when there is no conversation yet.
  eq('bar empty preview is short and static', enStrings.hereToHelp, 'Here to help');
  check('bar empty preview translated', esStrings.hereToHelp === 'Aquí para ayudarte');
  check('bar empty preview is short enough not to truncate', enStrings.hereToHelp.length <= 20 && esStrings.hereToHelp.length <= 20);
  const guideSrc = readFileSync(join(root, 'src/components/VoiceGuide.tsx'), 'utf8');
  check('landing has a category-shortcut strip', guideSrc.includes('voice-categories') && guideSrc.includes('BROWSE_CATEGORIES'));
  check('category strip reuses the directory mapping', guideSrc.includes("searchRequestToDirectory({ categoryId: c.id }, 'list')"));
  check('category strip has no portrait/photo', !guideSrc.includes('hero-home-photo') && !guideSrc.includes('doctor-smiling'));

  // --- Voice discoverability (2026-12-06) ---
  // The Talk button was hidden behind the collapsed composer on the
  // landing (and behind the peek in the dock): first paint showed only
  // a "Voice on" toggle and a text placeholder, so visitors looking for
  // voice had no reason to tap anything. The 2026-12-06-unified-
  // conversation round replaces both with ONE bar owned by App.tsx:
  // Talk is on first paint everywhere, the toggle is renamed to what
  // it does (spoken replies), and the "can't listen" note lives in
  // the bar's Row C.
  console.log('Voice discoverability:');
  check('spoken-replies toggle renamed in both languages',
    enStrings.spokenRepliesOn === 'Spoken replies on' && enStrings.spokenRepliesOff === 'Spoken replies off'
    && esStrings.spokenRepliesOn === 'Respuestas habladas' && esStrings.spokenRepliesOff === 'Respuestas en silencio');
  check('old Voice on/off labels are gone from i18n',
    !i18nSrc.includes('Voice on') && !i18nSrc.includes('Voice off') && !i18nSrc.includes('voiceOn:') && !i18nSrc.includes('voiceOff:'));
  check('toggle rename carries no microphone word',
    !/microphone/i.test(enStrings.spokenRepliesOn) && !/microphone/i.test(enStrings.spokenRepliesOff));
  const barSrc = readFileSync(join(root, 'src/components/ConversationBar.tsx'), 'utf8');
  check('the bar carries Talk on first paint (one mount, in the bar)',
    barSrc.includes('<TalkButton mic={engine.mic} s={s} onTap={engine.onMicTap}'));
  check('the bar surfaces the mic note in Row C, not in a transcript flow',
    barSrc.includes('engine.micNote') && barSrc.includes('s.noMicSupport'));
  check('the bar toggle uses the renamed strings + the person-worded label',
    barSrc.includes('s.spokenRepliesOn') && barSrc.includes('s.spokenRepliesOff') && barSrc.includes('s.readAloud') && !barSrc.includes('s.voiceOn'));
  check('the bar has the single-bar CSS',
    cssSrc.includes('.conv-bar {') && cssSrc.includes('.conv-row-b { display: flex;'));
  check('the collapsed composer and the dock are gone from the CSS',
    !cssSrc.includes('.composer-collapsed-row') && !cssSrc.includes('.assistant-dock-closed') && !cssSrc.includes('.assistant-panel {'));

  // --- Unified conversation (2026-12-06) ---
  // ONE bar (App-level, every view), engine lifted to App, per-turn
  // store model, transcript + cards on the page, bottom-anchored sheet
  // on directory views, transitions-only motion.
  console.log('Unified conversation:');
  check('AssistantDock.tsx is deleted', !existsSync(join(root, 'src/components/AssistantDock.tsx')));
  const appSrc = readFileSync(join(root, 'src/App.tsx'), 'utf8');
  check('App renders exactly one conversation bar', (appSrc.match(/<ConversationBar/g) || []).length === 1);
  check('App never renders the dock', !appSrc.includes('AssistantDock'));
  check('App has no Back to Care Guide bar (Row A + sheet link cover it)', !appSrc.includes('back-to-guide-bar') && !appSrc.includes('Back to Care Guide'));
  check('App owns the engine (lifted, one session for the visit)', appSrc.includes('useAssistantEngine({ providers, state, navigate'));
  check('App navigation cancels speech/fallback first', appSrc.includes('cancelForNavigation()'));
  check('App gives the root bottom padding from the measured bar', appSrc.includes('barRef') && appSrc.includes('paddingBottom'));
  const allComponents = ['VoiceGuide.tsx', 'ConversationBar.tsx', 'AssistantResultCard.tsx', 'TalkButton.tsx', 'Header.tsx', 'Footer.tsx', 'Home.tsx', 'Results.tsx', 'Profile.tsx']
    .map((f) => readFileSync(join(root, 'src/components', f), 'utf8')).join('\n');
  eq('exactly one TalkButton mount in the whole app', (allComponents.match(/<TalkButton/g) || []).length, 1);
  check('VoiceGuide mounts no Talk button', !guideSrc.includes('<TalkButton'));
  check('the sheet mounts no second Talk button', (barSrc.match(/<TalkButton/g) || []).length === 1);
  check('VoiceGuide has no composer of any kind', !guideSrc.includes('composer') && !guideSrc.includes('Composer'));
  check('VoiceGuide renders turns with summaries + earlier disclosure',
    guideSrc.includes('turn-summary') && guideSrc.includes('earlier-disclosure') && guideSrc.includes('restoreTurn'));
  check('VoiceGuide keys cards by NPI alone (never remount an unchanged provider)',
    guideSrc.includes('key={r.provider.npi}'));
  check('the sheet never auto-opens (only the Row A toggle opens it)',
    barSrc.includes('useState(false)') && !barSrc.includes('setSheetOpen(true)'));
  check('the sheet links to the whole conversation + Start over',
    barSrc.includes('s.seeWholeConversation') && barSrc.includes('s.startOver'));
  check('the sheet is text-only on profile views, with Show these providers',
    barSrc.includes('isProfileView') && barSrc.includes('s.showTheseProviders'));
  check('the sheet shows the latest turn only', barSrc.includes('latestTurn(session)'));
  check('Row A shows an unread indicator for a reply that landed while closed',
    barSrc.includes('s.newReply') && barSrc.includes('conv-unread'));
  check('Row C shows the spoken-off idle line when replies are off',
    barSrc.includes('s.spokenOffIdle'));
  check('Row C distinguishes a fallback recording', barSrc.includes('s.recordingStatus'));
  check('Send is secondary, never a second accent-filled button',
    barSrc.includes('btn btn-secondary conv-send'));
  check('the bar lifts with visualViewport (single App-level implementation)',
    barSrc.includes('visualViewport'));
  check('print CSS hides the bar and the sheet', cssSrc.includes('.conv-bar-wrap { display: none !important; }'));
  check('zero CSS keyframe animation', !cssSrc.includes('@keyframes'));
  check('card enter transition uses the reviewed easing', cssSrc.includes('cubic-bezier(0.22, 1, 0.36, 1)'));
  check('voice-unavailable Talk treatment exists', cssSrc.includes('.talk-btn-unavailable'));
  check('exactly one Spoken replies toggle survives (the bar Row C one)',
    !guideSrc.includes('spokenRepliesOn') && (allComponents.match(/s\.spokenRepliesOn/g) || []).length === 1);

  // --- Unified fixes (2026-12-06) ---
  // DEFECT 1: Row A on the voice view scrolled to the latest turn
  // instead of expanding the sheet, so tapping the bar's top row on
  // the landing did nothing visible. The sheet must open/close from
  // Row A on EVERY view, voice included.
  // DEFECT 2: after count -> "show them" -> directions, nothing ever
  // collapsed: "show them" continued the count turn (one content turn
  // + greeting = the latest two, so the "older than latest two"
  // disclosure could never appear) and the count turn never got a
  // summary. Revealing a count's results now starts a NEW search turn,
  // and the count turn keeps an accurate summary.
  console.log('Unified fixes:');
  check('Row A toggles the sheet on every view (no voice-view scroll branch)',
    !barSrc.includes("getElementById('latest-turn')"));
  check('the sheet renders whenever it is open (not directory-only)',
    barSrc.includes('{sheetOpen && ('));
  check('the sheet is never force-closed on entering the voice view',
    !barSrc.includes('if (isVoiceView) setSheetOpen(false)'));
  check('Row A reports its expanded state on every view',
    barSrc.includes('aria-expanded={sheetOpen}'));
  check('"show them" starts a new search turn when revealing a count (no results yet)',
    engineSrc.includes('showResultsNewTurn'));
  check('the count turn keeps an accurate summary when the count is positive',
    engineSrc.includes('buildTurnSummary(total, label, effectiveZip, langRef.current)'));
  const showResultsCase = engineSrc.slice(engineSrc.indexOf("case 'showResults'"), engineSrc.indexOf("case 'seeAll'"));
  check('tapped Show them agrees with typed (new turn when revealing a count)',
    showResultsCase.includes("createTurn('search')"));

  // Per-turn store model (chatSession.ts + motion.ts), compiled as CJS.
  const outDir9 = mkdtempSync(join(tmpdir(), 'turns-smoke-'));
  writeFileSync(join(outDir9, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'commonjs', target: 'es2022', skipLibCheck: true, strict: true, outDir: outDir9, rootDir: join(root, 'src/lib') },
    files: [join(root, 'src/lib/chatSession.ts'), join(root, 'src/lib/motion.ts')],
  }));
  execSync(`npx tsc -p ${join(outDir9, 'tsconfig.json')}`, { cwd: root, stdio: 'pipe' });
  const turnStore = require(join(outDir9, 'chatSession.js'));
  const motion = require(join(outDir9, 'motion.js'));
  eq('fresh session has no turns', turnStore.getSession().turns.length, 0);
  const gTurn = turnStore.createTurn('greeting');
  turnStore.pushSessionMessage('guide', 'Good morning. I am your Care Guide.');
  eq('greeting message attaches to the greeting turn', turnStore.getSession().messages[0].turnId, gTurn.id);
  const sTurn = turnStore.createTurn('search');
  const userId = turnStore.pushSessionMessage('user', 'I need a dentist');
  turnStore.updateTurn(sTurn.id, { userMessageId: userId, results: [{ provider: { npi: '111' } }], shown: 1, summary: '1 Dental near 21044 — earlier search' });
  eq('latest turn is the search turn', turnStore.latestTurn(turnStore.getSession()).id, sTurn.id);
  eq('second turn carries its own results', turnStore.latestTurn(turnStore.getSession()).results.length, 1);
  eq('first turn kept no results (history unmutated)', turnStore.getSession().turns[0].results, null);
  const sTurn2 = turnStore.createTurn('search');
  turnStore.updateTurn(sTurn2.id, { results: [{ provider: { npi: '222' } }], shown: 1 });
  eq('a new turn replaces the active set without touching the old one', turnStore.getSession().turns[1].results[0].provider.npi, '111');
  eq('old-turn summary drops the word replaced', turnStore.buildTurnSummary(3, 'Dental', '21044', 'en'), '3 Dental near 21044 — earlier search');
  check('old-turn summary translated', turnStore.buildTurnSummary(3, 'Dental', '21044', 'es') === '3 Dental cerca de 21044 — búsqueda anterior');
  turnStore.resetSession();
  eq('reset clears turns and messages', turnStore.getSession().turns.length + turnStore.getSession().messages.length, 0);
  // Store-level contract for the three-request flow, as the engine must
  // now produce it: greeting, count (with an accurate summary), "show
  // them" as a NEW search turn, directions continuing it. The "older
  // than latest two" window then yields a disclosure with a readable
  // summary. (The engine decision itself is covered by the source
  // checks above and by verify-unified.mjs in a real browser.)
  turnStore.resetSession();
  const fixGreeting = turnStore.createTurn('greeting');
  turnStore.pushSessionMessage('guide', 'Good morning. I am your Care Guide.');
  const fixCount = turnStore.createTurn('count');
  turnStore.pushSessionMessage('user', 'how many dentists near 21044?');
  turnStore.pushSessionMessage('guide', 'I found 2 Dental within 10 miles of Columbia, MD 21044.');
  turnStore.updateTurn(fixCount.id, { searchRequest: { categoryId: 'dental:All Dental' }, summary: turnStore.buildTurnSummary(2, 'Dental', '21044', 'en') });
  const fixShow = turnStore.createTurn('search');
  turnStore.pushSessionMessage('user', 'show them');
  turnStore.updateTurn(fixShow.id, { results: [{ provider: { npi: '111' } }, { provider: { npi: '222' } }], shown: 2, summary: turnStore.buildTurnSummary(2, 'Dental', '21044', 'en') });
  turnStore.pushSessionMessage('user', 'directions');
  turnStore.pushSessionMessage('guide', 'Opening directions.');
  const fixTurns = turnStore.getSession().turns;
  eq('three requests produce three turns (show-them splits)', fixTurns.length, 3);
  eq('older-than-latest-two is non-empty after three requests', fixTurns.slice(0, -2).length, 1);
  eq('the collapsed count turn carries an accurate summary', fixTurns[1].summary, '2 Dental near 21044 — earlier search');
  turnStore.resetSession();
  eq('stagger is 0 for the first card', motion.staggerDelayMs(0, true, false), 0);
  eq('stagger is 60ms for the second card of the first set', motion.staggerDelayMs(1, true, false), 60);
  eq('stagger is 120ms for the third card of the first set', motion.staggerDelayMs(2, true, false), 120);
  eq('stagger caps at three (no 180ms)', motion.staggerDelayMs(5, true, false), 120);
  eq('no stagger on later sets', motion.staggerDelayMs(1, false, false), 0);
  eq('reduced motion collapses the stagger timer', motion.staggerDelayMs(2, true, true), 0);
  rmSync(outDir9, { recursive: true, force: true });
  // Engine-lift guardrails (source-level: the hook itself is React).
  const engineSrc2 = readFileSync(join(root, 'src/lib/useAssistantEngine.ts'), 'utf8');
  check('engine tracks the spoken card by NPI, never by index',
    engineSrc2.includes('speakingCardNpi') && !engineSrc2.includes('speakingCard ==='));
  check('engine cancels speech + fallback on navigation', engineSrc2.includes('cancelForNavigation') && engineSrc2.includes('navGenRef'));
  check('speech side-effects are gated on the navigation generation',
    engineSrc2.includes('navGenRef.current === gen'));
  check('greeting fires only on the voice view after providers load',
    engineSrc2.includes("state.view !== 'voice'") && engineSrc2.includes('!providers'));
  check('language re-greet does not fire over directory views',
    engineSrc2.includes("stateRef.current.view !== 'voice'"));
  check('old-turn restore re-runs as a new turn', engineSrc2.includes('restoreTurn') && engineSrc2.includes("createTurn('search')"));
  check('fallback recording is abortable on navigation',
    engineSrc2.includes('AbortController') && engineSrc2.includes('fallbackGenRef'));
  check('start over fully resets the live session', engineSrc2.includes('liveRef.current?.disconnect()') && engineSrc2.includes('cancelFallback()'));
  check('bar input is never auto-focused on navigation (tap only)',
    engineSrc2.includes('inputRef.current?.focus()') && !engineSrc2.includes('composerOpen'));
  check('new bar strings exist in both languages, warm, no microphone word',
    enStrings.spokenOffIdle === 'Spoken replies off — I’ll answer in writing'
    && enStrings.readAloud === 'I’ll read replies out loud'
    && enStrings.recordingStatus === 'Recording — tap to stop'
    && enStrings.newReply === 'New reply'
    && enStrings.seeWholeConversation === 'See the whole conversation'
    && enStrings.showTheseProviders === 'Show these providers'
    && enStrings.earlierConversation === 'Earlier in this conversation'
    && esStrings.spokenOffIdle === 'Respuestas habladas desactivadas — responderé por escrito'
    && esStrings.readAloud === 'Leeré las respuestas en voz alta'
    && esStrings.recordingStatus === 'Grabando — toca para parar'
    && !/microphone/i.test(enStrings.spokenOffIdle + enStrings.readAloud + enStrings.recordingStatus + enStrings.newReply));
  const talkSrc2 = readFileSync(join(root, 'src/components/TalkButton.tsx'), 'utf8');
  check('TalkButton is button-only (no status line of its own)', !talkSrc2.includes('talk-status') && talkSrc2.includes("case 'transcribing'"));
  check('transcribing disables the Talk button', talkSrc2.includes("mic === 'transcribing'"));
  check('voice-unavailable Talk renders disabled and secondary', talkSrc2.includes('talk-btn-unavailable') && talkSrc2.includes('unavailable'));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
} finally {
  rmSync(outDir, { recursive: true, force: true });
  rmSync(outDir2, { recursive: true, force: true });
  rmSync(outDir3, { recursive: true, force: true });
  rmSync(outDir4, { recursive: true, force: true });
  rmSync(outDir7, { recursive: true, force: true });
  rmSync(outDir8, { recursive: true, force: true });
}
