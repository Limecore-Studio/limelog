// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ltr } from './bidi';
import { formatDistance, formatDuration, formatWeight } from './helpers';
import { formatLength, formatWeight as formatBodyWeight } from '@/types/bodyMetrics';
import { formatHeight } from '@/lib/bodyScale';
import { targetLine } from '@/components/coachText';

afterEach(() => { document.documentElement.dir = ''; });
const readings = () => [formatWeight(127.5, 'kg'), formatBodyWeight(74.5, 'metric'), formatLength(98, 'metric'),
  formatHeight(178, 'metric'), formatHeight(178, 'imperial'), formatDuration(2700), formatDistance(5000, 'kg'), targetLine(132.5, 3, 4, 'kg')];

describe('number and unit in Arabic (limelog#364)', () => {
  it('are one left-to-right piece in a right-to-left page', () => {
    document.documentElement.dir = 'rtl';
    for (const r of readings()) expect(r).toMatch(/^\u2066.*\u2069$/);
  });

  it('are plain text everywhere else', () => {
    document.documentElement.dir = 'ltr';
    for (const r of readings()) expect(r).not.toMatch(/[\u2066\u2069]/);
    expect(ltr('4×3')).toBe('4×3');
  });

  it('the Arabic sentences keep them together too', () => {
    const ar = readFileSync(join(__dirname, '..', 'i18n', 'locales', 'ar.json'), 'utf8');
    expect(ar).not.toMatch(/(?<!\\u2066)\{\{\w*[wW]eight\}\} \{\{unit\}\}/);
  });
});
