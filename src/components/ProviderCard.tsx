import type { Location, Provider } from '../lib/data';
import { ENRICHMENTS, isPCP, isVirtual, primarySpecialty } from '../lib/data';
import { titleCase, displayName, telHref, directionsUrl } from '../lib/format';
import { BuildingIcon, PersonIcon, StarIcon } from './icons';

interface CardProps {
  provider: Provider;
  distance: number | null;
  nearest: Location;
  onOpen: () => void;
}

export default function ProviderCard({ provider, distance, nearest, onOpen }: CardProps) {
  const enrichment = ENRICHMENTS[provider.npi];
  const name = displayName(provider.name, provider.type);
  const specialty = titleCase(primarySpecialty(provider));
  const addr = `${titleCase(nearest.address)}${nearest.address2 ? ' ' + titleCase(nearest.address2) : ''}, ${titleCase(nearest.city)}, ${nearest.state} ${nearest.zip}`;
  return (
    <li className="provider-card">
      <div className="pc-mark" aria-hidden="true">
        {provider.type === 'INDIVIDUAL' ? <PersonIcon size={20} /> : <BuildingIcon size={20} />}
      </div>
      <div className="pc-body">
        <button className="pc-name" onClick={onOpen}>{name}</button>
        <div className="pc-badges">
          {isPCP(provider) && <span className="badge badge-pcp">PCP</span>}
          {isVirtual(provider) && <span className="badge badge-virtual">Virtual Provider</span>}
        </div>
        <div className="pc-rating">Be the First to Review</div>
        {specialty ? <div className="pc-specialty">Specialty: {specialty}</div> : null}
        {enrichment?.rating && (
          <div className="pc-rating-real" aria-label={`Rated ${enrichment.rating.average.toFixed(1)} out of 5 from ${enrichment.rating.count} ${enrichment.rating.count === 1 ? 'rating' : 'ratings'}`}>
            <StarIcon size={18} />
            <span>{enrichment.rating.average.toFixed(1)} · {enrichment.rating.count} {enrichment.rating.count === 1 ? 'rating' : 'ratings'} · {enrichment.rating.recommendPercent}% recommend</span>
            <span className="provenance"> (live capture Dec 4, 2026)</span>
          </div>
        )}
        <div className="pc-address">
          {addr}
          {distance !== null && <span className="pc-distance"> (est. {distance.toFixed(1)} miles away)</span>}
        </div>
        {nearest.phone && (
          <div className="pc-phone"><a href={telHref(nearest.phone)}>{nearest.phone}</a></div>
        )}
        {provider.accepting === 'accepting' && <div className="pc-accepting">Accepting New Patients</div>}
        <div className="pc-actions">
          <a className="btn btn-outline btn-sm" href={directionsUrl(nearest.address, nearest.city, nearest.state, nearest.zip)} target="_blank" rel="noreferrer">Directions</a>
          {nearest.phone && <a className="btn btn-primary btn-sm" href={telHref(nearest.phone)}>Call</a>}
        </div>
      </div>
    </li>
  );
}
