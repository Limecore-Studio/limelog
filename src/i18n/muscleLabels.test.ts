import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILTIN_EXERCISES } from '@/data/builtinExercises';
import { SUPPORTED_LANGS, setLanguage, i18nReady } from '@/i18n';
import { muscleKey, muscleLabel, muscleMatches } from './nameSearch';

// v1.24 (limelog#217) — built-in muscle labels in the app's language; the
// stored value never changes.

const locale = (lang: string) =>
  JSON.parse(readFileSync(join(__dirname, 'locales', `${lang}.json`), 'utf8')) as { muscle: Record<string, string> };
const muscles = [...new Set(BUILTIN_EXERCISES.map((e) => e.primaryMuscle))];

describe('built-in muscle labels in every language', () => {
  it('gives every built-in muscle a key, and en.json its exact value', () => {
    const en = locale('en').muscle;
    expect(new Set(muscles.map(muscleKey)).size).toBe(muscles.length);
    for (const m of muscles) expect(en[muscleKey(m).slice('muscle.'.length)], m).toBe(m);
    expect(Object.keys(en)).toHaveLength(muscles.length);
  });

  it.each(SUPPORTED_LANGS.filter((l) => l !== 'en'))('%s translates all of them', (lang) => {
    const en = locale('en').muscle;
    const own = locale(lang).muscle;
    expect(Object.keys(own).sort()).toEqual(Object.keys(en).sort());
    for (const [k, v] of Object.entries(own)) expect(v.trim(), `${lang} ${k}`).not.toBe('');
  });
});

describe('muscleLabel', () => {
  beforeAll(async () => {
    await i18nReady;
    await setLanguage('fi');
  });
  afterAll(() => setLanguage('en'));

  it('shows a built-in muscle in the app language', () => {
    expect(muscleLabel('Quads')).toBe('Etureidet');
    expect(muscleLabel('Posterior Chain')).toBe('Takaketju');
  });

  it('leaves what the user typed alone', () => {
    expect(muscleLabel('quads')).toBe('quads');
    expect(muscleLabel('Grip')).toBe('Grip');
    expect(muscleLabel('')).toBe('');
  });

  it('finds an exercise by the shown or the stored muscle', () => {
    expect(muscleMatches('Quads', 'etureide')).toBe(true);
    expect(muscleMatches('Quads', 'quad')).toBe(true);
    expect(muscleMatches('Quads', 'rinta')).toBe(false);
  });
});
