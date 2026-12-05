import { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import type { ScoredProvider } from '../lib/data';
import { ZIP_CENTROIDS } from '../lib/data';
import { displayName, formatCount, titleCase } from '../lib/format';

// Default Leaflet marker icon assets are not bundled by Vite; use a div icon.
// 24px accent pin with a white number; the 44px transparent hit ring is
// the touch target, the visual pin stays small.
const pinIcon = (n: number) =>
  L.divIcon({
    className: 'map-pin',
    html: `<span class="pin-hit"><span class="pin-num">${n}</span></span>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });

function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length > 0) map.fitBounds(L.latLngBounds(points), { padding: [40, 40] });
  }, [map, points]);
  return null;
}

export default function MapView({ results, geo, onSelect }: {
  results: ScoredProvider[];
  geo: { lat: number; lng: number };
  onSelect: (npi: string) => void;
}) {
  const shown = results.slice(0, 500);
  const points: [number, number][] = [];
  const markers = shown
    .map((r, i) => {
      const c = ZIP_CENTROIDS[r.nearest.zip];
      if (!c) return null;
      points.push([c.lat, c.lng]);
      return { r, i, lat: c.lat, lng: c.lng };
    })
    .filter(Boolean) as { r: ScoredProvider; i: number; lat: number; lng: number }[];

  return (
    <div className="map-view">
      <p className="map-note">
        Showing {formatCount(shown.length)} of {formatCount(results.length)} Providers
        {results.length > 500 ? ' — only the first 500 are plotted on the map.' : '.'}
        {' '}Pins are placed at the provider’s ZIP-code area, not an exact address.
      </p>
      <p className="map-hint">Pinch or drag to explore the map — tap a pin to see that provider.</p>
      <div className="map-wrap">
        <MapContainer center={[geo.lat, geo.lng]} zoom={11} className="leaflet-map" scrollWheelZoom>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <FitBounds points={points} />
          {markers.map(({ r, i, lat, lng }) => (
            <Marker key={r.provider.npi + r.nearest.zip + r.nearest.address} position={[lat, lng]} icon={pinIcon(i + 1)}>
              <Popup>
                <strong>{displayName(r.provider.name, r.provider.type)}</strong>
                <br />
                {titleCase(r.nearest.address)}, {titleCase(r.nearest.city)}, {r.nearest.state} {r.nearest.zip}
                <br />
                <button className="inline-link" onClick={() => onSelect(r.provider.npi)}>View profile</button>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>
      <ul className="result-list map-list">
        {shown.slice(0, 10).map(({ provider, distance, nearest }) => (
          <li key={provider.npi + nearest.zip} className="map-list-row">
            <button className="inline-link" onClick={() => onSelect(provider.npi)}>
              {displayName(provider.name, provider.type)}
            </button>
            <span> — {titleCase(nearest.city)}, {nearest.state} {nearest.zip}
              {distance !== null && ` (est. ${distance.toFixed(1)} mi)`}</span>
          </li>
        ))}
        {shown.length > 10 && <li className="map-list-row">…and {formatCount(shown.length - 10)} more plotted on the map. Switch to List View to page through all results.</li>}
      </ul>
    </div>
  );
}
