/** limelog#287: "3x8" and "3 sets x 8-10" are a set count and a target, not the
 *  range 3 to 8. The reps part of a target, without the set count. */
// Only at the start: in "8-12 x 3" the count comes last and the first two
// numbers are already the range (limelog#323).
export const repsPart = (target: string): string =>
  target.replace(/^(\D*?)\d+\s*(?:sets?\s*(?:[x×*:,]|of)?|[x×*])\s*(?=\d)/i, '$1');
