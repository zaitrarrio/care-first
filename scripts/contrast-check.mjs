// Contrast verification for the 2026-12-05 design tokens (WCAG ratios).
// Run: node scripts/contrast-check.mjs — exits non-zero on any failure.
function lum(hex) {
  const c = hex.replace('#', '');
  const f = (i) => {
    const v = parseInt(c.substr(i, 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(0) + 0.7152 * f(2) + 0.0722 * f(4);
}
function ratio(a, b) {
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const checks = [
  // [foreground, background, minimum, what]
  ['#5B6B7F', '#FAF8F5', 4.5, 'muted on page'],
  ['#5B6B7F', '#FFFFFF', 4.5, 'muted on white'],
  ['#33475C', '#FAF8F5', 4.5, 'text on page'],
  ['#33475C', '#FFFFFF', 4.5, 'text on white'],
  ['#1B2A3A', '#FAF8F5', 4.5, 'ink on page'],
  ['#FFFFFF', '#2563A8', 4.5, 'white on accent (primary buttons)'],
  ['#1D4E86', '#FFFFFF', 4.5, 'accent-dark text on white (links)'],
  ['#1D4E86', '#FAF8F5', 4.5, 'accent-dark text on page'],
  ['#2563A8', '#FFFFFF', 4.5, 'accent text on white'],
  ['#3D5A75', '#FFFFFF', 4.5, 'placeholder on white'],
  ['#276A45', '#E7F3EC', 4.5, 'success green on its soft background'],
  ['#276A45', '#FFFFFF', 4.5, 'success green on white'],
  ['#FFFFFF', '#5B6B7F', 4.5, 'white on muted (disabled buttons)'],
  ['#1F63AD', '#FFFFFF', 3, 'focus ring on white (non-text)'],
  ['#4A7FB8', '#FFFFFF', 3, 'input border on white (non-text)'],
];
let failed = 0;
for (const [fg, bg, min, what] of checks) {
  const r = ratio(fg, bg);
  const ok = r >= min;
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${fg} on ${bg} = ${r.toFixed(2)}:1 (min ${min}:1) — ${what}`);
}
console.log(failed ? `\n${failed} FAILED` : '\nAll contrast checks pass');
process.exit(failed ? 1 : 0);
