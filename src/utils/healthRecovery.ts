// v2 (limelog#257) — sleep and resting heart rate from Health Connect, for
// the readiness card. Read-only and local-only like steps: nothing here is
// stored or sent anywhere. Loaded with the Body page's card, not at startup.
//
// These two are separate permissions from steps and calories, so a user who
// connected Health Connect before v2 is asked once more, on this card.

import { localDateKey } from '@/utils/localDate';
import { loadPlugin, readAll } from '@/utils/healthConnect';
import {
  readiness,
  restingHrPerDay,
  sleepPerNight,
  type Readiness,
  type RestingHrRecord,
  type SleepRecord,
} from '@/lib/readiness';

/** Days the card shows and the baseline draws on, today included. */
export const RECOVERY_DAYS = 15;

export async function hasRecoveryPermission(): Promise<boolean> {
  const mod = await loadPlugin();
  if (!mod) return false;
  try {
    const { read } = await mod.HealthConnect.getGrantedPermissions();
    return (read ?? []).some((r) => r === 'SleepSession' || r === 'RestingHeartRate');
  } catch {
    return false;
  }
}

export async function requestRecoveryPermission(): Promise<boolean> {
  const mod = await loadPlugin();
  if (!mod) return false;
  try {
    const res = await mod.HealthConnect.requestPermissions({ read: ['SleepSession', 'RestingHeartRate'], write: [] });
    return (res.read ?? []).some((r) => r === 'SleepSession' || r === 'RestingHeartRate');
  } catch {
    return false;
  }
}

export interface RecoveryData {
  /** Local days, oldest first, the last one today. */
  days: string[];
  sleepMin: Array<number | null>;
  rhr: Array<number | null>;
  today: Readiness | null;
}

/** The last RECOVERY_DAYS days. A type that cannot be read (its permission
 *  was declined, say) comes back as all-null rather than failing the card. */
export async function readRecovery(now: Date = new Date()): Promise<RecoveryData | null> {
  const mod = await loadPlugin();
  if (!mod) return null;
  const days: string[] = [];
  for (let i = RECOVERY_DAYS - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    days.push(localDateKey(d));
  }
  // From the evening before the first day: a night that ends on it starts the day before.
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (RECOVERY_DAYS - 1) - 1, 12);
  const objects = <T>(rows: Array<unknown>): T[] => rows.filter((r): r is T => typeof r === 'object' && r !== null);
  let sleep: SleepRecord[] = [];
  let hr: RestingHrRecord[] = [];
  let any = false;
  try {
    sleep = objects<SleepRecord>(await readAll(mod, 'SleepSession', start, now));
    any = true;
  } catch (e) {
    console.warn('[health] sleep:', e);
  }
  try {
    hr = objects<RestingHrRecord>(await readAll(mod, 'RestingHeartRate', start, now));
    any = true;
  } catch (e) {
    console.warn('[health] resting heart rate:', e);
  }
  if (!any) return null;
  const sleepMin = sleepPerNight(sleep, days);
  const rhr = restingHrPerDay(hr, days);
  return { days, sleepMin, rhr, today: readiness(sleepMin, rhr) };
}
