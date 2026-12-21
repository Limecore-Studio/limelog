// limelog#280, #287.
import { describe, expect, it } from 'vitest';
import i18n, { i18nReady } from '@/i18n';
import { plateauReason } from '@/components/coachText';
import { parseRepRange } from '@/lib/coach/progression';
import { resolveDone } from '@/lib/setCompletion';

describe('the deload sentence (limelog#280)', () => {
  it('does not ask a bodyweight lift for less weight', async () => {
    await i18nReady;
    await i18n.changeLanguage('en');
    const p = { sessions: 9, days: 27, deload: { weightKg: null, reps: 6, sets: 2, pct: 10 } };
    expect(plateauReason(i18n.t, p)).not.toMatch(/weight/);
    expect(plateauReason(i18n.t, { ...p, deload: { ...p.deload, weightKg: 90 } })).toMatch(/10% less weight/);
  });
});

describe('a target written with its sets (limelog#287)', () => {
  it.each([
    ['3x8', 8, 8], ['3 × 8-10', 8, 10], ['5*5', 5, 5], ['4 sets of 12', 12, 12], ['3 sets x 8', 8, 8],
    ['8-10', 8, 10], ['10+', 10, 10], ['AMRAP 8', 8, 8], ['8 to 12 reps', 8, 12],
  ])('%s → %i to %i', (text, min, max) => {
    expect(parseRepRange(text)).toEqual({ min, max });
  });

  it('DONE on an empty set logs the reps, not the set count', () => {
    expect(resolveDone({ reps: null, weightKg: null }, '3x8', undefined)).toEqual({ ok: true, fill: { reps: 8 } });
  });
});
