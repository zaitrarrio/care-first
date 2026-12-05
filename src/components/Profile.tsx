import { useState } from 'react';
import type { Provider } from '../lib/data';
import { ENRICHMENTS, isPCP, isVirtual, primarySpecialty, DATA_LAST_UPDATED } from '../lib/data';
import type { AppState, Navigate } from '../App';
import { titleCase, displayName, telHref, directionsUrl } from '../lib/format';
import { displayGender, acceptingLabel } from '../lib/profileFacts';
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
  // Omit-if-unknown: a field the dataset does not know is left out of the
  // page entirely — never printed as "Not Available", never invented.
  // Gender "Other" is how the feed marks organisations, not a real value.
  const gender = displayGender(provider.gender);
  const accepting = acceptingLabel(provider.accepting);
  const officeLanguages = e?.officeLanguages?.length ? e.officeLanguages : provider.languages;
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
          {officeLanguages.length > 0 && (
            <><dt>Office Languages</dt><dd>{officeLanguages.join(', ')}</dd></>
          )}
          {accepting !== null && (
            <><dt>Accepting New Patients</dt><dd>{accepting}</dd></>
          )}
          {virtual && (
            <><dt>Telehealth</dt><dd>Yes</dd></>
          )}
          <dt>Provider Type</dt><dd>{titleCase(provider.type)}</dd>
          {gender !== null && (
            <><dt>Gender</dt><dd>{gender}</dd></>
          )}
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

      {(e?.medicalGroup || e?.admittingPrivileges?.length) && (
        <Accordion title="Affiliations & Privileges">
          <dl className="kv">
            {e?.medicalGroup && (
              <><dt>Medical Group</dt><dd>{titleCase(e.medicalGroup)}</dd></>
            )}
            {e?.admittingPrivileges?.length ? (
              <><dt>Admitting Privileges</dt><dd>{e.admittingPrivileges.map(titleCase).join(', ')}</dd></>
            ) : null}
          </dl>
          {e?.admittingPrivileges && <p className="provenance-line">Affiliation details from live capture Dec 4, 2026.</p>}
        </Accordion>
      )}

      {(e?.education?.length || e?.educationCompleted) && (
        <Accordion title="Credentials">
          {e?.education ? (
            <ul className="plain-list">
              {e.education.map((ed, i) => (
                <li key={i}>{ed.type}: {ed.school} — {ed.year}</li>
              ))}
            </ul>
          ) : null}
          {e?.educationCompleted && <p>Completed Education in {e.educationCompleted} <span className="provenance">(live capture Dec 4, 2026)</span></p>}
        </Accordion>
      )}

      {e?.awards && (
        <Accordion title="Awards & Recognitions">
          <p>{e.awards} Award <span className="provenance">(live capture Dec 4, 2026)</span></p>
        </Accordion>
      )}

      {e?.rating && (
        <Accordion title="Ratings & Reviews" defaultOpen>
          <p><strong>{e.rating.recommendPercent}% recommend</strong> · {e.rating.average.toFixed(1)} average · {e.rating.count} {e.rating.count === 1 ? 'rating' : 'ratings'}</p>
          <p className="provenance-line">Rating details from live capture Dec 4, 2026. Ratings are not included in the QHP dataset.</p>
          <button className="btn btn-outline" disabled title="Reviews are not collected in this clone">Review this provider</button>{' '}
          <button className="btn btn-outline" disabled title="Reviews are not collected in this clone">See Rating Breakdown</button>
        </Accordion>
      )}

      {(gender !== null || provider.languages.length > 0) && (
        <Accordion title="More About This Provider">
          <dl className="kv">
            {gender !== null && (
              <><dt>Gender</dt><dd>{gender}</dd></>
            )}
            {provider.languages.length > 0 && (
              <><dt>Languages</dt><dd>{provider.languages.join(', ')}</dd></>
            )}
          </dl>
        </Accordion>
      )}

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
