/** limelog#287: "3x8" and "3 sets x 8-10" are a set count and a target, not the
 *  range 3 to 8. The reps part of a target, without the set count. */
export const repsPart = (target: string): string =>
  target.replace(/\d+\s*(?:sets?\s*(?:[x×*]|of)?|[x×*])\s*(?=\d)/gi, '');
