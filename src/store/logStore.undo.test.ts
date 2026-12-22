// @vitest-environment jsdom
// limelog#333 (Undo keeps the day) and #334 (an undone workout stays in reach).
import { afterEach, describe, expect, it } from 'vitest';
import { useLogStore } from './logStore';
import { useProgramStore } from './programStore';
import { mapSessionLogToNexus } from '@/lib/nexusSync';
import { resumableLogs, staleUnfinishedLogs } from '@/lib/todaySessions';
import { exerciseSessions } from '@/lib/coach/history';
import { lastWeeks, weeklyVolume } from '@/lib/coach/volume';
import { localDateKey } from '@/utils/localDate';
import type { SessionLog } from '@/types/logging';

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const squat = { id: 'sq', name: 'Back Squat', primaryMuscle: 'Quads' } as never;

function seed(startedDaysAgo: number, completed = true): SessionLog {
  const log: SessionLog = {
    id: 'log', sessionTemplateId: 's', programId: 'p', loggedAt: ago(startedDaysAgo),
    finalizedAt: ago(startedDaysAgo - 0.04), perceivedFatigue: null,
    sets: [{ id: 'x', sessionLogId: 'log', exerciseId: 'sq', setNumber: 1, weightKg: 100, reps: 5, rpe: null, completed }],
  };
  useProgramStore.setState({ programs: [], exercises: [squat] });
  useLogStore.setState({ sessionLogs: [log], exercisePRs: [], stallFlags: [] });
  return log;
}
const current = () => useLogStore.getState().sessionLogs[0];
const cloudDate = () => mapSessionLogToNexus(current(), undefined, []).date;

afterEach(() => localStorage.clear());

describe('a workout finished again after Undo (limelog#333)', () => {
  it('keeps the day it was done, through a second Undo and sets added later', () => {
    const { finalizedAt } = seed(8);
    const day = localDateKey(finalizedAt!);
    for (let round = 0; round < 2; round++) {
      useLogStore.getState().unfinalizeSession('log');
      // While it is open too: an added set is pushed under the same day.
      expect(cloudDate()).toBe(day);
      useLogStore.getState().logSet('log', { exerciseId: 'sq', setNumber: round + 2, weightKg: 100, reps: 5, rpe: null, completed: true });
      useLogStore.getState().finalizeSession('log');
      expect([current().finalizedAt, cloudDate()]).toEqual([finalizedAt, day]);
    }
    expect(current().sets).toHaveLength(3);
    expect(exerciseSessions(useLogStore.getState().sessionLogs, 'sq')[0].date).toBe(day);
    const week = lastWeeks(new Date(finalizedAt!), 1);
    expect(weeklyVolume(useLogStore.getState().sessionLogs, [squat], week).quads).toEqual([3]);
    expect(useLogStore.getState().exercisePRs.map((p) => p.date)).toEqual([localDateKey(current().loggedAt)]);
  });

  it('a workout never undone is finished now', () => {
    seed(1);
    useLogStore.setState({ sessionLogs: [{ ...current(), finalizedAt: undefined }] });
    useLogStore.getState().finalizeSession('log');
    expect(Date.now() - Date.parse(current().finalizedAt!)).toBeLessThan(5000);
  });

  it('is gone, record and all, when discarded instead', () => {
    seed(1);
    useLogStore.getState().finalizeSession('log');
    useLogStore.getState().unfinalizeSession('log');
    useLogStore.getState().discardSession('log');
    expect([useLogStore.getState().sessionLogs, useLogStore.getState().exercisePRs]).toEqual([[], []]);
  });
});

describe('an undone workout stays in reach (limelog#334)', () => {
  it.each([['no set ticked, started over a day ago', 1.02, false], ['started over a week ago', 8, true]])(
    '%s', (_, days, completed) => {
      seed(days, completed);
      useLogStore.getState().unfinalizeSession('log');
      const logs = useLogStore.getState().sessionLogs;
      for (const later of [0, 30]) {
        const now = new Date(Date.now() + later * 86_400_000);
        expect(resumableLogs(logs, [], now).map((l) => l.id)).toEqual(['log']);
        expect(staleUnfinishedLogs(logs, now)).toEqual([]);
      }
    },
  );
});
