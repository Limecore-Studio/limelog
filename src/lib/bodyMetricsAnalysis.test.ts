import { describe, it, expect } from 'vitest';
import { girthSeries, seriesChange, weightSeries, weightTrendOverDays } from './bodyMetricsAnalysis';
import type { BodyMetric } from '@/types/bodyMetrics';

const row = (date: string, waistCm?: number, armsCm?: number): BodyMetric => ({
  id: date, date, waistCm, armsCm, createdAt: '', updatedAt: '',
});

describe('girthSeries', () => {
  it('keeps only days with the measurement, oldest first', () => {
    const s = girthSeries([row('2026-03-02', 80), row('2026-03-01', undefined, 35), row('2026-01-05', 84)], 'waistCm');
    expect(s).toEqual([{ date: '2026-01-05', value: 84 }, { date: '2026-03-02', value: 80 }]);
  });
});

describe('seriesChange', () => {
  const p = (date: string, value: number) => ({ date, value });

  it('null below two readings', () => {
    expect(seriesChange([], 30)).toBeNull();
    expect(seriesChange([p('2026-01-01', 80)], 30)).toBeNull();
  });

  it('uses the latest reading at least the window earlier', () => {
    const s = [p('2026-01-01', 90), p('2026-01-20', 88), p('2026-02-05', 86), p('2026-02-25', 85)];
    // 30 days before 02-25 is 01-26: the latest reading on or before that is 01-20.
    expect(seriesChange(s, 30)).toEqual({ delta: -3, days: 36, from: '2026-01-20' });
  });

  it('a series shorter than the window runs from its first reading', () => {
    const s = [p('2026-02-10', 80), p('2026-02-20', 81.5)];
    expect(seriesChange(s, 30)).toEqual({ delta: 1.5, days: 10, from: '2026-02-10' });
  });

  it('counts days across a DST change without drifting', () => {
    const s = [p('2026-03-20', 80), p('2026-04-02', 79)];
    expect(seriesChange(s, 7)?.days).toBe(13);
  });
});

describe('weightTrendOverDays', () => {
  it('compares weigh-ins with weigh-ins until both ends have an average (2.0.1)', () => {
    const rows = [80, 79.8, 79.6, 79.4, 79.2, 79, 78.8, 78.6]
      .map((weightKg, i) => ({ id: `w${i}`, date: `2026-03-0${i + 1}`, weightKg, createdAt: '', updatedAt: '' }) as BodyMetric);
    const t = weightTrendOverDays(weightSeries(rows), 30, new Date(2026, 2, 8))!;
    expect(t.deltaKg).toBeCloseTo(-1.4, 5);
  });
});
