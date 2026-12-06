// One provider result card, shared by the full-page guide and the docked
// assistant panel so a provider looks the same wherever the chat shows it.
// All data comes from the scored result — nothing is invented here.
// In chat the card drops the circled index badge, drops "Be the First to
// Review" (that stays on the profile/directory card), says "Your primary
// care doctor" in plain words instead of an unexplained PCP badge, and
// orders actions Call (primary) / Directions (secondary) / View profile
// (quiet link).
import type { ScoredProvider } from '../lib/data';
import { ENRICHMENTS, isPCP, isVirtual, primarySpecialty } from '../lib/data';
import { displayName, directionsUrl, telHref, titleCase } from '../lib/format';
import type { UiStrings } from '../lib/i18n';
import type { Navigate } from '../App';
import { enterDelayMs, reducedMotion } from '../lib/motion';
import { BuildingIcon, PersonIcon, StarIcon } from './icons';
import { useEffect, useState } from 'react';

export default function AssistantResultCard({ scored, index, speaking, highlighted, s, navigate, animateIn, animateIndex, firstSet }: {
  scored: ScoredProvider;
  index: number;
  speaking: boolean;
  /** A lookup highlighted this card (by NPI) — same calm treatment as
   * the card being read aloud. */
  highlighted?: boolean;
  s: UiStrings;
  navigate: Navigate;
  /** Enter transition (opacity 0 + translateY(12px) -> final, 280ms).
   * The delay staggers 0/60/120ms capped at three ONLY on the first
   * result set of the visit; every later set enters together. Under
   * reduced motion the delay collapses to 0 and the CSS durations
   * collapse to 0.01ms. Keys are the NPI alone (see callers), so a
   * refinement that keeps a provider never remounts its card. */
  animateIn?: boolean;
  animateIndex?: number;
  firstSet?: boolean;
}) {
  const [entered, setEntered] = useState(!animateIn);
  useEffect(() => {
    if (!animateIn) return;
    const delay = enterDelayMs(animateIndex ?? 0, firstSet ?? false, reducedMotion());
    const t = setTimeout(() => setEntered(true), delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const p = scored.provider;
  const e = ENRICHMENTS[p.npi];
  const ratingLabel = e?.rating
    ? `Rated ${e.rating.average.toFixed(1)} out of 5 from ${e.rating.count} ${e.rating.count === 1 ? 'rating' : 'ratings'}`
    : undefined;
  const cls = [
    'voice-card',
    speaking || highlighted ? 'speaking-now' : '',
    animateIn && !entered ? 'card-enter' : '',
  ].filter(Boolean).join(' ');
  return (
    <li className={cls}>
      <div className="voice-card-top">
        <span className="pc-mark voice-photo" aria-hidden="true">
          {p.type === 'INDIVIDUAL' ? <PersonIcon size={20} /> : <BuildingIcon size={20} />}
        </span>
        <div>
          <button className="pc-name voice-card-name" onClick={() => navigate({ view: 'profile', npi: p.npi })}>
            {displayName(p.name, p.type)}
          </button>
          <p className="pc-specialty">{titleCase(primarySpecialty(p))}</p>
          {isPCP(p) && <p className="pc-specialty">{s.yourPrimaryCare}</p>}
          <div className="pc-badges">
            {isVirtual(p) && <span className="badge badge-virtual">Virtual Provider</span>}
          </div>
        </div>
      </div>
      {e?.rating && (
        <p className="pc-rating-real" aria-label={ratingLabel}>
          <StarIcon size={18} />
          <span>{e.rating.average.toFixed(1)} · {e.rating.count} {e.rating.count === 1 ? 'rating' : 'ratings'}</span>
          <span className="provenance">(live capture Dec 4, 2026)</span>
        </p>
      )}
      <p className="pc-address">
        {titleCase(scored.nearest.address)}{scored.nearest.address2 ? ` ${titleCase(scored.nearest.address2)}` : ''}, {titleCase(scored.nearest.city)}, {scored.nearest.state} {scored.nearest.zip}
        {scored.distance !== null && <> · <span className="pc-distance">{s.milesAway(scored.distance)}</span></>}
      </p>
      {scored.nearest.phone && <p className="pc-phone"><a href={telHref(scored.nearest.phone)}>{scored.nearest.phone}</a></p>}
      {(p.accepting === 'accepting' || p.accepting === 'accepting in some locations') && (
        <p className="pc-accepting">{s.acceptingNew}</p>
      )}
      <div className="pc-actions">
        {scored.nearest.phone && <a className="btn btn-primary btn-sm" href={telHref(scored.nearest.phone)}>{s.call}</a>}
        <a className="btn btn-outline btn-sm" href={directionsUrl(scored.nearest.address, scored.nearest.city, scored.nearest.state, scored.nearest.zip)} target="_blank" rel="noreferrer">{s.directions}</a>
        <button className="inline-link view-profile-link" onClick={() => navigate({ view: 'profile', npi: p.npi })}>{s.viewProfile}</button>
      </div>
      <span className="visually-hidden">Result {index + 1}</span>
    </li>
  );
}
