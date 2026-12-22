import { describe, expect, it } from 'vitest';
import { cleanNumberText, parseNumberText, stepNumberText } from './numberText';

describe('a number field\'s text', () => {
  it('reads a dot, a comma and Arabic digits and separators', () => {
    for (const raw of ['82.5', '82,5', '82\u066b5', '82\u060c5', '82\uff0c5', '82\u30025', '\u0668\u0662.\u0665', '\u06f8\u06f2,\u06f5']) {
      expect(parseNumberText(cleanNumberText(raw)!)).toBe(82.5);
    }
  });

  it('reads empty and a lone separator as no number', () => {
    for (const text of ['', ',', '.']) expect(parseNumberText(text)).toBeNull();
  });

  it('steps onto the grid, as a number input does', () => {
    expect(stepNumberText('', 1, 0.5, 6, 10)).toBe('6');
    expect(stepNumberText('10', 1, 0.5, 6, 10)).toBe('10');
    expect(stepNumberText('', -1, 2.5)).toBe('0');
    expect(stepNumberText('101', 1, 2.5)).toBe('102.5');
    expect(stepNumberText('0,2', 1, 0.1)).toBe('0.3');
  });
});
