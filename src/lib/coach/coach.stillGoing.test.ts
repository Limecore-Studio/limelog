// limelog#288 — a workout still going on another device is pulled as finished.
import { describe, expect, it } from 'vitest';
import type { SessionLog } from '@/types/logging';
import { finishedStrength } from './history';

const now = new Date(2026, 11, 23, 18, 0).getTime();
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const log = (over: Partial<SessionLog>): SessionLog => ({
  id: 'w', loggedAt: new Date(2026, 11, 23, 12).toISOString(), finalizedAt: new Date(2026, 11, 23, 12).toISOString(),
  perceivedFatigue: null, sets: [], origin: 'cloud', ...over,
});
const counts = (over: Partial<SessionLog>) => finishedStrength([log(over)], now).length === 1;

describe('a workout from another device', () => {
  it('waits while its sets still come in, and counts once it has been quiet', () => {
    expect(counts({ cloudChangedAt: ago(5) })).toBe(false);
    expect(counts({ cloudChangedAt: ago(59) })).toBe(false);
    expect(counts({ cloudChangedAt: ago(60) })).toBe(true);
  });

  it('waits past midnight too', () => {
    const day = new Date(2026, 11, 22, 12).toISOString();
    expect(counts({ loggedAt: day, finalizedAt: day, cloudChangedAt: ago(5) })).toBe(false);
  });

  it('counts at once when it is older: a changed old row is not a workout in progress', () => {
    const day = new Date(2026, 11, 20, 12).toISOString();
    expect(counts({ loggedAt: day, finalizedAt: day, cloudChangedAt: ago(5) })).toBe(true);
  });

  it('counts when this device does not know when it changed, or made it itself', () => {
    expect(counts({})).toBe(true);
    expect(counts({ origin: undefined, cloudChangedAt: ago(5) })).toBe(true);
  });
});
