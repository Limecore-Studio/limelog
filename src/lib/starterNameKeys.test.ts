import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Program } from '@/types/program';
import en from '@/i18n/locales/en.json';
import fi from '@/i18n/locales/fi.json';
import de from '@/i18n/locales/de.json';

// v1.24 (limelog#218) — starter programs adopted before v1.24 get the name
// keys new ones are created with, on an exact match only.

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}
vi.stubGlobal('localStorage', memoryStorage());
const { useProgramStore } = await import('@/store/programStore');
const { tagPrograms, tagStarterNames, STARTER_KEYS_MARKER } = await import('./starterNameKeys');

const languages = [en.today, fi.today, de.today];
const loaders = languages.map((today) => () => Promise.resolve({ today }));

/** A starter as v1.22/v1.23 stored it: names in Finnish, no keys. */
function finnishStarter(): Program {
  return {
    id: 'p1',
    userId: 'local',
    name: fi.today.starterProgramName,
    description: fi.today.starterProgramDesc,
    status: 'active',
    createdAt: '2026-12-03T10:00:00.000Z',
    phases: [{ id: 'ph1', programId: 'p1', name: fi.today.starterPhaseName, type: 'accumulation', orderIndex: 0, weekStart: 1, weekEnd: 8 }],
    sessions: [
      { id: 's1', phaseId: 'ph1', name: fi.today.starterDayA, dayOfWeek: 1, orderIndex: 0, exercises: [] },
      { id: 's2', phaseId: 'ph1', name: fi.today.starterDayB, dayOfWeek: 3, orderIndex: 1, exercises: [] },
      { id: 's3', phaseId: 'ph1', name: 'Jalkapäivä', dayOfWeek: 5, orderIndex: 2, exercises: [] }, // renamed by the user
    ],
  };
}

describe('tagPrograms', () => {
  it('tags a pre-v1.24 starter and leaves its stored names as they are', () => {
    const [p] = tagPrograms([finnishStarter()], languages);
    expect([p.name, p.nameKey, p.descKey]).toEqual([fi.today.starterProgramName, 'today.starterProgramName', 'today.starterProgramDesc']);
    expect(p.phases[0].nameKey).toBe('today.starterPhaseName');
    expect(p.sessions.map((s) => [s.name, s.nameKey])).toEqual([
      [fi.today.starterDayA, 'today.starterDayA'],
      [fi.today.starterDayB, 'today.starterDayB'],
      ['Jalkapäivä', undefined],
    ]);
  });

  it('never touches a renamed session, even one renamed to another language\'s starter text', () => {
    const p = finnishStarter();
    p.sessions[2].name = en.today.starterDayC; // English text in a Finnish starter
    expect(tagPrograms([p], languages)[0].sessions[2].nameKey).toBeUndefined();
  });

  it('leaves a program that is not a starter alone, whatever its sessions are called', () => {
    const p = { ...finnishStarter(), name: 'Oma ohjelma' };
    const out = [p];
    expect(tagPrograms(out, languages)).toBe(out);
  });

  it('skips a description the user changed', () => {
    const p = { ...finnishStarter(), description: 'Omat muistiinpanot' };
    expect(tagPrograms([p], languages)[0].descKey).toBeUndefined();
  });

  it('is idempotent: a second pass changes nothing', () => {
    const once = tagPrograms([finnishStarter()], languages);
    expect(tagPrograms(once, languages)).toBe(once);
  });
});

describe('tagStarterNames', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    useProgramStore.setState({ programs: [], activeProgram: null });
  });

  it('tags the store and persists it, once', async () => {
    useProgramStore.setState({ programs: [finnishStarter()] });
    await tagStarterNames(loaders);
    const p = useProgramStore.getState().programs[0];
    expect(p.nameKey).toBe('today.starterProgramName');
    expect(useProgramStore.getState().activeProgram?.nameKey).toBe('today.starterProgramName');
    expect(JSON.parse(localStorage.getItem('wt_programs')!)[0].sessions[0].nameKey).toBe('today.starterDayA');
    expect(localStorage.getItem(STARTER_KEYS_MARKER)).toBe('1');

    const load = vi.fn(loaders[0]);
    await tagStarterNames([load]);
    expect(load).not.toHaveBeenCalled(); // the marker stops it
  });

  it('changes nothing and tries again next launch when a locale chunk fails to load', async () => {
    useProgramStore.setState({ programs: [finnishStarter()] });
    await tagStarterNames([...loaders, () => Promise.reject(new Error('offline?'))]);
    expect(useProgramStore.getState().programs[0].nameKey).toBeUndefined();
    expect(localStorage.getItem(STARTER_KEYS_MARKER)).toBeNull();
  });

  it('loads nothing and sets no marker while there are no programs', async () => {
    const load = vi.fn(loaders[0]);
    await tagStarterNames([load]);
    expect(load).not.toHaveBeenCalled();
    expect(localStorage.getItem(STARTER_KEYS_MARKER)).toBeNull();
  });
});
