// ── v2 (limelog#257) — readiness from sleep and resting heart rate ────────
//
// Pure rules, no I/O: the Health Connect reads are in utils/healthRecovery.ts.
// Nothing here is stored or synced. It is a plain, explainable guide (every
// point taken off is shown as a reason), not a medical measure, and it never
// changes a plan or a logged set.
//
// One source per night / day, as steps were fixed in v1.24 (limelog#247):
// Samsung Health's figure if it has one, else the single largest source.
// Sources are never added together, because the phone's own sensor and
// Samsung Health both write the same night.

import { localDateKey } from '@/utils/localDate';

export const SAMSUNG_HEALTH = 'com.sec.android.app.shealth';

/** Sleep target the score is measured against. */
export const SLEEP_TARGET_MIN = 7 * 60;
/** Days of history a resting-heart-rate baseline needs, and uses. */
export const RHR_BASELINE_MIN_DAYS = 5;

export interface SleepRecord {
  startTime: string;
  endTime: string;
  /** Where the sleeper was, as "+02:00" or "Z"; empty when the source left it out. */
  startZoneOffset?: string;
  stages?: Array<{ startTime: string; endTime: string; stage: string }>;
  metadata?: { dataOrigin?: string };
}

export interface RestingHrRecord {
  time: string;
  beatsPerMinute: number;
  metadata?: { dataOrigin?: string };
}

const ASLEEP_STAGES = new Set(['SLEEP_STAGE_SLEEPING', 'SLEEP_STAGE_LIGHT', 'SLEEP_STAGE_DEEP', 'SLEEP_STAGE_REM']);

const minutesBetween = (a: string, b: string) => Math.max(0, (new Date(b).getTime() - new Date(a).getTime()) / 60_000);

/** Minutes actually asleep in one session: the asleep stages when the source
 *  wrote stages, else the whole session. */
export function asleepMinutes(r: SleepRecord): number {
  if (r.stages && r.stages.length > 0) {
    return r.stages.reduce((n, s) => n + (ASLEEP_STAGES.has(s.stage) ? minutesBetween(s.startTime, s.endTime) : 0), 0);
  }
  return minutesBetween(r.startTime, r.endTime);
}

type Span = [from: number, to: number];

const span = (a: string, b: string): Span => [new Date(a).getTime(), new Date(b).getTime()];

/** The spans minus what `covered` already accounts for. */
function outside(spans: Span[], covered: Span[]): Span[] {
  let rest = spans;
  for (const [from, to] of covered) {
    rest = rest.flatMap(([a, b]): Span[] => [[a, Math.min(b, from)], [Math.max(a, to), b]]).filter(([a, b]) => b > a);
  }
  return rest;
}

/** Total minutes of the spans, time in more than one counted once. */
function unionMinutes(spans: Span[]): number {
  let total = 0;
  let end = -Infinity;
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return total / 60_000;
}

/** limelog#277: one source can write overlapping sessions (watch and phone, an
 *  edited night). Their time counts once. A session with stages says more than
 *  one without, so the latter only adds what lies outside it. */
function asleepUnion(sessions: SleepRecord[]): number {
  const staged = sessions.filter((r) => r.stages && r.stages.length > 0);
  const asleep = staged.flatMap((r) =>
    r.stages!.filter((s) => ASLEEP_STAGES.has(s.stage)).map((s) => span(s.startTime, s.endTime)));
  const plain = sessions.filter((r) => !staged.includes(r)).map((r) => span(r.startTime, r.endTime));
  return unionMinutes([...asleep, ...outside(plain, staged.map((r) => span(r.startTime, r.endTime)))]);
}

/** A block this long is a night whenever it was slept. A shorter one is a
 *  night only if it began between these hours, and a nap otherwise. */
const ANY_TIME_NIGHT_MIN = 3 * 60;
const NIGHT_FROM_HOUR = 20;
const NIGHT_UNTIL_HOUR = 6;
/** Sleep this far from the rest of the day's is its own block: a nap. */
const NAP_GAP_MS = 3 * 60 * 60_000;

/** limelog#278: the night is the longest block of sleep that ended on the day,
 *  so an afternoon nap is not added to it. A night split by a short waking
 *  stays one block; going by length, not clock time, also fits a night shift. */
function mainSleep(sessions: SleepRecord[]): number {
  const blocks: SleepRecord[][] = [];
  let end = -Infinity;
  for (const r of [...sessions].sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())) {
    const [from, to] = span(r.startTime, r.endTime);
    if (from - end > NAP_GAP_MS) blocks.push([]);
    blocks[blocks.length - 1].push(r);
    end = Math.max(end, to);
  }
  // limelog#324, #336: a day with naps alone has no night recorded (0), while
  // a short night is still a night.
  return Math.max(0, ...blocks.map((block) => {
    const minutes = asleepUnion(block);
    const hour = startHour(block[0]);
    return minutes >= ANY_TIME_NIGHT_MIN || hour >= NIGHT_FROM_HOUR || hour < NIGHT_UNTIL_HOUR ? minutes : 0;
  }));
}

/** The hour it was where the sleep began, else by this device's clock. */
function startHour(r: SleepRecord): number {
  const zone = /^(Z|([+-])(\d\d):(\d\d))/.exec(r.startZoneOffset ?? '');
  if (!zone) return new Date(r.startTime).getHours();
  const offset = zone[1] === 'Z' ? 0 : (zone[2] === '-' ? -1 : 1) * (Number(zone[3]) * 60 + Number(zone[4]));
  return new Date(Date.parse(r.startTime) + offset * 60_000).getUTCHours();
}

function pickSource(bySource: Map<string, number>): number {
  const samsung = bySource.get(SAMSUNG_HEALTH) ?? 0;
  return samsung > 0 ? samsung : Math.max(0, ...bySource.values());
}

/**
 * Minutes asleep for each local day in `dayKeys` ('YYYY-MM-DD'), by the day
 * the sleep ENDED (the morning you woke up), one source per day, naps left
 * out. null for a
 * day with no sleep at all, so "no data" is not read as "slept 0 h".
 */
export function sleepPerNight(records: SleepRecord[], dayKeys: string[]): Array<number | null> {
  const perDay = new Map<string, Map<string, SleepRecord[]>>(dayKeys.map((k) => [k, new Map()]));
  for (const r of records) {
    const bySource = perDay.get(localDateKey(r.endTime));
    if (!bySource) continue;
    const origin = r.metadata?.dataOrigin ?? '';
    bySource.set(origin, [...(bySource.get(origin) ?? []), r]);
  }
  return dayKeys.map((k) => {
    const v = pickSource(new Map([...perDay.get(k)!].map(([origin, rs]) => [origin, mainSleep(rs)])));
    return v > 0 ? v : null;
  });
}

/** Resting heart rate (mean bpm) for each local day, one source per day:
 *  Samsung Health if it wrote any that day, else the source with the most
 *  readings. null when there is none. */
export function restingHrPerDay(records: RestingHrRecord[], dayKeys: string[]): Array<number | null> {
  const perDay = new Map<string, Map<string, number[]>>(dayKeys.map((k) => [k, new Map()]));
  for (const r of records) {
    const by = perDay.get(localDateKey(r.time));
    if (!by || !(r.beatsPerMinute > 0)) continue;
    const origin = r.metadata?.dataOrigin ?? '';
    by.set(origin, [...(by.get(origin) ?? []), r.beatsPerMinute]);
  }
  return dayKeys.map((k) => {
    const by = perDay.get(k)!;
    let chosen = by.get(SAMSUNG_HEALTH);
    if (!chosen || chosen.length === 0) {
      chosen = [...by.values()].sort((a, b) => b.length - a.length)[0];
    }
    if (!chosen || chosen.length === 0) return null;
    return chosen.reduce((s, x) => s + x, 0) / chosen.length;
  });
}

export type ReadinessLevel = 'ready' | 'fair' | 'easy';

export interface Readiness {
  /** 0–100. */
  score: number;
  level: ReadinessLevel;
  sleepMin: number | null;
  /** Points taken off for short sleep (0 when none, or no data). */
  sleepPenalty: number;
  rhr: number | null;
  /** The median of the earlier days; null with too little history. */
  rhrBaseline: number | null;
  /** Points taken off for a raised resting heart rate. */
  rhrPenalty: number;
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Today's readiness. `sleepMin` and `rhr` are oldest-first per-day series
 * ending today (see the two functions above).
 *
 *   start at 100
 *   − sleep: 12 points per hour under 7 h, at most 40
 *   − resting heart rate: 4 points per bpm above the median of the earlier
 *     days (needs 5 of them), at most 30; below it takes nothing off
 *   ≥ 80 ready · 60–79 fair · under 60 take it easier
 *
 * Null when there is neither a night's sleep nor a resting heart rate today.
 */
export function readiness(sleepMin: Array<number | null>, rhr: Array<number | null>): Readiness | null {
  const sleep = sleepMin.length ? sleepMin[sleepMin.length - 1] : null;
  const hr = rhr.length ? rhr[rhr.length - 1] : null;
  if (sleep == null && hr == null) return null;
  const sleepPenalty = sleep == null ? 0 : Math.min(40, Math.max(0, ((SLEEP_TARGET_MIN - sleep) / 60) * 12));
  const earlier = rhr.slice(0, -1).filter((x): x is number => x != null);
  const rhrBaseline = earlier.length >= RHR_BASELINE_MIN_DAYS ? median(earlier) : null;
  const rhrPenalty = hr == null || rhrBaseline == null ? 0 : Math.min(30, Math.max(0, (hr - rhrBaseline) * 4));
  const score = Math.round(Math.max(0, 100 - sleepPenalty - rhrPenalty));
  return {
    score,
    level: score >= 80 ? 'ready' : score >= 60 ? 'fair' : 'easy',
    sleepMin: sleep,
    sleepPenalty,
    rhr: hr,
    rhrBaseline,
    rhrPenalty,
  };
}
