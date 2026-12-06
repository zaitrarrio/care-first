// Motion helpers for the unified conversation (2026-12-06).
// Transitions only — zero keyframes anywhere in the app.
//
// - New cards enter with opacity 0 + translateY(12px) -> final, 280ms
//   cubic-bezier(0.22, 1, 0.36, 1). Bubbles enter 220ms ease,
//   translateY(8px). The interim transcript bubble gets opacity only,
//   140ms, no translate.
// - Stagger (0/60/120ms, capped at three) applies ONLY to the first
//   result set of the visit. Every later set enters together, no
//   stagger.
// - Reduced motion collapses everything: the CSS media query collapses
//   transition durations to 0.01ms, and staggerDelay() collapses the JS
//   timers too (no waiting out choreography).
// - Removed cards disappear instantly (no height animation — height
//   cannot transition to auto). Replaced sets change in place: keys
//   are the NPI alone, so an unchanged provider never remounts.

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Enter delay for one card in a result set. `index` is the card's
 * position in the set, `firstSet` is true only for the first result
 * set of the visit. */
export function staggerDelayMs(index: number, firstSet: boolean, reduced: boolean): number {
  if (reduced || !firstSet) return 0;
  return Math.min(index, 2) * 60;
}

/** How long to wait before flipping a mounted card from its enter
 * state to its final state. Collapses to 0 under reduced motion. */
export function enterDelayMs(index: number, firstSet: boolean, reduced: boolean): number {
  return staggerDelayMs(index, firstSet, reduced);
}
