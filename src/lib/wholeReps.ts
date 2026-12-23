/** limelog#295: reps are counted whole (`workout_sets.reps` is an integer). A
 *  part rep was not completed, so it does not count. */
export const wholeReps = (n: number): number => Math.max(0, Math.trunc(n) || 0);
