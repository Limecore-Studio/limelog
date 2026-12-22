/** limelog#287: "3x8" and "3 sets x 8-10" are a set count and a target, not the
 *  range 3 to 8. The reps part of a target, without the set count. */
// A count is written first or last ("3x8", "8 reps x 3"), so it is taken off
// those two ends only: "8-12 x 3" used to read as 8 to 3 (limelog#323).
// The x of "max 8" or "approx 10" is not a "times" sign, and the last number
// left is never taken: in "x10" it is the target (limelog#335). The character
// before the x is captured and put back: a lookbehind would do, but Safari
// before 16.4 cannot parse one, and the whole file would fail to load there.
export const repsPart = (target: string): string => {
  const head = target.replace(/^(\D*?)\d+\s*(?:sets?\s*(?:[x×*:,]|of)?|[x×*])\s*(?=\d)/i, '$1');
  const rest = head.replace(/(?:(^|[^\p{L}])[x×*]\s*\d+(?:\s*sets?)?|[,;]?\s*\b\d+\s*sets?)\s*$/iu, '$1');
  return /\d/.test(rest) ? rest : head;
};
