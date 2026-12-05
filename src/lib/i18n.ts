// UI strings for the voice-first guide, English + Spanish. Provider data
// (names, specialties, addresses) is never translated — it stays as published.
import type { Lang } from './voice';

export interface UiStrings {
  tapToTalk: string;
  listening: string;
  thinking: string;
  speaking: string;
  connecting: string;
  voiceNeedsSetup: string;
  voiceError: string;
  tapMicHint: string;
  typePlaceholder: string;
  send: string;
  soundOn: string;
  soundOff: string;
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
  resultsCount: (total: number) => string;
  showing: (from: number, to: number, total: number) => string;
  noMicSupport: string;
  micDenied: string;
  tryTyping: string;
  yourLocation: string;
  changeLocation: string;
  beFirstReview: string;
  acceptingNew: string;
  directions: string;
  call: string;
  viewProfile: string;
  milesAway: (d: number) => string;
  backToGuide: string;
  guideName: string;
  guideRole: string;
  askGuide: string;
  closeChat: string;
  seeAllResults: string;
}

export const STRINGS: Record<Lang, UiStrings> = {
  en: {
    tapToTalk: 'Tap to talk',
    listening: 'Listening…',
    thinking: 'Thinking…',
    speaking: 'Care Guide is speaking…',
    connecting: 'Connecting…',
    voiceNeedsSetup: 'Voice isn\'t set up yet — the guide can\'t listen right now, but you can still type or tap and everything works the same way.',
    voiceError: 'The voice connection dropped. You can still type or tap — or tap the microphone to try again.',
    tapMicHint: 'Tap the microphone and tell me what you need — or type below.',
    typePlaceholder: 'Type here, or tap the mic to talk…',
    send: 'Send',
    soundOn: 'Voice replies on',
    soundOff: 'Voice replies off',
    language: 'Language',
    browseFull: 'Browse the full directory',
    startOver: 'Start over',
    help: 'Help',
    nextResults: 'Next results',
    callFirst: 'Call the first one',
    directionsFirst: 'Directions to the first',
    nearer: 'Nearer',
    farther: 'Farther',
    acceptingOnly: 'Accepting new patients',
    resultsCount: (total) => `${total.toLocaleString('en-US')} ${total === 1 ? 'provider' : 'providers'} found`,
    showing: (from, to, total) => `Showing ${from}–${to} of ${total}`,
    noMicSupport: 'This browser can\'t listen, but you can still type or tap — everything works the same way.',
    micDenied: 'I can\'t hear you — microphone access is off. You can type instead, or allow the microphone and try again.',
    tryTyping: 'Type or tap instead',
    yourLocation: 'Your location',
    changeLocation: 'Change',
    beFirstReview: 'Be the First to Review',
    acceptingNew: 'Accepting New Patients',
    directions: 'Directions',
    call: 'Call',
    viewProfile: 'View profile',
    milesAway: (d) => `${d.toFixed(1)} mi away`,
    backToGuide: 'Back to Care Guide',
    guideName: 'Care Guide',
    guideRole: 'Your friendly guide to finding care',
    askGuide: 'Ask Care Guide',
    closeChat: 'Close chat',
    seeAllResults: 'See all in the directory',
  },
  es: {
    tapToTalk: 'Toca para hablar',
    listening: 'Escuchando…',
    thinking: 'Pensando…',
    speaking: 'Tu guía está hablando…',
    connecting: 'Conectando…',
    voiceNeedsSetup: 'La voz aún no está configurada — la guía no puede escucharte ahora, pero puedes escribir o tocar y todo funciona igual.',
    voiceError: 'Se perdió la conexión de voz. Puedes escribir o tocar — o tocar el micrófono para intentarlo de nuevo.',
    tapMicHint: 'Toca el micrófono y dime lo que necesitas — o escribe abajo.',
    typePlaceholder: 'Escribe aquí, o toca el micrófono para hablar…',
    send: 'Enviar',
    soundOn: 'Respuestas de voz activadas',
    soundOff: 'Respuestas de voz desactivadas',
    language: 'Idioma',
    browseFull: 'Ver el directorio completo',
    startOver: 'Empezar de nuevo',
    help: 'Ayuda',
    nextResults: 'Más resultados',
    callFirst: 'Llamar al primero',
    directionsFirst: 'Indicaciones al primero',
    nearer: 'Más cerca',
    farther: 'Más lejos',
    acceptingOnly: 'Acepta pacientes nuevos',
    resultsCount: (total) => `${total.toLocaleString('es-US')} ${total === 1 ? 'proveedor' : 'proveedores'} encontrados`,
    showing: (from, to, total) => `Mostrando ${from}–${to} de ${total}`,
    noMicSupport: 'Este navegador no puede escuchar, pero puedes escribir o tocar — todo funciona igual.',
    micDenied: 'No puedo escucharte — el micrófono está desactivado. Puedes escribir, o permitir el micrófono e intentarlo de nuevo.',
    tryTyping: 'Escribe o toca',
    yourLocation: 'Tu ubicación',
    changeLocation: 'Cambiar',
    beFirstReview: 'Sé el primero en opinar',
    acceptingNew: 'Acepta pacientes nuevos',
    directions: 'Indicaciones',
    call: 'Llamar',
    viewProfile: 'Ver perfil',
    milesAway: (d) => `a ${d.toFixed(1)} mi`,
    backToGuide: 'Volver a tu guía',
    guideName: 'Guía de cuidado',
    guideRole: 'Tu guía amable para encontrar atención',
    askGuide: 'Pregunta a tu guía',
    closeChat: 'Cerrar chat',
    seeAllResults: 'Ver todos en el directorio',
  },
};

export function getStrings(lang: Lang): UiStrings {
  return STRINGS[lang];
}
