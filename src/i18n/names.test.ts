import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILTIN_EXERCISES } from '@/data/builtinExercises';
import { SUPPORTED_LANGS, setLanguage, i18nReady } from '@/i18n';
import { exerciseKey, exerciseLabel, shownName } from './names';
import { byExerciseLabel, exerciseMatches, shownDesc } from './nameSearch';

// v1.24 (limelog#197) — built-in exercise names and starter names show in the
// app's language, while what is stored and synced stays the same.

const locale = (lang: string) =>
  JSON.parse(readFileSync(join(__dirname, 'locales', `${lang}.json`), 'utf8')) as { exn: Record<string, string> };

describe('built-in exercise names in every language', () => {
  it('gives every built-in its own key, and en.json its exact name', () => {
    const keys = BUILTIN_EXERCISES.map((e) => exerciseKey(e.name));
    expect(new Set(keys).size).toBe(BUILTIN_EXERCISES.length);
    const en = locale('en').exn;
    for (const e of BUILTIN_EXERCISES) expect(en[exerciseKey(e.name).slice(4)], e.name).toBe(e.name);
    expect(Object.keys(en)).toHaveLength(BUILTIN_EXERCISES.length);
  });

  it.each(SUPPORTED_LANGS.filter((l) => l !== 'en'))('%s translates all of them', (lang) => {
    const en = locale('en').exn;
    const names = locale(lang).exn;
    expect(Object.keys(names).sort()).toEqual(Object.keys(en).sort());
    for (const [k, v] of Object.entries(names)) expect(v.trim(), `${lang} ${k}`).not.toBe('');
  });
});

describe('exerciseLabel', () => {
  beforeAll(async () => {
    await i18nReady;
    await setLanguage('de');
  });
  afterAll(() => setLanguage('en'));

  it('shows a built-in in the app language', () => {
    expect(exerciseLabel('Back Squat')).toBe('Kniebeuge');
    expect(exerciseLabel('Cable Row (Seated)')).toBe('Rudern am Kabelzug (sitzend)');
  });

  it('leaves a custom or renamed exercise as the user wrote it', () => {
    expect(exerciseLabel('Sandbag Carry')).toBe('Sandbag Carry');
    expect(exerciseLabel('Back squat')).toBe('Back squat'); // not the exact built-in name
    expect(exerciseLabel('BackSquat')).toBe('BackSquat');
  });

  it('finds an exercise by its shown or its stored name', () => {
    expect(exerciseMatches('Back Squat', 'kniebeuge')).toBe(true);
    expect(exerciseMatches('Back Squat', 'back sq')).toBe(true);
    expect(exerciseMatches('Back Squat', 'bankdrücken')).toBe(false);
  });

  it('sorts by the shown name', () => {
    const list = [{ name: 'Back Squat' }, { name: 'Barbell Bench Press' }, { name: 'Leg Press' }];
    // Kniebeuge, Bankdrücken mit Langhantel, Beinpresse
    expect([...list].sort(byExerciseLabel).map((e) => e.name)).toEqual(['Barbell Bench Press', 'Leg Press', 'Back Squat']);
  });

  it('shows a starter name in the app language until it is renamed', () => {
    expect(shownName({ name: 'Koko keho A', nameKey: 'today.starterDayA' })).toBe('Ganzkörper A');
    expect(shownName({ name: 'Mein Tag' })).toBe('Mein Tag');
    expect(shownDesc({ description: 'x', descKey: 'today.starterProgramDesc' })).not.toBe('x');
    expect(shownDesc({ description: 'Meine' })).toBe('Meine');
  });
});
