import { describe, it, expect, vi } from 'vitest';
import type { Program } from '@/types/program';

// limelog#299 — an exercise added after deletions goes last.
const m = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => m.get(k) ?? null,
  setItem: (k: string, v: string) => void m.set(k, String(v)),
  removeItem: (k: string) => void m.delete(k),
});
const { useProgramStore } = await import('./programStore');

describe('addSessionExercise', () => {
  it('appends after the highest number left', () => {
    const left = { id: 'se-3', sessionId: 's', exerciseId: 'c', orderIndex: 2, targetSets: 3, targetReps: '5' };
    useProgramStore.setState({ programs: [{ id: 'p', sessions: [{ id: 's', exercises: [left] }] }] as unknown as Program[] });
    // What the callers pass: the number of exercises.
    useProgramStore.getState().addSessionExercise('s', { exerciseId: 'd', orderIndex: 1, targetSets: 3, targetReps: '5' });
    const order = [...useProgramStore.getState().programs[0].sessions[0].exercises]
      .sort((a, b) => a.orderIndex - b.orderIndex).map((e) => e.exerciseId);
    expect(order).toEqual(['c', 'd']);
  });
});
