import { localDateKey } from '@/utils/localDate';
import { describe, it, expect } from 'vitest';
import { asleepMinutes, readiness, restingHrPerDay, sleepPerNight, SAMSUNG_HEALTH } from './readiness';

const SH = SAMSUNG_HEALTH;
const HC = 'com.google.android.apps.healthdata';
// Local-time strings (no zone), so the day keys do not depend on the machine's zone.
const at = (d: string, hm: string) => new Date(`${d}T${hm}:00`).toISOString();
const night = (end: string, from: string, to: string, origin: string, stages?: Array<[string, string, string]>) => ({
  startTime: at(from.slice(0, 10), from.slice(11)),
  endTime: at(end, to),
  stages: stages?.map(([s, e, stage]) => ({ startTime: at(end, s), endTime: at(end, e), stage })),
  metadata: { dataOrigin: origin },
});

describe('asleepMinutes', () => {
  it('counts only the asleep stages when there are stages', () => {
    const r = night('2026-12-18', '2026-12-17T23:00', '07:00', SH, [
      ['00:00', '02:00', 'SLEEP_STAGE_LIGHT'], ['02:00', '02:30', 'SLEEP_STAGE_AWAKE'], ['02:30', '04:00', 'SLEEP_STAGE_DEEP'],
    ]);
    expect(asleepMinutes(r)).toBe(210);
  });
  it('the whole session when the source wrote no stages', () => {
    expect(asleepMinutes(night('2026-12-18', '2026-12-17T23:00', '07:00', HC))).toBe(480);
  });
});

describe('sleepPerNight: one source per night', () => {
  const days = ['2026-12-17', '2026-12-18'];
  it('Samsung Health, not the sum of two sources', () => {
    const recs = [
      night('2026-12-18', '2026-12-17T23:00', '06:30', SH),
      night('2026-12-18', '2026-12-17T23:10', '06:20', HC),
    ];
    expect(sleepPerNight(recs, days)).toEqual([null, 450]);
  });
  it('without Samsung Health the largest source', () => {
    const recs = [
      night('2026-12-18', '2026-12-18T00:30', '06:00', HC),
      night('2026-12-18', '2026-12-17T23:00', '07:00', 'com.google.android.apps.fitness'),
    ];
    expect(sleepPerNight(recs, days)).toEqual([null, 480]);
  });
  it('a night split into two sessions by one source adds up, and no sleep is null, not 0', () => {
    const recs = [night('2026-12-18', '2026-12-18T01:00', '03:00', SH), night('2026-12-18', '2026-12-18T03:30', '06:00', SH)];
    expect(sleepPerNight(recs, days)).toEqual([null, 270]);
  });
});

describe('restingHrPerDay', () => {
  const days = ['2026-12-18'];
  const r = (hm: string, bpm: number, origin: string) => ({ time: at('2026-12-18', hm), beatsPerMinute: bpm, metadata: { dataOrigin: origin } });
  it('prefers Samsung Health, else the source with most readings', () => {
    expect(restingHrPerDay([r('08:00', 60, SH), r('09:00', 70, HC), r('10:00', 72, HC)], days)).toEqual([60]);
    expect(restingHrPerDay([r('08:00', 60, 'a'), r('09:00', 70, HC), r('10:00', 72, HC)], days)).toEqual([71]);
    expect(restingHrPerDay([], days)).toEqual([null]);
  });
});

describe('readiness', () => {
  const week = (today: number | null, usual = 56) => [usual, usual, usual + 1, usual - 1, usual, usual, today];
  it('null without any data today', () => {
    expect(readiness([450, null], [60, null])).toBeNull();
  });
  it('a full night and a usual heart rate is 100, ready', () => {
    const r = readiness([420, 480], week(56))!;
    expect(r).toMatchObject({ score: 100, level: 'ready', sleepPenalty: 0, rhrPenalty: 0, rhrBaseline: 56 });
  });
  it('five hours of sleep takes 24 off', () => {
    const r = readiness([480, 300], week(56))!;
    expect(r.sleepPenalty).toBe(24);
    expect(r.score).toBe(76);
    expect(r.level).toBe('fair');
  });
  it('a heart rate 5 bpm over the median takes 20 off; lower takes nothing', () => {
    expect(readiness([480, 480], week(61))!.rhrPenalty).toBe(20);
    expect(readiness([480, 480], week(50))!.rhrPenalty).toBe(0);
  });
  it('both bad lands in take it easier, with caps', () => {
    const r = readiness([480, 120], week(80))!;
    expect(r.sleepPenalty).toBe(40);
    expect(r.rhrPenalty).toBe(30);
    expect(r.score).toBe(30);
    expect(r.level).toBe('easy');
  });
  it('too little heart-rate history: no baseline, no penalty', () => {
    const r = readiness([480, 480], [55, 56, 60])!;
    expect(r.rhrBaseline).toBeNull();
    expect(r.rhrPenalty).toBe(0);
  });
  it('sleep only, or heart rate only, still scores', () => {
    expect(readiness([null, 480], [null, null])!.score).toBe(100);
    expect(readiness([null, null], week(56))!.sleepMin).toBeNull();
  });
});

describe('overlapping sessions from one source (limelog#277)', () => {
  const night = (from: string, to: string, stages?: Array<[string, string, string]>) => ({
    startTime: `2026-12-${from}:00`, endTime: `2026-12-${to}:00`,
    stages: stages?.map(([a, b, stage]) => ({ startTime: `2026-12-${a}:00`, endTime: `2026-12-${b}:00`, stage })),
    metadata: { dataOrigin: SAMSUNG_HEALTH },
  });

  it('count their shared time once', () => {
    expect(sleepPerNight([night('01T23:00', '02T07:00'), night('01T23:30', '02T06:30')], ['2026-12-02'])).toEqual([480]);
    expect(sleepPerNight([night('01T23:00', '02T03:00'), night('02T02:00', '02T06:00')], ['2026-12-02'])).toEqual([420]);
  });

  it('keep the awake time a staged session recorded', () => {
    const staged = night('01T23:00', '02T07:00', [
      ['01T23:00', '02T03:00', 'SLEEP_STAGE_LIGHT'], ['02T03:00', '02T04:00', 'SLEEP_STAGE_AWAKE'],
      ['02T04:00', '02T07:00', 'SLEEP_STAGE_DEEP'],
    ]);
    expect(sleepPerNight([staged, night('01T23:00', '02T07:30')], ['2026-12-02'])).toEqual([450]);
  });
});

describe('naps (limelog#278)', () => {
  const at = (from: string, to: string) => ({
    startTime: `2026-12-${from}:00`, endTime: `2026-12-${to}:00`, metadata: { dataOrigin: SAMSUNG_HEALTH },
  });

  it('are not added to the night', () => {
    expect(sleepPerNight([at('01T23:00', '02T05:00'), at('02T14:00', '02T15:00')], ['2026-12-02'])).toEqual([360]);
  });

  it('but a night split by a short waking is still one night', () => {
    expect(sleepPerNight([at('01T23:00', '02T03:00'), at('02T05:00', '02T07:00')], ['2026-12-02'])).toEqual([360]);
  });
});

describe('a day with only a nap (limelog#324)', () => {
  const at = (from: string, to: string, origin = SAMSUNG_HEALTH) => ({
    startTime: `2026-12-${from}:00`, endTime: `2026-12-${to}:00`, metadata: { dataOrigin: origin },
  });
  const night = (...sessions: ReturnType<typeof at>[]) => sleepPerNight(sessions, ['2026-12-02'])[0];

  it('has no night recorded', () => {
    expect(night(at('02T14:00', '02T14:40'))).toBeNull();
    expect(night(at('02T14:00', '02T16:59'))).toBeNull();
    expect(night(at('02T12:00', '02T15:00'))).toBe(180);
  });

  it('but a broken night with other sleep that day still counts', () => {
    expect(night(at('02T00:00', '02T02:00'), at('02T06:00', '02T07:00'))).toBe(120);
  });

  it('and a nap from the preferred source does not hide another one’s night', () => {
    expect(night(at('02T14:00', '02T14:40'), at('01T23:00', '02T06:00', 'other'))).toBe(420);
  });
});

describe('a short night against a nap, by the time of day (limelog#336)', () => {
  const at = (from: string, to: string) => ({
    startTime: `2026-12-${from}:00`, endTime: `2026-12-${to}:00`, metadata: { dataOrigin: SAMSUNG_HEALTH },
  });
  const night = (...sessions: ReturnType<typeof at>[]) => sleepPerNight(sessions, ['2026-12-02'])[0];

  it('two naps are not a night', () => {
    expect(night(at('02T10:00', '02T10:30'), at('02T15:00', '02T15:40'))).toBeNull();
  });

  it('a short night is one, begun in the evening or at night', () => {
    expect(night(at('02T03:00', '02T05:50'))).toBe(170);
    expect(night(at('02T05:30', '02T06:30'))).toBe(60);
    expect(night(at('01T23:00', '02T00:30'))).toBe(90);
  });

  it('a longer daytime nap does not stand in for it', () => {
    expect(night(at('02T03:00', '02T04:00'), at('02T14:00', '02T16:00'))).toBe(60);
  });

  it('a long daytime sleep is still the night, for someone who works nights', () => {
    expect(night(at('02T09:00', '02T14:00'))).toBe(300);
  });

  it('goes by the clock where the sleeper was, when the record says', () => {
    // 12:00 UTC is midnight at +12 and early afternoon at +01.
    const nap = (startZoneOffset: string) => sleepPerNight([{
      startTime: '2026-12-02T12:00:00Z', endTime: '2026-12-02T12:50:00Z', startZoneOffset,
    }], [localDateKey('2026-12-02T12:50:00Z')])[0];
    expect([nap('+12:00'), nap('+01:00'), nap('-09:30')]).toEqual([50, null, 50]);
  });
});
