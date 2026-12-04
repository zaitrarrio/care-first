// Fetch ZIP centroids from zippopotam.us (public, free) for the 18 Howard-County ZIPs.
// Run once; output committed as src/data/zip-centroids.json.
// Falls back to hardcoded known centroids if the API is unreachable.
import { writeFileSync } from 'node:fs';

const ZIPS = ['20723','20759','20777','20794','21029','21036','21042','21043','21044','21045','21046','21075','21104','21163','21737','21738','21784','21797'];
// Known centroids (from the Dec 4 live capture / zippopotam) used as fallback.
const FALLBACK = {
  '21044': { lat: 39.214717, lng: -76.855986, city: 'Columbia' },
  '21045': { lat: 39.187443, lng: -76.819811, city: 'Columbia' },
};
const out = {};
for (const zip of ZIPS) {
  try {
    const r = await fetch(`https://api.zippopotam.us/us/${zip}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const p = j.places[0];
    out[zip] = { lat: parseFloat(p.latitude), lng: parseFloat(p.longitude), city: p['place name'] };
    console.log(zip, 'ok', out[zip]);
  } catch (e) {
    console.log(zip, 'FAILED, using fallback:', e.message);
    if (FALLBACK[zip]) out[zip] = FALLBACK[zip];
    else throw new Error(`No centroid for ${zip} and no fallback`);
  }
}
writeFileSync(new URL('../src/data/zip-centroids.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log('wrote zip-centroids.json');
