// ── v1.3 Health Connect integration (BUG-20) ──────────────────────────────
//
// Reads steps + active calories from the Android Health Connect data layer
// (Samsung Health writes into it on Samsung phones). Read-only and local-only
// — nothing here ever syncs to Supabase.
//
// F-Droid note: this uses `androidx.health.connect` (Jetpack), NOT Google
// Play Services / GMS. (The v1.3 build-plan note claiming Health Connect
// "requires Google Play Services" is incorrect — NCC already ships this exact
// plugin F-Droid-clean. Declaring the Health Connect package under <queries>
// in the manifest is package-visibility, not a GMS dependency.) The plugin is
// loaded via dynamic import and every entry point degrades to "unavailable"
// when the plugin or the Health Connect framework is absent, so a build/device
// without Health Connect silently hides the feature instead of erroring.

import { Capacitor } from '@capacitor/core';

interface HealthCapability {
  available: boolean;
  reason: string;
  needsInstall?: boolean;
}

type RecordType = 'Steps' | 'ActiveCaloriesBurned' | 'TotalCaloriesBurned' | 'SleepSession' | 'RestingHeartRate';

interface PermissionsResponse {
  read: RecordType[];
  write: RecordType[];
}

/** A record as the plugin returns it (RecordConverter.kt). Steps carry
 *  `count`; calorie records carry `kcal` only with our patch
 *  (patches/@devmaxime+capacitor-health-connect+1.1.0.patch). Unpatched, a
 *  calorie record comes back as a plain string. */
interface HealthRecordJson {
  startTime: string;
  count?: number;
  kcal?: number;
  metadata?: { dataOrigin?: string };
}
type ReadType = RecordType;

interface HealthConnectModule {
  HealthConnect: {
    checkAvailability: () => Promise<{
      availability: 'Available' | 'NotInstalled' | 'NotSupported' | string;
    }>;
    requestPermissions: (opts: {
      read: RecordType[];
      write: RecordType[];
    }) => Promise<PermissionsResponse>;
    getGrantedPermissions: () => Promise<PermissionsResponse>;
    readRecords: (opts: {
      start: string;
      end: string;
      type: ReadType;
      pageSize?: number;
      pageToken?: string;
    }) => Promise<{ records: Array<HealthRecordJson | string>; nextPageToken?: string }>;
  };
}

let cached: HealthConnectModule | null | undefined;

export type { HealthConnectModule, ReadType };

export async function loadPlugin(): Promise<HealthConnectModule | null> {
  if (cached !== undefined) return cached;
  if (!Capacitor.isNativePlatform()) {
    cached = null;
    return null;
  }
  try {
    cached = (await import('@devmaxime/capacitor-health-connect')) as unknown as HealthConnectModule;
    return cached;
  } catch {
    cached = null;
    return null;
  }
}

export async function healthCapability(): Promise<HealthCapability> {
  if (!Capacitor.isNativePlatform()) {
    return { available: false, reason: 'Health Connect is Android-only.' };
  }
  const mod = await loadPlugin();
  if (!mod) {
    return {
      available: false,
      reason: 'Health Connect plugin not installed.',
      needsInstall: true,
    };
  }
  try {
    const status = await mod.HealthConnect.checkAvailability();
    if (status.availability === 'Available') {
      return { available: true, reason: 'Ready.' };
    }
    if (status.availability === 'NotInstalled') {
      return { available: false, reason: 'Health Connect not installed on this phone.' };
    }
    return { available: false, reason: `Health Connect unavailable: ${status.availability}` };
  } catch (e) {
    return { available: false, reason: (e as Error).message };
  }
}

// v1.7 (BUG-7) — also request TotalCaloriesBurned. Samsung Health (the primary
// writer on the target S24) records TotalCaloriesBurned but frequently does NOT
// write ActiveCaloriesBurned, so an active-only read came back empty and the
// "kcal" figure never appeared. We keep Active as the preferred (exercise-only)
// figure and fall back to Total when Active has no data — see readTodayCalories.
const READ_PERMS: RecordType[] = ['Steps', 'ActiveCaloriesBurned', 'TotalCaloriesBurned'];

export async function requestHealthPermissions(): Promise<{ ok: boolean; reason?: string }> {
  const mod = await loadPlugin();
  if (!mod) return { ok: false, reason: 'Plugin missing.' };
  try {
    const result = await mod.HealthConnect.requestPermissions({ read: READ_PERMS, write: [] });
    // limelog#276: sleep and heart rate (the readiness card) are granted
    // separately; this card needs steps.
    if (!(result.read ?? []).includes('Steps')) {
      return { ok: false, reason: 'No permissions granted. Allow Steps + Active calories in Health Connect.' };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
}

export async function hasHealthPermissions(): Promise<boolean> {
  const mod = await loadPlugin();
  if (!mod) return false;
  try {
    const result = await mod.HealthConnect.getGrantedPermissions();
    return (result.read ?? []).includes('Steps');
  } catch {
    return false;
  }
}

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

// limelog#247: steps and calories are read as records, not as aggregates.
// On the S24, Health Connect records its own phone-sensor figures AND Samsung
// Health writes its full ones, and an aggregate adds them (about 13k steps
// shown for 7.5k; calories doubled the same way). Per local day: Samsung
// Health's total if it has any, else the single largest source. Sources are
// never added together.
const SAMSUNG_HEALTH = 'com.sec.android.app.shealth';

/** One value per local day, one source per day. `dayStarts` are local
 *  midnights, ascending; a record counts on the day its start falls in. */
export function onePerDay(
  records: HealthRecordJson[],
  value: (r: HealthRecordJson) => number,
  dayStarts: Date[],
  end: Date,
): number[] {
  const perDay = dayStarts.map(() => new Map<string, number>());
  for (const r of records) {
    const t = new Date(r.startTime).getTime();
    if (!(t < end.getTime())) continue;
    let i = -1;
    for (let d = dayStarts.length - 1; d >= 0; d--) {
      if (t >= dayStarts[d].getTime()) { i = d; break; }
    }
    if (i < 0) continue;
    const origin = r.metadata?.dataOrigin ?? '';
    perDay[i].set(origin, (perDay[i].get(origin) ?? 0) + (value(r) || 0));
  }
  return perDay.map((bySource) => {
    const samsung = bySource.get(SAMSUNG_HEALTH) ?? 0;
    return samsung > 0 ? samsung : Math.max(0, ...bySource.values());
  });
}

const stepCount = (r: HealthRecordJson) => r.count ?? 0;

/** Every record of `type` in [start, end), following page tokens. */
export async function readAll(mod: HealthConnectModule, type: ReadType, start: Date, end: Date): Promise<Array<HealthRecordJson | string>> {
  const out: Array<HealthRecordJson | string> = [];
  let pageToken: string | undefined;
  do {
    const page = await mod.HealthConnect.readRecords({
      start: start.toISOString(),
      end: end.toISOString(),
      type,
      pageSize: 1000,
      ...(pageToken ? { pageToken } : {}),
    });
    out.push(...(page.records ?? []));
    pageToken = page.nextPageToken || undefined;
  } while (pageToken);
  return out;
}

/** Steps records always come back as objects with `count`. */
async function readSteps(mod: HealthConnectModule, start: Date, end: Date): Promise<HealthRecordJson[]> {
  return (await readAll(mod, 'Steps', start, end)).filter((r): r is HealthRecordJson => typeof r === 'object' && r !== null);
}

/** Today's kcal of one calorie type, one source. Throws when a record has no
 *  numeric `kcal` (the plugin patch is missing): the caller shows nothing
 *  rather than a doubled aggregate. */
async function caloriesToday(mod: HealthConnectModule, type: 'ActiveCaloriesBurned' | 'TotalCaloriesBurned'): Promise<number> {
  const start = startOfDay(new Date());
  const end = new Date();
  const records = await readAll(mod, type, start, end);
  for (const r of records) {
    if (typeof r !== 'object' || r === null || typeof r.kcal !== 'number' || !Number.isFinite(r.kcal)) {
      throw new Error(`Health Connect ${type} record without kcal: is the plugin patch applied?`);
    }
  }
  return onePerDay(records as HealthRecordJson[], (r) => r.kcal ?? 0, [start], end)[0];
}

export async function readTodaySteps(): Promise<number | null> {
  const mod = await loadPlugin();
  if (!mod) return null;
  try {
    const start = startOfDay(new Date());
    const end = new Date();
    return Math.round(onePerDay(await readSteps(mod, start, end), stepCount, [start], end)[0]);
  } catch {
    return null;
  }
}

/**
 * Calories burned today, in kcal (rounded). Prefers ActiveCaloriesBurned
 * (exercise-only), but many sources — notably Samsung Health on the S24 —
 * populate only TotalCaloriesBurned, so an active read returns 0/empty. When
 * Active has no data we fall back to Total (which includes BMR) rather than
 * showing nothing: a slightly higher "kcal" figure is far more useful than a
 * permanently blank one, and the UI labels it generically as "kcal".
 * limelog#247: each is one source per day, as steps; a read that fails (or a
 * plugin without the calorie patch) is null, never the doubled aggregate.
 *
 * Kept as `readTodayActiveCalories` for call-site compatibility.
 */
export async function readTodayActiveCalories(): Promise<number | null> {
  const mod = await loadPlugin();
  if (!mod) return null;
  let active: number | null;
  try {
    active = await caloriesToday(mod, 'ActiveCaloriesBurned');
  } catch (e) {
    console.warn('[health] active calories:', e);
    active = null;
  }
  if (active != null && active > 0) return Math.round(active);
  let total: number | null;
  try {
    total = await caloriesToday(mod, 'TotalCaloriesBurned');
  } catch (e) {
    console.warn('[health] total calories:', e);
    total = null;
  }
  if (total != null && total > 0) return Math.round(total);
  // Neither source had data — preserve the null-vs-zero distinction: return the
  // active reading (0 or null) so "connected but no data yet" still renders 0.
  return active == null ? null : Math.round(active);
}

export async function readWeeklySteps(): Promise<number[] | null> {
  // Returns 7 numbers Monday → Sunday for the current ISO week.
  const mod = await loadPlugin();
  if (!mod) return null;
  try {
    const today = startOfDay(new Date());
    const day = today.getDay() === 0 ? 7 : today.getDay();
    const monday = new Date(today);
    monday.setDate(today.getDate() - (day - 1));
    // Local midnights, so a DST change in the week keeps each day whole.
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      return d;
    });
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 7);
    return onePerDay(await readSteps(mod, monday, sunday), stepCount, days, sunday).map(Math.round);
  } catch {
    return null;
  }
}
