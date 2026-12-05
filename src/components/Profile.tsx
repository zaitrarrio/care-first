import { useState } from 'react';
import type { Provider } from '../lib/data';
import { ENRICHMENTS, isPCP, isVirtual, primarySpecialty, DATA_LAST_UPDATED } from '../lib/data';
import type { AppState, Navigate } from '../App';
import { titleCase, displayName, telHref, directionsUrl } from '../lib/format';
import { ChevronIcon, StarIcon } from './icons';

function Accordion({ title, children, defaultOpen = false }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="accordion">
      <button className="acc-header" onClick={() => setOpen(!open)} aria-expanded={open}>
        {title} <span className="caret"><ChevronIcon direction={open ? 'up' : 'down'} size={18} /></span>
      </button>
      {open && <div className="acc-body">{children}</div>}
    </section>
  );
}

export default function Profile({ providers, state, navigate }: {
  providers: Provider[] | null;
  state: AppState;
  navigate: Navigate;
}) {
  const [copied, setCopied] = useState(false);
  const provider: Provider | undefined = providers?.find((p) => p.npi === state.npi);
  const e = state.npi ? ENRICHMENTS[state.npi] : undefined;

  if (!providers) return <main className="profile-page" id="main"><p className="loading">Loading providers…</p></main>;
  if (!provider) {
    return (
      <main className="profile-page" id="main">
        <button className="back-link" onClick={() => navigate({ view: 'home' })}><ChevronIcon direction="left" size={18} /> Back to search</button>
        <h1 tabIndex={-1}>Provider not found</h1>
        <p>No provider with NPI {state.npi} exists in this dataset (Howard County QHP providers only).</p>
      </main>
    );
  }

  const name = displayName(provider.name, provider.type);
  const specialty = titleCase(primarySpecialty(provider));
  const virtual = isVirtual(provider);
  const allLocations = [
    ...provider.locations.map((l) => ({ ...l, name: l.facilityType || '', source: 'dataset' as const, virtualOnly: false })),
    ...(e?.extraLocations ?? []).map((l) => ({
      address: l.address, address2: l.address2, city: l.city, state: l.state, zip: l.zip,
      phone: l.phone, specialty: primarySpecialty(provider), facilityType: l.name,
      accepting: provider.accepting, name: l.name, source: 'live capture' as const, virtualOnly: !!l.virtualOnly,
    })),
  ];
  const showAllPlans = 10;
  const planLabel = (i: number) => `CareFirst QHP plan (HIOS plan ${i + 1} of ${provider.planCount})`;

  function share() {
    navigator.clipboard?.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <main className="profile-page" id="main">
      <button className="back-link" onClick={() => navigate({ view: 'results' })}><ChevronIcon direction="left" size={18} /> Back to search results</button>
      <div className="profile-head">
        <div>
          <h1 tabIndex={-1}>{name}</h1>
          <p className="profile-specialty">{specialty}</p>
          <div className="pc-badges">
            {isPCP(provider) && <span className="badge badge-pcp">PCP</span>}
            {virtual && <span className="badge badge-virtual">Virtual Provider</span>}
          </div>
          {e?.rating ? (
            <p className="pc-rating-real" aria-label={`Rated ${e.rating.average.toFixed(1)} out of 5 from ${e.rating.count} ${e.rating.count === 1 ? 'rating' : 'ratings'}`}>
              <StarIcon size={18} />
              <span>{e.rating.average.toFixed(1)} · {e.rating.count} {e.rating.count === 1 ? 'rating' : 'ratings'} · {e.rating.recommendPercent}% recommend</span>
              <span className="provenance"> (live capture Dec 4, 2026)</span>
            </p>
          ) : (
            <p className="pc-rating">Be the First to Review</p>
          )}
        </div>
        <div className="profile-actions">
          <button className="btn btn-outline" onClick={() => window.print()}>Print</button>
          <button className="btn btn-outline" onClick={share}>{copied ? 'Link Copied!' : 'Share'}</button>
        </div>
      </div>

      {(e?.virtualOnly || virtual) && (
        <div className="virtual-notice">
          This provider offers virtual visits. Virtual care is available from home — check with the
          provider’s office for scheduling and plan coverage.
        </div>
      )}
      {e?.sourceNote && <p className="provenance-line">{e.sourceNote}</p>}

      <Accordion title="Provider Highlights" defaultOpen>
        <dl className="kv">
          <dt>Languages Spoken by Provider</dt><dd>Not Available</dd>
          <dt>Office Languages</dt><dd>{e?.officeLanguages?.join(', ') || (provider.languages.length ? provider.languages.join(', ') : 'Not Available')}</dd>
          <dt>Accepting New Patients</dt><dd>{provider.accepting === 'accepting' ? 'Yes' : provider.accepting === 'accepting in some locations' ? 'Yes, at some locations' : provider.accepting === 'not accepting' ? 'No' : 'Not Available'}</dd>
          <dt>Telehealth</dt><dd>{virtual ? 'Yes' : 'Not Available in this dataset'}</dd>
          <dt>Provider Type</dt><dd>{titleCase(provider.type)}</dd>
          <dt>Gender</dt><dd>{provider.gender || 'Not Available'}</dd>
        </dl>
      </Accordion>

      <Accordion title="Specialties & Expertise">
        <ul className="plain-list">
          {provider.specialties.map((s) => <li key={s}>{titleCase(s)}</li>)}
        </ul>
      </Accordion>

      <Accordion title="Locations & Hours" defaultOpen>
        {allLocations.map((loc, i) => (
          <div key={i} className="loc-block">
            <h3>{loc.name ? titleCase(loc.name) : titleCase(loc.city)}</h3>
            <p>
              {titleCase(loc.address)}{loc.address2 ? ' ' + titleCase(loc.address2) : ''}<br />
              {`${titleCase(loc.city)}, ${loc.state} ${loc.zip}`}<br />
              {loc.phone && <a href={telHref(loc.phone)}>{loc.phone}</a>}
              {loc.source === 'live capture' && <span className="provenance"> — from live capture Dec 4, 2026</span>}
              {loc.virtualOnly && <span className="badge badge-virtual"> Virtual only</span>}
            </p>
            <p>
              <a className="btn btn-outline btn-sm" href={directionsUrl(loc.address, loc.city, loc.state, loc.zip)} target="_blank" rel="noreferrer">Directions</a>{' '}
              {loc.phone && <a className="btn btn-primary btn-sm" href={telHref(loc.phone)}>Call</a>}
            </p>
            <details className="ada">
              <summary>ADA Building Access</summary>
              <p>External Building: No/Unknown</p>
              <p>Interior Building: No/Unknown</p>
              <p className="fp-note">Accessibility details are not included in this dataset.</p>
            </details>
          </div>
        ))}
        {e?.locationCountNote && <p className="fp-note">{e.locationCountNote}</p>}
        <p className="fp-note">Office hours are not included in this dataset.</p>
      </Accordion>

      <Accordion title="Affiliations & Privileges">
        <dl className="kv">
          <dt>Medical Group</dt><dd>{e?.medicalGroup ? titleCase(e.medicalGroup) : 'Not Available'}</dd>
          <dt>Admitting Privileges</dt><dd>{e?.admittingPrivileges?.length ? e.admittingPrivileges.map(titleCase).join(', ') : 'Not Available'}</dd>
        </dl>
        {e?.admittingPrivileges && <p className="provenance-line">Affiliation details from live capture Dec 4, 2026.</p>}
      </Accordion>

      <Accordion title="Credentials">
        {e?.education ? (
          <ul className="plain-list">
            {e.education.map((ed, i) => (
              <li key={i}>{ed.type}: {ed.school} — {ed.year}</li>
            ))}
          </ul>
        ) : (
          <p>Credentials information is not available for this provider.</p>
        )}
        {e?.educationCompleted && <p>Completed Education in {e.educationCompleted} <span className="provenance">(live capture Dec 4, 2026)</span></p>}
      </Accordion>

      <Accordion title="Awards & Recognitions">
        {e?.awards ? (
          <p>{e.awards} Award <span className="provenance">(live capture Dec 4, 2026)</span></p>
        ) : (
          <p>Awards information is not available for this provider.</p>
        )}
      </Accordion>

      {e?.rating && (
        <Accordion title="Ratings & Reviews" defaultOpen>
          <p><strong>{e.rating.recommendPercent}% recommend</strong> · {e.rating.average.toFixed(1)} average · {e.rating.count} {e.rating.count === 1 ? 'rating' : 'ratings'}</p>
          <p className="provenance-line">Rating details from live capture Dec 4, 2026. Ratings are not included in the QHP dataset.</p>
          <button className="btn btn-outline" disabled title="Reviews are not collected in this clone">Review this provider</button>{' '}
          <button className="btn btn-outline" disabled title="Reviews are not collected in this clone">See Rating Breakdown</button>
        </Accordion>
      )}

      <Accordion title="More About This Provider">
        <dl className="kv">
          <dt>Gender</dt><dd>{provider.gender || 'Not Available'}</dd>
          <dt>Languages</dt><dd>{provider.languages.length ? provider.languages.join(', ') : 'Not Available'}</dd>
          <dt>Cultural Competency</dt><dd>Not Available</dd>
        </dl>
      </Accordion>

      <Accordion title="Plans Accepted" defaultOpen>
        <p>
          This provider appears in <strong>{provider.planCount} CareFirst QHP plan{provider.planCount === 1 ? '' : 's'}</strong>
          {provider.planYears.length ? ` (plan years ${provider.planYears.join(', ')})` : ''} in this dataset.
          Individual HIOS plan IDs are not shown; plan names are listed generically.
        </p>
        <ul className="plain-list">
          {Array.from({ length: Math.min(showAllPlans, provider.planCount) }, (_, i) => (
            <li key={i}>{planLabel(i)}</li>
          ))}
        </ul>
        {provider.planCount > showAllPlans && <p>+{provider.planCount - showAllPlans} more plans</p>}
        <p className="guest-line">
          As a guest, in-network status is not shown. Sign in to see whether this provider is
          in-network for your specific plan.
        </p>
      </Accordion>

      <p className="profile-meta">NPI {provider.npi} · Provider data last updated {DATA_LAST_UPDATED} · Unofficial clone — not affiliated with CareFirst or Zelis.</p>
    </main>
  );
}
