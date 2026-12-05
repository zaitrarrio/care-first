import { useEffect, useMemo, useRef, useState } from 'react';
import type { Provider } from '../lib/data';
import {
  NETWORKS, DATASET_ZIPS, ZIP_CENTROIDS, BROWSE_CATEGORIES, COMMON_SEARCHES,
  SPECIALTY_DESCRIPTIONS, allSpecialties,
} from '../lib/data';
import type { AppState, LocationState, Navigate } from '../App';
import { titleCase, titleCaseName, displayName } from '../lib/format';
import { ChevronIcon, CloseIcon, SearchIcon } from './icons';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning!';
  if (h < 17) return 'Good afternoon!';
  return 'Good evening!';
}

interface HomeProps {
  providers: Provider[] | null;
  state: AppState;
  navigate: Navigate;
  onLogin: () => void;
}

export default function Home({ providers, state, navigate, onLogin }: HomeProps) {
  const [networkOpen, setNetworkOpen] = useState(false);
  const [locOpen, setLocOpen] = useState(false);
  const [locQuery, setLocQuery] = useState('');
  const [locDraft, setLocDraft] = useState<LocationState>(state.location);
  const [query, setQuery] = useState(state.query || '');
  const [autoOpen, setAutoOpen] = useState(false);
  const [catModal, setCatModal] = useState<string | null>(null);
  const [bhOpen, setBhOpen] = useState(false);
  const [spOpen, setSpOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const specialties = useMemo(() => (providers ? allSpecialties(providers) : []), [providers]);

  // Modals are non-trapping: Escape closes, focus returns to the element
  // that opened the modal.
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const modalOpen = locOpen || catModal !== null;
  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setLocOpen(false); setCatModal(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);
  useEffect(() => {
    if (!modalOpen && lastTriggerRef.current) {
      lastTriggerRef.current.focus();
      lastTriggerRef.current = null;
    }
  }, [modalOpen]);

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !providers) return [];
    const out: { kind: 'specialty' | 'provider'; label: string; sub?: string; npi?: string }[] = [];
    for (const s of specialties) {
      if (s.toLowerCase().includes(q)) {
        out.push({ kind: 'specialty', label: s, sub: SPECIALTY_DESCRIPTIONS[s] });
        if (out.length >= 4) break;
      }
    }
    for (const p of providers) {
      if (p.name.toLowerCase().includes(q)) {
        out.push({ kind: 'provider', label: displayName(p.name, p.type), sub: p.specialties[0] ? titleCase(p.specialties[0]) : undefined, npi: p.npi });
        if (out.length >= 8) break;
      }
    }
    return out;
  }, [query, providers, specialties]);

  function goSearch(patch: Partial<AppState>) {
    navigate({ view: 'results', page: 1, searchView: 'list', ...patch });
  }

  function submitSearch() {
    setAutoOpen(false);
    goSearch({ query, categoryId: '', categoryLabel: query ? `Search: ${query}` : 'All Providers' });
  }

  const locMatches = DATASET_ZIPS.filter((z) => {
    const q = locQuery.trim().toLowerCase();
    if (!q) return true;
    return z.includes(q) || ZIP_CENTROIDS[z].city.toLowerCase().includes(q);
  });

  return (
    <main className="home" id="main">
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-copy">
          <p className="greeting">{greeting()}</p>
          <h1 tabIndex={-1}>Browse or search to find the care you need.</h1>

          <div className="hero-controls">
            <div className="control-group">
              <label>Select a network</label>
              <div className="dropdown-wrap">
                <button className="select-box" onClick={() => setNetworkOpen(!networkOpen)} aria-expanded={networkOpen}>
                  {state.network} <span className="caret"><ChevronIcon size={18} /></span>
                </button>
                {networkOpen && (
                  <div className="dropdown-list network-list">
                    {NETWORKS.map((n, i) => (
                      <button key={i} className={n === state.network ? 'dd-item active' : 'dd-item'}
                        onClick={() => { navigate({ network: n }, true); setNetworkOpen(false); }}>
                        {n}
                      </button>
                    ))}
                    <div className="dd-note">Showing all networks in this demo. Network selection does not change guest results — in-network status is only visible after signing in.</div>
                  </div>
                )}
              </div>
            </div>

            <div className="control-group">
              <label>City, state or zip</label>
              <button className="select-box" onClick={(e) => { lastTriggerRef.current = e.currentTarget; setLocDraft(state.location); setLocOpen(true); }}>
                {titleCase(state.location.city)}, MD {state.location.zip} <span className="caret"><ChevronIcon size={18} /></span>
              </button>
            </div>
          </div>

          <div className="search-wrap" ref={boxRef}>
            <div className="search-box">
              <span className="search-icon"><SearchIcon size={20} /></span>
              <input
                value={query}
                placeholder="Search for People, Places and Medical Specialties"
                onChange={(e) => { setQuery(e.target.value); setAutoOpen(true); }}
                onFocus={() => setAutoOpen(true)}
                onKeyDown={(e) => { if (e.key === 'Enter') submitSearch(); }}
                aria-label="Search for People, Places and Medical Specialties"
              />
              {query && <button className="clear-btn" onClick={() => setQuery('')} aria-label="Clear search"><CloseIcon size={20} /></button>}
              <button className="btn btn-primary" onClick={submitSearch}>Search</button>
            </div>
            {autoOpen && suggestions.length > 0 && (
              <div className="autocomplete">
                {suggestions.map((s, i) => (
                  <button key={i} className="auto-row" onClick={() => {
                    setAutoOpen(false);
                    if (s.kind === 'specialty') { setQuery(s.label); goSearch({ query: s.label, categoryId: '', categoryLabel: titleCase(s.label) }); }
                    else if (s.npi) navigate({ view: 'profile', npi: s.npi });
                  }}>
                    {s.kind === 'specialty' && <span className="auto-chip">Medical Specialty</span>}
                    <span className="auto-label">{s.kind === 'specialty' ? titleCase(s.label) : s.label}</span>
                    {s.sub && <span className="auto-sub">{s.kind === 'specialty' ? s.sub : titleCase(s.sub)}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="common-searches">
            <span className="cs-label">Common Searches:</span>
            <button className="cs-link" onClick={() => goSearch({ query: 'CloseKnit', categoryId: '', categoryLabel: 'CloseKnit' })}>CloseKnit</button>
            <div className="dropdown-wrap">
              <button className="cs-link" onClick={() => setBhOpen(!bhOpen)}>Behavioral Health <ChevronIcon size={18} /></button>
              {bhOpen && (
                <div className="dropdown-list">
                  {COMMON_SEARCHES.behavioralHealth.map((it) => (
                    <button key={it.label} className="dd-item" onClick={() => { setBhOpen(false); goSearch({ query: it.label, categoryId: 'common-bh', categoryLabel: it.label }); }}>{it.label}</button>
                  ))}
                </div>
              )}
            </div>
            <div className="dropdown-wrap">
              <button className="cs-link" onClick={() => setSpOpen(!spOpen)}>Specialist <ChevronIcon size={18} /></button>
              {spOpen && (
                <div className="dropdown-list">
                  {COMMON_SEARCHES.specialist.map((it) => (
                    <button key={it.label} className="dd-item" onClick={() => { setSpOpen(false); goSearch({ query: it.label, categoryId: 'common-sp', categoryLabel: it.label }); }}>{it.label}</button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="closeknit-banner">
            <div>
              <strong>CloseKnit — virtual-first care.</strong>{' '}
              See a provider from home, with Virtual Connect visits at no copay for many plans.
            </div>
            <button className="btn btn-light" onClick={() => goSearch({ query: 'CloseKnit', categoryId: '', categoryLabel: 'CloseKnit' })}>View More</button>
          </div>
          </div>
          {/* Ambient photo only — never a provider portrait. */}
          <figure className="hero-home-photo" aria-hidden="true">
            <img src="/images/doctor-smiling.jpg" alt="" width={760} height={507} loading="lazy" />
          </figure>
        </div>
      </section>

      <section className="section">
        <h2>Browse by category</h2>
        <div className="cat-grid">
          {BROWSE_CATEGORIES.map((c) => (
            <button key={c.id} className="cat-card" onClick={(e) => {
              if (c.mode === 'direct' && c.directMatch) goSearch({ query: '', categoryId: c.id, categoryLabel: c.title });
              else { lastTriggerRef.current = e.currentTarget; setCatModal(c.id); }
            }}>
              <span className="cat-title">{c.title}</span>
              <span className="cat-desc">{c.description}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="section">
        <h2>Virtual Care</h2>
        <div className="vc-grid">
          {[
            { t: 'CloseKnit Primary Care', d: 'Virtual-first primary care — checkups, ongoing care, and referrals from home.' },
            { t: 'CloseKnit Behavioral Health', d: 'Virtual therapy and psychiatry visits with licensed behavioral health providers.' },
            { t: 'CloseKnit Urgent Care', d: 'On-demand virtual urgent care, 24/7/365, no appointment needed.' },
          ].map((c) => (
            <div key={c.t} className="vc-card">
              <h3>{c.t}</h3>
              <p>{c.d}</p>
              <button className="btn btn-outline" onClick={() => goSearch({ query: 'CloseKnit', categoryId: '', categoryLabel: c.t })}>Find providers</button>
            </div>
          ))}
        </div>
      </section>

      <section className="section get-more">
        <h2>Get More Out of Your Experience</h2>
        <p>Log in to see providers in your network, save favorites, and get plan-specific cost information.</p>
        <button className="btn btn-primary" onClick={onLogin}>Log In / Register</button>
      </section>

      <section className="section">
        <h2>Helpful Links</h2>
        <div className="links-cols">
          <div>
            <h3>Cost</h3>
            <ul><li>Procedure and Treatment Cost FAQs</li></ul>
          </div>
          <div>
            <h3>Care</h3>
            <ul>
              <li>Where to go when you need care</li>
              <li>Appointment wait times</li>
              <li>Compare and research doctors and hospitals</li>
              <li>Why choose a Primary Care Provider (PCP)?</li>
              <li>Need immediate care? Know before you go!</li>
            </ul>
          </div>
          <div>
            <h3>Additional Information</h3>
            <ul>
              <li>Health Insurance Basics</li>
              <li>Traveling outside of the USA?</li>
              <li>Medicare Pharmacy Directory</li>
              <li>COVID-19 Information and Benefits</li>
              <li>Vaccine Providers and Coverage</li>
            </ul>
          </div>
        </div>
        <p className="links-note">Helpful-link destinations are not part of this clone; the links above are shown for layout fidelity.</p>
      </section>

      {locOpen && (
        <div className="modal-overlay" onClick={() => setLocOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Choose location">
            <button className="modal-close" onClick={() => setLocOpen(false)} aria-label="Close"><CloseIcon size={20} /></button>
            <h2>Location</h2>
            <label className="field-label" htmlFor="loc-search">Location search</label>
            <input id="loc-search" className="text-input" value={locQuery} placeholder="Enter a city or ZIP code"
              onChange={(e) => setLocQuery(e.target.value)} autoFocus aria-label="Location search" />
            <div className="field-label">Suggested Locations</div>
            <div className="loc-list">
              {locMatches.map((z) => (
                <button key={z} className={locDraft.zip === z ? 'loc-item active' : 'loc-item'}
                  onClick={() => setLocDraft({ zip: z, city: ZIP_CENTROIDS[z].city, geo: { lat: ZIP_CENTROIDS[z].lat, lng: ZIP_CENTROIDS[z].lng } })}>
                  {titleCase(ZIP_CENTROIDS[z].city)}, MD {z}
                </button>
              ))}
              {locMatches.length === 0 && <p className="empty-note">No matching location in this dataset (Howard County ZIPs only).</p>}
            </div>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setLocOpen(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={() => { navigate({ location: locDraft }, true); setLocOpen(false); }}>Apply</button>
            </div>
          </div>
        </div>
      )}

      {catModal && (
        <div className="modal-overlay" onClick={() => setCatModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Choose a category">
            <button className="modal-close" onClick={() => setCatModal(null)} aria-label="Close"><CloseIcon size={20} /></button>
            <h2>{BROWSE_CATEGORIES.find((c) => c.id === catModal)?.title}</h2>
            <div className="cat-list">
              {BROWSE_CATEGORIES.find((c) => c.id === catModal)?.items?.map((it) => (
                <button key={it.label} className="cat-item" onClick={() => {
                  setCatModal(null);
                  goSearch({ query: '', categoryId: `${catModal}:${it.label}`, categoryLabel: it.label });
                }}>{it.label}</button>
              ))}
            </div>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setCatModal(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
