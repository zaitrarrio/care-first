import { useEffect, useState } from 'react';
import type { Provider } from './lib/data';
import { DEFAULT_ZIP, DEFAULT_GEO, ZIP_CENTROIDS, NETWORKS } from './lib/data';
import type { Lang } from './lib/voice';
import Landing from './components/Landing';
import Home from './components/Home';
import Results from './components/Results';
import Profile from './components/Profile';
import Header from './components/Header';
import Footer from './components/Footer';
import VoiceGuide from './components/VoiceGuide';
import AssistantDock from './components/AssistantDock';
import { ChevronIcon, CloseIcon } from './components/icons';

// 'voice' is the default landing: the voice-first Care Guide. 'landing' is
// kept for the classic Find Care intro page (?view=landing); 'home' is the
// classic directory home, reached from the guide's "Browse the full directory".
export type View = 'voice' | 'landing' | 'home' | 'results' | 'profile';

export interface LocationState { zip: string; city: string; geo: { lat: number; lng: number } }

export function defaultLocation(): LocationState {
  return { zip: DEFAULT_ZIP, city: ZIP_CENTROIDS[DEFAULT_ZIP].city, geo: DEFAULT_GEO };
}

export type Navigate = (patch: Partial<AppState>, replace?: boolean) => void;

export interface AppState {
  view: View;
  network: string;
  location: LocationState;
  // search state (serialised to the query string like the real site)
  categoryId: string;
  categoryLabel: string;
  query: string;
  radius: number | null;
  sort: 'best' | 'distance' | 'az' | 'za';
  page: number;
  searchView: 'list' | 'map';
  npi: string;
}

function parseUrl(): AppState {
  const sp = new URLSearchParams(window.location.search);
  const view = (sp.get('view') as View) || 'voice';
  const zip = sp.get('zip') || DEFAULT_ZIP;
  const c = ZIP_CENTROIDS[zip];
  const radiusRaw = sp.get('radius');
  return {
    view: ['voice', 'landing', 'home', 'results', 'profile'].includes(view) ? view : 'voice',
    network: sp.get('network') || NETWORKS[0],
    location: c ? { zip, city: c.city, geo: { lat: c.lat, lng: c.lng } } : defaultLocation(),
    categoryId: sp.get('category') || '',
    categoryLabel: sp.get('label') || '',
    query: sp.get('q') || '',
    radius: radiusRaw === null ? 10 : radiusRaw === 'any' ? null : Number(radiusRaw) || 10,
    sort: (sp.get('sort') as AppState['sort']) || 'best',
    page: Number(sp.get('page')) || 1,
    searchView: sp.get('search_view') === 'map' ? 'map' : 'list',
    npi: sp.get('npi') || '',
  };
}

function toUrl(s: AppState): string {
  const sp = new URLSearchParams();
  sp.set('view', s.view);
  if (s.view !== 'landing') sp.set('network', s.network);
  sp.set('zip', s.location.zip);
  if (s.view === 'results') {
    if (s.categoryId) sp.set('category', s.categoryId);
    if (s.categoryLabel) sp.set('label', s.categoryLabel);
    if (s.query) sp.set('q', s.query);
    sp.set('radius', s.radius === null ? 'any' : String(s.radius));
    sp.set('sort', s.sort);
    sp.set('page', String(s.page));
    sp.set('search_view', s.searchView);
  }
  if (s.view === 'profile') sp.set('npi', s.npi);
  return '?' + sp.toString();
}

export default function App() {
  const [state, setState] = useState<AppState>(parseUrl);
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lang, setLang] = useState<Lang>('en');

  useEffect(() => {
    fetch('/providers.json')
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((j) => setProviders(j.providers))
      .catch((e) => setLoadError(String(e)));
  }, []);

  useEffect(() => {
    const onPop = () => setState(parseUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Keep the document language in step with the guide language.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // On view change, move focus to the view's h1 so keyboard and screen
  // reader users land on the new view's heading.
  useEffect(() => {
    const h1 = document.querySelector('main h1') as HTMLElement | null;
    h1?.focus();
  }, [state.view]);

  function navigate(patch: Partial<AppState>, replace = false) {
    const next = { ...state, ...patch };
    const url = toUrl(next);
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
    setState(next);
    window.scrollTo(0, 0);
  }

  function enterDirectory() {
    navigate({ view: 'voice' });
  }

  function showLoginNotice() {
    setNotice('Sign-in is not part of this clone. This demo covers the guest experience only — continue without signing in to browse the directory.');
  }

  return (
    <div className="app">
      <a className="skip-link" href="#main">Skip to main content</a>
      {state.view !== 'landing' && (
        <Header
          onHome={() => navigate({ view: 'voice' })}
          onLogin={showLoginNotice}
          network={state.network}
          lang={lang}
          onLangChange={setLang}
        />
      )}
      {['home', 'results', 'profile'].includes(state.view) && (
        <div className="back-to-guide-bar">
          <button className="back-link" onClick={() => navigate({ view: 'voice' })}>
            <ChevronIcon direction="left" size={18} /> {lang === 'es' ? 'Volver a tu guía' : 'Back to Care Guide'}
          </button>
        </div>
      )}
      {notice && (
        <div className="notice-bar" role="status">
          <span>{notice}</span>
          <button className="notice-close" onClick={() => setNotice(null)} aria-label="Dismiss"><CloseIcon size={20} /></button>
        </div>
      )}
      {loadError && state.view !== 'landing' && (
        <div className="error-bar">Could not load provider data: {loadError}</div>
      )}
      {state.view === 'voice' && (
        <VoiceGuide
          providers={providers}
          state={state}
          navigate={navigate}
          lang={lang}
          onLangChange={setLang}
        />
      )}
      {state.view === 'landing' && (
        <Landing onContinue={enterDirectory} onLogin={showLoginNotice} />
      )}
      {state.view === 'home' && (
        <Home
          providers={providers}
          state={state}
          navigate={navigate}
          onLogin={showLoginNotice}
        />
      )}
      {state.view === 'results' && (
        <Results
          providers={providers}
          state={state}
          navigate={navigate}
          onLogin={showLoginNotice}
        />
      )}
      {state.view === 'profile' && (
        <Profile
          providers={providers}
          state={state}
          navigate={navigate}
        />
      )}
      {/* The assistant follows the visitor: on the classic views it lives
          behind a floating button that opens a docked chat panel. The
          conversation is shared with the full-page guide via the session
          store, so navigating never loses it. */}
      {state.view !== 'voice' && (
        <AssistantDock
          providers={providers}
          state={state}
          navigate={navigate}
          lang={lang}
          onLangChange={setLang}
        />
      )}
      <Footer />
    </div>
  );
}
