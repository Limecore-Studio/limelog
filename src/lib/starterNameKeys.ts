// v1.24 (limelog#218) — a starter program adopted before v1.24 has its names
// stored in the language of the day it was adopted, with no `nameKey`, so it
// never follows a language switch (limelog#197 added the keys for new ones).
// This tags those programs once, on the device:
//
// - A program is a starter only if its name is EXACTLY `today.starterProgramName`
//   in one of the ten languages. Its phases and sessions are then tagged only
//   where their name is exactly the starter text of that same language, so a
//   session the user renamed is never touched.
// - Only keys are added. `name` stays as it is: a session's name is what its
//   workouts push as `session_type`, and programs never leave the device, so no
//   other device or older version sees any of this (P1).
// - The ten locale files are chunks inside the APK, so this works offline. If
//   one fails to load, nothing is changed and it runs again next launch.
// - Idempotent: an item that already has a key is skipped, and the marker
//   stops it loading the locale chunks again once it has run.
import type { Program } from '@/types/program';
import { useProgramStore } from '@/store/programStore';
import { storage } from '@/utils/storage';

export const STARTER_KEYS_MARKER = 'limelog-starter-keys-v1';

type StarterStrings = Record<
  'starterProgramName' | 'starterProgramDesc' | 'starterPhaseName' | 'starterDayA' | 'starterDayB' | 'starterDayC',
  string
>;

const LOCALES: (() => Promise<{ today: StarterStrings }>)[] = [
  () => import('@/i18n/locales/en.json'),
  () => import('@/i18n/locales/fi.json'),
  () => import('@/i18n/locales/fr.json'),
  () => import('@/i18n/locales/de.json'),
  () => import('@/i18n/locales/es.json'),
  () => import('@/i18n/locales/zh.json'),
  () => import('@/i18n/locales/hi.json'),
  () => import('@/i18n/locales/pt.json'),
  () => import('@/i18n/locales/id.json'),
  () => import('@/i18n/locales/ar.json'),
];

const DAYS = ['starterDayA', 'starterDayB', 'starterDayC'] as const;

/** Pure: `programs` with keys added to the untagged starter ones. Returns the
 *  same array when nothing matched. */
export function tagPrograms(programs: Program[], languages: StarterStrings[]): Program[] {
  let changed = false;
  const out = programs.map((p) => {
    if (p.nameKey) return p;
    const own = languages.filter((l) => l.starterProgramName === p.name);
    if (own.length === 0) return p;
    const is = (key: keyof StarterStrings, text: string | undefined) => own.some((l) => l[key] === text);
    changed = true;
    return {
      ...p,
      nameKey: 'today.starterProgramName',
      ...(!p.descKey && p.description !== undefined && is('starterProgramDesc', p.description)
        ? { descKey: 'today.starterProgramDesc' }
        : {}),
      phases: p.phases.map((ph) =>
        !ph.nameKey && is('starterPhaseName', ph.name) ? { ...ph, nameKey: 'today.starterPhaseName' } : ph,
      ),
      sessions: p.sessions.map((s) => {
        if (s.nameKey) return s;
        const day = DAYS.find((d) => is(d, s.name));
        return day ? { ...s, nameKey: `today.${day}` } : s;
      }),
    };
  });
  return changed ? out : programs;
}

/** Tags this device's pre-v1.24 starter programs, once. */
export async function tagStarterNames(load = LOCALES): Promise<void> {
  try {
    if (localStorage.getItem(STARTER_KEYS_MARKER)) return;
  } catch {
    return; // no storage: nothing persisted to tag
  }
  // No programs yet: nothing to look at, and no marker, so programs that
  // arrive later from before v1.24 (a parked account brought back) still get
  // looked at. This check costs nothing; the chunks load only past it.
  if (useProgramStore.getState().programs.length === 0) return;
  let languages: StarterStrings[];
  try {
    languages = (await Promise.all(load.map((l) => l()))).map((m) => m.today);
  } catch {
    return; // a chunk did not load: try again next launch
  }
  // Read again: the store may have changed while the chunks loaded.
  const current = useProgramStore.getState().programs;
  const tagged = tagPrograms(current, languages);
  if (tagged !== current) {
    storage.setPrograms(tagged);
    useProgramStore.setState({
      programs: tagged,
      activeProgram: tagged.find((p) => p.status === 'active') ?? null,
    });
  }
  try {
    localStorage.setItem(STARTER_KEYS_MARKER, '1');
  } catch {
    /* runs again next launch, which changes nothing */
  }
}
