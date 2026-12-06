// UI strings for the voice-first guide, English + Spanish. Provider data
// (names, specialties, addresses) is never translated — it stays as published.
// The word "microphone" appears ONLY in micDenied (permission copy); every
// other voice reference says "Talk out loud".
import type { Lang } from './voice';

export interface UiStrings {
  talkOutLoud: string;
  talkListening: string;
  talkSpeaking: string;
  talkConnecting: string;
  transcribingStatus: string;
  listeningStatus: string;
  speakingStatus: string;
  idleStatus: string;
  connectingStatus: string;
  spokenOffIdle: string;
  readAloud: string;
  toggleOn: string;
  toggleOff: string;
  recordingStatus: string;
  newReply: string;
  seeWholeConversation: string;
  showTheseProviders: string;
  earlierConversation: string;
  hearingNow: string;
  voiceNeedsSetup: string;
  voiceError: string;
  voiceTranscribeError: string;
  typePlaceholder: string;
  send: string;
  spokenRepliesOn: string;
  spokenRepliesOff: string;
  language: string;
  browseFull: string;
  startOver: string;
  help: string;
  nextResults: string;
  callFirst: string;
  directionsFirst: string;
  nearer: string;
  farther: string;
  acceptingOnly: string;
  femaleDoctor: string;
  maleDoctor: string;
  resultsCount: (total: number) => string;
  showing: (from: number, to: number, total: number) => string;
  noMicSupport: string;
  micDenied: string;
  yourLocation: string;
  changeLocation: string;
  beFirstReview: string;
  acceptingNew: string;
  directions: string;
  call: string;
  viewProfile: string;
  milesAway: (d: number) => string;
  guideName: string;
  hereToHelp: string;
  taskHeading: string;
  eyebrow: string;
  browseByCategory: string;
  seeAllResults: string;
  emptyTitle: string;
  emptyBody: string;
  lookFarther: string;
  trySomethingElse: string;
  scopeFootnote: string;
  yourPrimaryCare: string;
}

export const STRINGS: Record<Lang, UiStrings> = {
  en: {
    talkOutLoud: 'Talk out loud',
    talkListening: 'Listening — tap to stop',
    talkSpeaking: 'Speaking — tap to stop',
    talkConnecting: 'Connecting…',
    transcribingStatus: 'Got it — let me hear that back…',
    listeningStatus: 'I’m listening — speak now',
    speakingStatus: 'I’m reading the results out for you',
    idleStatus: 'Talk out loud, or type below — either works',
    connectingStatus: 'Connecting…',
    spokenOffIdle: 'Spoken replies off — I’ll answer in writing',
    readAloud: 'I’ll read replies out loud',
    toggleOn: 'On',
    toggleOff: 'Off',
    recordingStatus: 'Recording — tap to stop',
    newReply: 'New reply',
    seeWholeConversation: 'See the whole conversation',
    showTheseProviders: 'Show these providers',
    earlierConversation: 'Earlier in this conversation',
    hearingNow: 'Hearing you now',
    voiceNeedsSetup: 'Voice isn\'t set up yet — the guide can\'t listen right now, but you can still type or tap and everything works the same way.',
    voiceError: 'The voice connection dropped. You can still type or tap — or tap Talk out loud to try again.',
    voiceTranscribeError: 'I couldn\'t catch that — tap Talk out loud and try again.',
    typePlaceholder: 'Message Care Guide',
    send: 'Send',
    spokenRepliesOn: 'Spoken replies on',
    spokenRepliesOff: 'Spoken replies off',
    language: 'Language',
    browseFull: 'Browse the full directory',
    startOver: 'Start over',
    help: 'Help',
    nextResults: 'Show me a few more',
    callFirst: 'Call the closest one',
    directionsFirst: 'How do I get there?',
    nearer: 'A little closer to home',
    farther: 'I’m happy to go farther',
    acceptingOnly: 'Accepting new patients',
    femaleDoctor: 'I’d prefer a female doctor',
    maleDoctor: 'I’d prefer a male doctor',
    resultsCount: (total) => `${total.toLocaleString('en-US')} ${total === 1 ? 'provider' : 'providers'} found`,
    showing: (from, to, total) => `Showing ${from}–${to} of ${total}`,
    noMicSupport: 'This browser can\'t listen, but you can still type or tap — everything works the same way.',
    micDenied: 'I can\'t hear you — microphone access is off. You can type instead, or allow the microphone and try again.',
    yourLocation: 'Your location',
    changeLocation: 'Change',
    beFirstReview: 'Be the First to Review',
    acceptingNew: 'Accepting New Patients',
    directions: 'Directions',
    call: 'Call',
    viewProfile: 'View profile',
    milesAway: (d) => `${d.toFixed(1)} mi away`,
    guideName: 'Care Guide',
    hereToHelp: 'Here to help',
    taskHeading: 'Find the right care, close to home',
    eyebrow: 'Personal care, close to home',
    browseByCategory: 'Find care by category',
    seeAllResults: 'See all in the directory',
    emptyTitle: 'Nothing turned up nearby',
    emptyBody: 'Try searching farther out, or tell me a different kind of care.',
    lookFarther: 'Look farther out',
    trySomethingElse: 'Try something else',
    scopeFootnote: 'I can see individual-market plan data for Howard County and nearby — 5,641 providers in 18 ZIP codes, last updated 2026-09-22. As a guest, I can\'t check whether someone is in-network for your plan.',
    yourPrimaryCare: 'Your primary care doctor',
  },
  es: {
    talkOutLoud: 'Hablar en voz alta',
    talkListening: 'Escuchando — toca para parar',
    talkSpeaking: 'Hablando — toca para parar',
    talkConnecting: 'Conectando…',
    transcribingStatus: 'Entendido — déjame escuchar eso de nuevo…',
    listeningStatus: 'Te escucho — habla ahora',
    speakingStatus: 'Te leo los resultados en voz alta',
    idleStatus: 'Habla en voz alta o escribe abajo — como prefieras',
    connectingStatus: 'Conectando…',
    spokenOffIdle: 'Respuestas habladas desactivadas — responderé por escrito',
    readAloud: 'Leeré las respuestas en voz alta',
    toggleOn: 'Sí',
    toggleOff: 'No',
    recordingStatus: 'Grabando — toca para parar',
    newReply: 'Nueva respuesta',
    seeWholeConversation: 'Ver toda la conversación',
    showTheseProviders: 'Ver estos proveedores',
    earlierConversation: 'Antes en esta conversación',
    hearingNow: 'Te escucho',
    voiceNeedsSetup: 'La voz aún no está configurada — la guía no puede escucharte ahora, pero puedes escribir o tocar y todo funciona igual.',
    voiceError: 'Se perdió la conexión de voz. Puedes escribir o tocar — o tocar Hablar en voz alta para intentarlo de nuevo.',
    voiceTranscribeError: 'No pude escucharte bien — toca Hablar en voz alta e inténtalo de nuevo.',
    typePlaceholder: 'Escribe a tu guía',
    send: 'Enviar',
    spokenRepliesOn: 'Respuestas habladas',
    spokenRepliesOff: 'Respuestas en silencio',
    language: 'Idioma',
    browseFull: 'Ver el directorio completo',
    startOver: 'Empezar de nuevo',
    help: 'Ayuda',
    nextResults: 'Muéstrame algunos más',
    callFirst: 'Llama al más cercano',
    directionsFirst: '¿Cómo llego?',
    nearer: 'Un poco más cerca de casa',
    farther: 'Puedo ir más lejos',
    acceptingOnly: 'Acepta pacientes nuevos',
    femaleDoctor: 'Prefiero una doctora',
    maleDoctor: 'Prefiero un doctor',
    resultsCount: (total) => `${total.toLocaleString('es-US')} ${total === 1 ? 'proveedor' : 'proveedores'} encontrados`,
    showing: (from, to, total) => `Mostrando ${from}–${to} de ${total}`,
    noMicSupport: 'Este navegador no puede escuchar, pero puedes escribir o tocar — todo funciona igual.',
    micDenied: 'No puedo escucharte — el micrófono está desactivado. Puedes escribir, o permitir el micrófono e intentarlo de nuevo.',
    yourLocation: 'Tu ubicación',
    changeLocation: 'Cambiar',
    beFirstReview: 'Sé el primero en opinar',
    acceptingNew: 'Acepta pacientes nuevos',
    directions: 'Indicaciones',
    call: 'Llamar',
    viewProfile: 'Ver perfil',
    milesAway: (d) => `a ${d.toFixed(1)} mi`,
    guideName: 'Guía de cuidado',
    hereToHelp: 'Aquí para ayudarte',
    taskHeading: 'Encuentra la atención adecuada, cerca de casa',
    eyebrow: 'Atención personal, cerca de casa',
    browseByCategory: 'Buscar atención por categoría',
    seeAllResults: 'Ver todos en el directorio',
    emptyTitle: 'No encontré nada por aquí',
    emptyBody: 'Prueba buscar más lejos, o dime otro tipo de atención.',
    lookFarther: 'Buscar más lejos',
    trySomethingElse: 'Probar otra cosa',
    scopeFootnote: 'Puedo ver los datos del plan individual para el condado de Howard y alrededores — 5,641 proveedores en 18 códigos postales, actualizados el 2026-09-22. Como invitado, no puedo verificar si alguien está dentro de la red de tu plan.',
    yourPrimaryCare: 'Tu médico de cabecera',
  },
};

export function getStrings(lang: Lang): UiStrings {
  return STRINGS[lang];
}
