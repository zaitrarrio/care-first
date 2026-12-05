// One provider result card, shared by the full-page guide and the docked
// assistant panel so a provider looks the same wherever the chat shows it.
// All data comes from the scored result — nothing is invented here.
import type { ScoredProvider } from '../lib/data';
import { ENRICHMENTS, isPCP, isVirtual, primarySpecialty } from '../lib/data';
import { displayName, directionsUrl, telHref, titleCase } from '../lib/format';
import type { UiStrings } from '../lib/i18n';
import type { Navigate } from '../App';

export default function AssistantResultCard({ scored, index, speaking, s, navigate }: {
  scored: ScoredProvider;
  index: number;
  speaking: boolean;
  s: UiStrings;
  navigate: Navigate;
}) {
  const p = scored.provider;
  const e = ENRICHMENTS[p.npi];
  return (
    <li className={speaking ? 'voice-card speaking-now' : 'voice-card'}>
      <div className="voice-card-top">
        <span className="pc-photo voice-photo" aria-hidden="true">
          {displayName(p.name, p.type).split(' ').map((w) => w[0]).slice(0, 2).join('')}
        </span>
        <div>
          <button className="pc-name voice-card-name" onClick={() => navigate({ view: 'profile', npi: p.npi })}>
            {displayName(p.name, p.type)}
          </button>
          <p className="pc-specialty">{titleCase(primarySpecialty(p))}</p>
          <div className="pc-badges">
            {isPCP(p) && <span className="badge badge-pcp">PCP</span>}
            {isVirtual(p) && <span className="badge badge-virtual">Virtual Provider</span>}
          </div>
        </div>
      </div>
      {e?.rating ? (
        <p className="pc-rating-real">★ {e.rating.average.toFixed(1)} · {e.rating.count} Rating <span className="provenance">(live capture Dec 4, 2026)</span></p>
      ) : (
        <p className="pc-rating">{s.beFirstReview}</p>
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
        <a className="btn btn-outline btn-sm" href={directionsUrl(scored.nearest.address, scored.nearest.city, scored.nearest.state, scored.nearest.zip)} target="_blank" rel="noreferrer">{s.directions}</a>
        {scored.nearest.phone && <a className="btn btn-primary btn-sm" href={telHref(scored.nearest.phone)}>{s.call}</a>}
        <button className="btn btn-secondary btn-sm" onClick={() => navigate({ view: 'profile', npi: p.npi })}>{s.viewProfile}</button>
      </div>
      <span className="voice-card-index" aria-hidden="true">{index + 1}</span>
    </li>
  );
}
