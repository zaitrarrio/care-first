import { useMemo, useState } from 'react';
import type { Provider, SearchFilters } from '../lib/data';
import {
  BROWSE_CATEGORIES, COMMON_SEARCHES, DEFAULT_FILTERS, applyFilters,
  allSpecialties, allLanguages, allFacilityTypes, allMedicalGroups, allHospitalAffiliations,
} from '../lib/data';
import type { AppState, Navigate } from '../App';
import { titleCase, displayName, formatCount } from '../lib/format';
import { ChevronIcon } from './icons';
import ProviderCard from './ProviderCard';
import MapView from './MapView';

interface ResultsProps {
  providers: Provider[] | null;
  state: AppState;
  navigate: Navigate;
  onLogin: () => void;
}

function resolveMatcher(categoryId: string, categoryLabel: string) {
  if (!categoryId) return null;
  if (categoryId === 'common-bh') {
    return COMMON_SEARCHES.behavioralHealth.find((i) => i.label === categoryLabel)?.match ?? null;
  }
  if (categoryId === 'common-sp') {
    return COMMON_SEARCHES.specialist.find((i) => i.label === categoryLabel)?.match ?? null;
  }
  const [catId, ...rest] = categoryId.split(':');
  const cat = BROWSE_CATEGORIES.find((c) => c.id === catId);
  if (!cat) return null;
  if (rest.length === 0) return cat.directMatch ?? null;
  return cat.items?.find((i) => i.label === rest.join(':'))?.match ?? null;
}

const PAGE_SIZE = 10;
const DISTANCES = [5, 10, 25, 50, 100];

export default function Results({ providers, state, navigate, onLogin }: ResultsProps) {
  const [filters, setFilters] = useState<SearchFilters>({ ...DEFAULT_FILTERS, radius: state.radius, sort: state.sort });
  const [panelOpen, setPanelOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [distOpen, setDistOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const categoryMatch = useMemo(() => resolveMatcher(state.categoryId, state.categoryLabel), [state.categoryId, state.categoryLabel]);

  const { results, notices } = useMemo(() => {
    if (!providers) return { results: [], notices: [] as string[] };
    return applyFilters(providers, { ...filters, query: state.query, categoryMatch, radius: state.radius, sort: state.sort }, state.location.geo);
  }, [providers, filters, state.query, state.radius, state.sort, state.location.geo, categoryMatch]);

  const specialties = useMemo(() => (providers ? allSpecialties(providers) : []), [providers]);
  const languages = useMemo(() => (providers ? allLanguages(providers) : []), [providers]);
  const facilityTypes = useMemo(() => (providers ? allFacilityTypes(providers) : []), [providers]);
  const medGroups = useMemo(() => (providers ? allMedicalGroups(providers) : []), [providers]);
  const hospitals = useMemo(() => allHospitalAffiliations(), []);

  const totalPages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const page = Math.min(state.page, totalPages);
  const pageRows = results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const activeFilterCount =
    (filters.accepting ? 1 : 0) + (filters.gender ? 1 : 0) + (filters.pcpOnly ? 1 : 0) +
    (filters.telehealth ? 1 : 0) + (filters.language ? 1 : 0) + (filters.officeHours !== 'all' ? 1 : 0) +
    (filters.hospitalAffiliation ? 1 : 0) + (filters.medicalGroup ? 1 : 0) + (filters.providerName ? 1 : 0) +
    (filters.locationName ? 1 : 0) + (filters.boardCertified ? 1 : 0) + (filters.providerType ? 1 : 0) +
    (filters.disabilityAccess.length ? 1 : 0) + (filters.facilityType ? 1 : 0) +
    (filters.specialty.length ? 1 : 0) + (filters.peopleOrPlaces !== 'all' ? 1 : 0);

  const heading = state.categoryLabel || 'Providers';
  const locLabel = `${titleCase(state.location.city)}, MD — ${state.location.zip}`;

  function share() {
    navigator.clipboard?.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  function downloadCsv() {
    if (results.length >= 1000) return;
    const header = 'Name,NPI,Type,Specialty,Address,City,State,ZIP,Phone,Accepting new patients,Distance (mi)\n';
    const rows = results.map(({ provider, distance, nearest }) => {
      const esc = (v: string) => '"' + (v || '').replace(/"/g, '""') + '"';
      return [
        esc(displayName(provider.name, provider.type)), provider.npi, provider.type,
        esc(provider.specialties.join('; ')),
        esc(nearest.address + (nearest.address2 ? ' ' + nearest.address2 : '')),
        esc(nearest.city), nearest.state, nearest.zip, esc(nearest.phone),
        provider.accepting || '', distance === null ? '' : distance.toFixed(1),
      ].join(',');
    });
    const blob = new Blob([header + rows.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'provider-search-results.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const sortLabel = { best: 'Best Match', distance: 'Distance', az: 'A-Z', za: 'Z-A' }[state.sort];

  return (
    <main className="results-page" id="main">
      <div className="results-top">
        <button className="back-link" onClick={() => navigate({ view: 'home' })}><ChevronIcon direction="left" size={18} /> Home</button>
        <h1 tabIndex={-1}>{heading} near {locLabel}</h1>
        <p className="guest-line">
          Select a network or <button className="inline-link" onClick={onLogin}>Log in</button> to see in-network providers
        </p>
        <div className="results-actions">
          <button className="btn btn-outline" onClick={share}>{copied ? 'Link copied!' : 'Share search results'}</button>
          <div className="view-toggle">
            <button className={state.searchView === 'list' ? 'active' : ''} aria-pressed={state.searchView === 'list'} onClick={() => navigate({ searchView: 'list' })}>List view</button>
            <button className={state.searchView === 'map' ? 'active' : ''} aria-pressed={state.searchView === 'map'} onClick={() => navigate({ searchView: 'map' })}>Map view</button>
          </div>
        </div>
      </div>

      <div className="count-line">
        <strong>{formatCount(results.length)} Providers found</strong>
        <span className="count-sub">
          {results.length === 0 ? '0 providers' : `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, results.length)} of ${formatCount(results.length)} providers`}
        </span>
        {results.length < 1000 && results.length > 0 && (
          <button className="inline-link" onClick={downloadCsv}>Download Results (CSV)</button>
        )}
        {results.length >= 1000 && (
          <span className="count-note">Download and e-mail are available only for result sets under 1,000 providers.</span>
        )}
      </div>

      <div className="quick-filters">
        <button className="qf-btn" onClick={() => setPanelOpen(!panelOpen)}>
          All filters {activeFilterCount > 0 && `(${activeFilterCount})`}
        </button>
        <div className="dropdown-wrap">
          <button className="qf-btn" onClick={() => setSortOpen(!sortOpen)}>Sort by: {sortLabel} <ChevronIcon size={18} /></button>
          {sortOpen && (
            <div className="dropdown-list">
              {(['best', 'distance', 'az', 'za'] as const).map((s) => (
                <button key={s} className="dd-item" onClick={() => { navigate({ sort: s }); setSortOpen(false); }}>
                  {{ best: 'Best Match', distance: 'Distance', az: 'A-Z', za: 'Z-A' }[s]}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="dropdown-wrap">
          <button className="qf-btn" onClick={() => setDistOpen(!distOpen)}>
            Distance: {state.radius === null ? 'Any distance' : `${state.radius} miles`} <ChevronIcon size={18} />
          </button>
          {distOpen && (
            <div className="dropdown-list">
              {DISTANCES.map((d) => (
                <button key={d} className="dd-item" onClick={() => { navigate({ radius: d, page: 1 }); setDistOpen(false); }}>{d} miles</button>
              ))}
              <button className="dd-item" onClick={() => { navigate({ radius: null, page: 1 }); setDistOpen(false); }}>Any distance</button>
            </div>
          )}
        </div>
        <div className="dropdown-wrap">
          <button className="qf-btn" onClick={() => setFilters({ ...filters, peopleOrPlaces: filters.peopleOrPlaces === 'all' ? 'people' : filters.peopleOrPlaces === 'people' ? 'places' : 'all' })}>
            People or places: {filters.peopleOrPlaces === 'all' ? 'All' : filters.peopleOrPlaces === 'people' ? 'People' : 'Places'}
          </button>
        </div>
        <button className={filters.accepting ? 'qf-btn active' : 'qf-btn'} aria-pressed={filters.accepting} onClick={() => setFilters({ ...filters, accepting: !filters.accepting })}>
          Accepting new patients
        </button>
        <button className={filters.pcpOnly ? 'qf-btn active' : 'qf-btn'} aria-pressed={filters.pcpOnly} onClick={() => setFilters({ ...filters, pcpOnly: !filters.pcpOnly })}>
          Primary care provider
        </button>
        <select className="qf-select" value={filters.gender} onChange={(e) => setFilters({ ...filters, gender: e.target.value as '' | 'Female' | 'Male' })} aria-label="Provider Gender">
          <option value="">Provider Gender</option>
          <option value="Female">Female</option>
          <option value="Male">Male</option>
        </select>
      </div>

      {panelOpen && (
        <div className="filters-panel">
          <div className="fp-header">
            <h2>Filters</h2>
            <button className="inline-link" onClick={() => setFilters({ ...DEFAULT_FILTERS, radius: state.radius, sort: state.sort })}>Clear All</button>
            <button className="btn btn-primary" onClick={() => setPanelOpen(false)}>Apply Filters ({formatCount(results.length)})</button>
          </div>
          <div className="fp-grid">
            <fieldset>
              <legend>People or Places</legend>
              <label><input type="radio" name="pop" checked={filters.peopleOrPlaces === 'people'} onChange={() => setFilters({ ...filters, peopleOrPlaces: 'people' })} /> People</label>
              <label><input type="radio" name="pop" checked={filters.peopleOrPlaces === 'places'} onChange={() => setFilters({ ...filters, peopleOrPlaces: 'places' })} /> Places</label>
              <label><input type="radio" name="pop" checked={filters.peopleOrPlaces === 'all'} onChange={() => setFilters({ ...filters, peopleOrPlaces: 'all' })} /> All</label>
            </fieldset>
            <fieldset>
              <legend>Accepting new patients</legend>
              <label><input type="checkbox" checked={filters.accepting} onChange={(e) => setFilters({ ...filters, accepting: e.target.checked })} /> Accepting new patients</label>
            </fieldset>
            <fieldset>
              <legend>Medical Specialties</legend>
              <select multiple size={5} value={filters.specialty} onChange={(e) => setFilters({ ...filters, specialty: [...e.target.selectedOptions].map((o) => o.value) })}>
                {specialties.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
              </select>
            </fieldset>
            <fieldset>
              <legend>Provider Gender</legend>
              <label><input type="radio" name="g" checked={filters.gender === 'Female'} onChange={() => setFilters({ ...filters, gender: 'Female' })} /> Female</label>
              <label><input type="radio" name="g" checked={filters.gender === 'Male'} onChange={() => setFilters({ ...filters, gender: 'Male' })} /> Male</label>
              <label><input type="radio" name="g" checked={filters.gender === ''} onChange={() => setFilters({ ...filters, gender: '' })} /> Any</label>
            </fieldset>
            <fieldset>
              <legend>Primary care provider</legend>
              <label><input type="checkbox" checked={filters.pcpOnly} onChange={(e) => setFilters({ ...filters, pcpOnly: e.target.checked })} /> Primary care providers only</label>
            </fieldset>
            <fieldset>
              <legend>Telehealth</legend>
              <label><input type="checkbox" checked={filters.telehealth} onChange={(e) => setFilters({ ...filters, telehealth: e.target.checked })} /> Offers telehealth</label>
              <p className="fp-note">Not available in this dataset — see the notice above the results if applied.</p>
            </fieldset>
            <fieldset>
              <legend>Language</legend>
              <select value={filters.language} onChange={(e) => setFilters({ ...filters, language: e.target.value })}>
                <option value="">Any language</option>
                {languages.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </fieldset>
            <fieldset>
              <legend>Office Hours</legend>
              <label><input type="radio" name="oh" checked={filters.officeHours === 'all'} onChange={() => setFilters({ ...filters, officeHours: 'all' })} /> All</label>
              <label><input type="radio" name="oh" checked={filters.officeHours === 'evening'} onChange={() => setFilters({ ...filters, officeHours: 'evening' })} /> Weekday Evening Hours</label>
              <label><input type="radio" name="oh" checked={filters.officeHours === 'weekend'} onChange={() => setFilters({ ...filters, officeHours: 'weekend' })} /> Weekend Hours</label>
              <p className="fp-note">Not available in this dataset.</p>
            </fieldset>
            <fieldset>
              <legend>Hospital Affiliation</legend>
              <select value={filters.hospitalAffiliation} onChange={(e) => setFilters({ ...filters, hospitalAffiliation: e.target.value })}>
                <option value="">Any hospital</option>
                {hospitals.map((h) => <option key={h} value={h}>{titleCase(h)}</option>)}
              </select>
              <p className="fp-note">Only affiliations captured in the live-directory enrichment are listed.</p>
            </fieldset>
            <fieldset>
              <legend>Medical Group</legend>
              <select value={filters.medicalGroup} onChange={(e) => setFilters({ ...filters, medicalGroup: e.target.value })}>
                <option value="">Any group</option>
                {medGroups.map((g) => <option key={g} value={g}>{titleCase(g)}</option>)}
              </select>
            </fieldset>
            <fieldset>
              <legend>Provider Name</legend>
              <input className="text-input" value={filters.providerName} placeholder="Provider name" aria-label="Provider name" onChange={(e) => setFilters({ ...filters, providerName: e.target.value })} />
            </fieldset>
            <fieldset>
              <legend>Location Name</legend>
              <input className="text-input" value={filters.locationName} placeholder="Facility or location name" aria-label="Facility or location name" onChange={(e) => setFilters({ ...filters, locationName: e.target.value })} />
            </fieldset>
            <fieldset>
              <legend>Board Certification</legend>
              <label><input type="radio" name="bc" checked={!filters.boardCertified} onChange={() => setFilters({ ...filters, boardCertified: false })} /> All</label>
              <label><input type="radio" name="bc" checked={filters.boardCertified} onChange={() => setFilters({ ...filters, boardCertified: true })} /> Board Certified</label>
              <p className="fp-note">Not available in this dataset.</p>
            </fieldset>
            <fieldset>
              <legend>Provider Type</legend>
              <select value={filters.providerType} onChange={(e) => setFilters({ ...filters, providerType: e.target.value as '' | 'INDIVIDUAL' | 'GROUP' | 'FACILITY' })}>
                <option value="">Any type</option>
                <option value="INDIVIDUAL">Individual</option>
                <option value="GROUP">Group</option>
                <option value="FACILITY">Facility</option>
              </select>
            </fieldset>
            <fieldset>
              <legend>Disability Access</legend>
              {['ADA External Building', 'ADA Interior Building', 'ADA Exam Room', 'ADA Exam Table'].map((d) => (
                <label key={d}><input type="checkbox" checked={filters.disabilityAccess.includes(d)}
                  onChange={(e) => setFilters({ ...filters, disabilityAccess: e.target.checked ? [...filters.disabilityAccess, d] : filters.disabilityAccess.filter((x) => x !== d) })} /> {d}</label>
              ))}
              <p className="fp-note">Not available in this dataset.</p>
            </fieldset>
            <fieldset>
              <legend>Facility Type</legend>
              <select value={filters.facilityType} onChange={(e) => setFilters({ ...filters, facilityType: e.target.value })}>
                <option value="">Any facility type</option>
                {facilityTypes.map((f) => <option key={f} value={f}>{titleCase(f)}</option>)}
              </select>
            </fieldset>
          </div>
          <div className="fp-footer">
            <button className="btn btn-primary" onClick={() => setPanelOpen(false)}>Apply Filters ({formatCount(results.length)})</button>
          </div>
        </div>
      )}

      {notices.map((n, i) => (
        <div key={i} className="data-notice" role="status">{n}</div>
      ))}

      {!providers && <p className="loading">Loading providers…</p>}

      {providers && state.searchView === 'map' && (
        <MapView results={results} geo={state.location.geo} onSelect={(npi) => navigate({ view: 'profile', npi })} />
      )}

      {providers && state.searchView === 'list' && (
        <>
          {results.length === 0 ? (
            <div className="empty-results">
              <h2>0 providers found</h2>
              <p>No providers in this dataset match your search within {state.radius === null ? 'any distance' : `${state.radius} miles`} of {locLabel}. This dataset covers CareFirst QHP individual-market providers in Howard County ZIP codes only — try widening the distance, clearing filters, or choosing a different category.</p>
              <button className="btn btn-secondary" onClick={() => { setFilters({ ...DEFAULT_FILTERS, radius: state.radius, sort: state.sort }); navigate({ radius: null, page: 1 }); }}>Clear filters &amp; search any distance</button>
            </div>
          ) : (
            <ul className="result-list">
              {pageRows.map(({ provider, distance, nearest }) => (
                <ProviderCard key={provider.npi + nearest.zip + nearest.address} provider={provider} distance={distance} nearest={nearest}
                  onOpen={() => navigate({ view: 'profile', npi: provider.npi })} />
              ))}
            </ul>
          )}
          {results.length > 0 && (
            <div className="pagination">
              <button disabled={page <= 1} onClick={() => navigate({ page: page - 1 })}><ChevronIcon direction="left" size={18} /> Previous</button>
              <label>Page
                <select value={page} onChange={(e) => navigate({ page: Number(e.target.value) })}>
                  {Array.from({ length: totalPages }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                </select>
                of {totalPages}
              </label>
              <button disabled={page >= totalPages} onClick={() => navigate({ page: page + 1 })}>Next <ChevronIcon direction="right" size={18} /></button>
              <button className="back-top" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>Back to top <ChevronIcon direction="up" size={18} /></button>
            </div>
          )}
        </>
      )}
    </main>
  );
}
