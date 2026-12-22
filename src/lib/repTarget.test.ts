// limelog#335: taking a trailing set count off must not take the target with it.
import { describe, expect, it } from 'vitest';
import { parseRepRange } from '@/lib/coach/progression';
import { repFloor } from '@/lib/setCompletion';

describe('a rep target with an x that is not a set count (limelog#335)', () => {
  it.each([
    ['max 8', 8, 8], ['Max 12', 12, 12], ['AMRAP max 8', 8, 8], ['approx 10', 10, 10], ['máx 8', 8, 8],
    ['x10', 10, 10], ['×10', 10, 10], ['5 x 5 sets', 5, 5], ['3 sets', 3, 3], ['5 reps max 8', 5, 8],
  ])('%s → %i to %i', (text, min, max) => {
    expect(parseRepRange(text)).toEqual({ min, max });
    expect(repFloor(text)).toBe(min);
  });
});
