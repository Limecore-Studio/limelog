import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// limelog#247: Health Connect's COUNT_TOTAL adds the phone's own count to
// Samsung Health's. Steps are now totalled per source and local day, one
// source per day: Samsung Health if it has steps, else the largest.
const readRecords = vi.fn();
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@devmaxime/capacitor-health-connect', () => ({ HealthConnect: { readRecords } }));

const { onePerDay, readTodaySteps, readWeeklySteps, readTodayActiveCalories } = await import('./healthConnect');
const stepsPerDay = (r: Parameters<typeof onePerDay>[0], d: Date[], e: Date) => onePerDay(r, (x) => x.count ?? 0, d, e).map(Math.round);

const SH = 'com.sec.android.app.shealth';
const HC = 'com.google.android.apps.healthdata';
const FIT = 'com.google.android.apps.fitness';
const rec = (iso: string, count: number, origin: string) => ({ startTime: new Date(iso).toISOString(), count, metadata: { dataOrigin: origin } });

beforeEach(() => {
  readRecords.mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 17, 20, 0)); // Thursday 17 Dec 2026, 20:00 local
});
afterEach(() => vi.useRealTimers());

describe('stepsPerDay', () => {
  const day = [new Date(2026, 11, 17)];
  const end = new Date(2026, 11, 18);

  it('two overlapping sources: Samsung Health’s count, not the sum', () => {
    const records = [
      rec('2026-12-17T08:00:00', 3000, SH), rec('2026-12-17T12:00:00', 4500, SH),
      rec('2026-12-17T08:00:00', 2800, HC), rec('2026-12-17T12:00:00', 2700, HC),
    ];
    expect(stepsPerDay(records, day, end)).toEqual([7500]);
  });

  it('without Samsung Health: the larger source', () => {
    const records = [rec('2026-12-17T09:00:00', 5200, HC), rec('2026-12-17T10:00:00', 6100, FIT)];
    expect(stepsPerDay(records, day, end)).toEqual([6100]);
  });

  it('Samsung Health with 0 steps that day falls back to the largest other source', () => {
    const records = [rec('2026-12-17T09:00:00', 0, SH), rec('2026-12-17T10:00:00', 400, HC)];
    expect(stepsPerDay(records, day, end)).toEqual([400]);
  });

  it('no records: 0 (connected, nothing yet), not null', () => {
    expect(stepsPerDay([], day, end)).toEqual([0]);
  });
});

describe('readWeeklySteps', () => {
  it('picks the source per day: a week split across sources', async () => {
    readRecords.mockResolvedValue({
      records: [
        // Monday: both sources → Samsung Health
        rec('2026-12-14T09:00:00', 8000, SH), rec('2026-12-14T09:00:00', 7000, HC),
        // Tuesday: only the phone's own count
        rec('2026-12-15T09:00:00', 3000, HC),
        // Wednesday: phone + Fit, no Samsung Health → the larger
        rec('2026-12-16T09:00:00', 2000, HC), rec('2026-12-16T18:00:00', 2500, FIT),
        // Thursday: Samsung Health across two records
        rec('2026-12-17T07:00:00', 1000, SH), rec('2026-12-17T19:00:00', 1500, SH), rec('2026-12-17T07:00:00', 9000, HC),
      ],
    });
    expect(await readWeeklySteps()).toEqual([8000, 3000, 2500, 2500, 0, 0, 0]);
    const { start, end } = readRecords.mock.calls[0][0];
    expect(new Date(start)).toEqual(new Date(2026, 11, 14));
    expect(new Date(end)).toEqual(new Date(2026, 11, 21));
  });

  it('a read failure is null, not zeros', async () => {
    readRecords.mockRejectedValue(new Error('SecurityException'));
    expect(await readWeeklySteps()).toBeNull();
  });
});

describe('readTodaySteps', () => {
  it('follows page tokens and totals every page', async () => {
    readRecords
      .mockResolvedValueOnce({ records: [rec('2026-12-17T08:00:00', 3000, SH)], nextPageToken: 'p2' })
      .mockResolvedValueOnce({ records: [rec('2026-12-17T12:00:00', 4500, SH), rec('2026-12-17T12:00:00', 6000, HC)], nextPageToken: '' });
    expect(await readTodaySteps()).toBe(7500);
    expect(readRecords).toHaveBeenCalledTimes(2);
    expect(readRecords.mock.calls[0][0].pageToken).toBeUndefined();
    expect(readRecords.mock.calls[1][0].pageToken).toBe('p2');
  });

  it('a read failure is null', async () => {
    readRecords.mockRejectedValue(new Error('boom'));
    expect(await readTodaySteps()).toBeNull();
  });
});

// The same rule for calories (patches/@devmaxime+capacitor-health-connect+1.1.0.patch
// adds `kcal` to calorie records).
describe('readTodayActiveCalories', () => {
  const cal = (iso: string, kcal: number, origin: string) => ({ startTime: new Date(iso).toISOString(), kcal, metadata: { dataOrigin: origin } });
  const byType = (m: Record<string, unknown[]>) =>
    readRecords.mockImplementation(async ({ type }: { type: string }) => ({ records: m[type] ?? [] }));
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));

  it('active calories from two sources: Samsung Health’s, not the sum', async () => {
    byType({ ActiveCaloriesBurned: [cal('2026-12-17T08:00:00', 210.4, SH), cal('2026-12-17T08:00:00', 190, HC)] });
    expect(await readTodayActiveCalories()).toBe(210);
  });

  it('no active data: falls back to Total, one source (the larger without Samsung Health)', async () => {
    byType({ TotalCaloriesBurned: [cal('2026-12-17T08:00:00', 1500, HC), cal('2026-12-17T09:00:00', 1700, FIT)] });
    expect(await readTodayActiveCalories()).toBe(1700);
  });

  it('Total with Samsung Health and the phone: Samsung Health’s, not doubled', async () => {
    byType({ TotalCaloriesBurned: [cal('2026-12-17T08:00:00', 1000, SH), cal('2026-12-17T14:00:00', 900, SH), cal('2026-12-17T08:00:00', 1800, HC)] });
    expect(await readTodayActiveCalories()).toBe(1900);
  });

  it('connected with no records: 0, not null', async () => {
    byType({});
    expect(await readTodayActiveCalories()).toBe(0);
  });

  it('an unpatched plugin (records as strings, no kcal): null, never the aggregate', async () => {
    byType({
      ActiveCaloriesBurned: ['ActiveCaloriesBurnedRecord(startTime=…, energy=120.0 kcal, …)'],
      TotalCaloriesBurned: ['TotalCaloriesBurnedRecord(startTime=…, energy=1500.0 kcal, …)'],
    });
    expect(await readTodayActiveCalories()).toBeNull();
    expect(readRecords.mock.calls.every(([o]) => o.type !== 'aggregate')).toBe(true);
  });

  it('a failed read is null', async () => {
    readRecords.mockRejectedValue(new Error('SecurityException'));
    expect(await readTodayActiveCalories()).toBeNull();
  });
});
