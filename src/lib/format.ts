// Display formatting helpers. Original ALL-CAPS source strings are kept in the
// data; Title Case is applied only at render time so nothing is lost.

const SMALL = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'for', 'at', 'in', 'on', 'to', 'by', 'with']);

export function titleCase(s: string): string {
  if (!s) return s;
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((word, i) => {
      // Keep hyphenated parts title-cased too.
      return word
        .split('-')
        .map((part) => {
          if (part.length === 0) return part;
          if (i > 0 && SMALL.has(part)) return part;
          // Mc / Mac / O' prefixes
          if (/^mc[a-z]/.test(part)) return 'Mc' + part[2].toUpperCase() + part.slice(3);
          if (/^o'[a-z]/.test(part)) return "O'" + part[2].toUpperCase() + part.slice(3);
          if (/^[a-z]\d/.test(part)) return part.toUpperCase(); // e.g. suite codes
          return part.charAt(0).toUpperCase() + part.slice(1);
        })
        .join('-');
    })
    .join(' ')
    .replace(/\bMd\b/g, 'MD')
    .replace(/\bVa\b/g, 'VA')
    .replace(/\bDc\b/g, 'DC')
    .replace(/\bUsa\b/g, 'USA')
    .replace(/\bLlc\b/g, 'LLC')
    .replace(/\bInc\b/g, 'Inc.')
    .replace(/\bSte\b/g, 'Ste')
    .replace(/\bPkwy\b/g, 'Pkwy')
    .replace(/\bBlvd\b/g, 'Blvd');
}

export function titleCaseName(raw: string): string {
  // Provider names are stored "LAST FIRST MIDDLE" or org names. Display as
  // Title Case; credentials (MD, DO, NP, etc.) are kept uppercase when they
  // appear as a trailing token in the raw name.
  const parts = raw.trim().split(/\s+/);
  const creds = new Set(['MD', 'DO', 'DDS', 'DMD', 'OD', 'DPM', 'PHD', 'EDD', 'PSYD', 'DPT', 'OT', 'PA', 'NP', 'CRNA', 'CNM', 'LCSW', 'LPC', 'LCPC', 'RD', 'FNP', 'ACNP', 'ENP', 'WHNP', 'AGPCNP', 'DNP', 'MSN', 'RN', 'PT', 'OTR', 'SLP', 'AUD', 'FACP', 'FAAP', 'FACS', 'II', 'III', 'IV', 'JR', 'SR']);
  const out: string[] = [];
  for (const p of parts) {
    if (creds.has(p.toUpperCase().replace(/[^A-Z]/g, '')) && /^[A-Z.]+$/.test(p)) {
      out.push(p.toUpperCase());
    } else {
      out.push(titleCase(p));
    }
  }
  return out.join(' ');
}

/** Display name for an INDIVIDUAL: "First Last, Credentials" from "LAST FIRST ..." */
export function displayName(raw: string, type: string): string {
  if (type !== 'INDIVIDUAL') return titleCaseName(raw);
  const parts = raw.trim().split(/\s+/);
  if (parts.length < 2) return titleCaseName(raw);
  const creds: string[] = [];
  const nameParts = [...parts];
  while (nameParts.length > 1 && /^[A-Z.]{1,5}$/.test(nameParts[nameParts.length - 1])) {
    creds.unshift(nameParts.pop()!);
  }
  const last = nameParts.shift()!;
  const first = nameParts.join(' ');
  const base = first ? `${titleCase(first)} ${titleCase(last)}` : titleCase(last);
  return creds.length ? `${base}, ${creds.join(' ')}` : base;
}

/** Append a sentence-ending period unless the text already ends with one.
 * Provider names often end in a period already ("Maryland Sleep Doc
 * Inc."), so "Opening the profile for X." must not become "X..". */
export function endSentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

export function formatPhone(raw: string): string {
  return raw || '';
}

export function telHref(raw: string): string {
  return 'tel:' + raw.replace(/[^0-9+]/g, '');
}

export function directionsUrl(address: string, city: string, state: string, zip: string): string {
  const q = encodeURIComponent([address, city, state, zip].filter(Boolean).join(', '));
  return `https://www.google.com/maps/dir/?api=1&destination=${q}`;
}

export function haversineMiles(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 3958.8;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function initials(name: string): string {
  const parts = name.replace(/[^A-Za-z\s]/g, '').split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}
