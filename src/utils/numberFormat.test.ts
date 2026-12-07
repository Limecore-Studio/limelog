import { describe, it, expect, afterAll } from 'vitest';
import { setLanguage } from '@/i18n';
import { formatNumber } from './numberFormat';
import { formatWeight } from './helpers';
import { solvePlates, stackLabel, stackAriaLabel } from './plateMath';

// LimeLog#196 — numbers on screen use the language's decimal mark, and the
// plate readout is in the app's language. Before, `toFixed` wrote "82.5" and
// the readout said "BAR 20 + 20 PER SIDE" in every language.

describe('locale number formatting', () => {
  afterAll(() => setLanguage('en'));

  it('writes English with a full stop', async () => {
    await setLanguage('en');
    expect(formatNumber(82.5)).toBe('82.5');
    expect(formatNumber(1.2, 2, true)).toBe('1.20');
    expect(formatWeight(102.5, 'kg')).toBe('102.5 kg');
  });

  it('writes Finnish and German with a comma, Latin digits in Arabic', async () => {
    await setLanguage('fi');
    expect(formatWeight(82.5, 'kg')).toBe('82,5 kg');
    expect(stackLabel(solvePlates(60, 'kg'))).toBe('Tanko 20 + 20 per puoli');
    expect(stackAriaLabel(solvePlates(61.25, 'kg'))).toBe('61,25 kilogrammaa kuormattu');
    await setLanguage('de');
    expect(formatNumber(0.5, 1, true)).toBe('0,5');
    expect(stackLabel(solvePlates(20, 'kg'))).toBe('Nur Stange · 20 kg');
    await setLanguage('ar');
    expect(formatNumber(82.5)).toMatch(/^82.5$/);
  });
});
