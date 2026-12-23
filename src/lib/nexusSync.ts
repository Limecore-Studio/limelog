// LimeLog → Nexus push handler.
//
// v1.0–v1.1: this file owned BOTH the push (`pushWorkoutToNexus`) AND the
// retry queue (`pushOrQueue`, `drainPendingQueue`, `wt_nexus_pending`
// localStorage). v1.2 split the queue out to `lib/outbox.ts` — that's where
// persistence, single-flight, attempt cap, and online/visibility re-triggers
// now live. The legacy `wt_nexus_pending` key is auto-migrated by outbox.ts
// on first load.
//
// This file holds the payload types and the workout mapper; the handlers are
// in nexusPush.ts. Call sites use
// `enqueue('upsert_workout_session', payload)` from outbox.ts instead of the
// removed `pushOrQueue` wrapper.

import type { SessionLog } from '@/types/logging';
import { sessionMoment, localParts } from '@/lib/sessionMoment';
import type { Exercise, SessionTemplate } from '@/types/program';

interface NexusSetPayload {
  exercise: string;
  weightKg?: number;
  reps?: number;
  rpe?: number;
}

export interface NexusWorkoutPayload {
  /** v1.16 (limecore#27, registry P6): when this version of the workout was
   *  saved, stamped by `outbox.enqueue`. Absent on items queued by an older
   *  build, which push with the send time as before. */
  updatedAt?: string;
  // v1.6.1 — the LOCAL SessionLog id. Threaded through so the push upserts a
  // stable row instead of minting a fresh random id every dispatch. Without
  // this, an outbox retry / double-dispatch inserted a NEW session each time —
  // one workout became N duplicate cloud sessions (the "6 workouts" bug).
  sessionId: string;
  sessionType: string;
  /** v1.22 (limelog#123): the user's local calendar day, YYYY-MM-DD. */
  date: string;
  notes?: string;
  sets: NexusSetPayload[];
  // v1.9 (Item 4) — cardio. Absent on a strength session, which is exactly what
  // NULL means in `workout_sessions`.
  activityType?: string;
  durationSeconds?: number;
  distanceMeters?: number;
  // v1.4 — optional AI debrief fields (null when not used).
  aiDebriefRaw?: string | null;
  aiRpe?: number | null;
  aiPainFlags?: string[] | null;
  aiMood?: string | null;
  aiNoteSummary?: string | null;
}

export function mapSessionLogToNexus(
  log: SessionLog,
  session: SessionTemplate | undefined,
  exercises: Exercise[],
): NexusWorkoutPayload {
  const exerciseById = new Map(exercises.map((e) => [e.id, e]));

  const sets: NexusSetPayload[] = log.sets
    .filter((s) => s.completed)
    .map((s) => {
      const ex = exerciseById.get(s.exerciseId);
      return {
        exercise: ex?.name ?? 'Unknown exercise',
        weightKg: s.weightKg ?? undefined,
        reps: s.reps ?? undefined,
        rpe: s.rpe ?? undefined,
      };
    });

  return {
    sessionId: log.id,
    // v1.9 — `session_type` is NOT NULL and is what NCC and older LimeLog
    // builds display, so a cardio session puts its activity there rather than
    // falling through to the generic 'workout'. The row then reads sensibly on
    // a client that knows nothing about `activity_type`.
    sessionType: session?.name ?? log.sessionName ?? log.activityType ?? 'workout',
    // v1.19 (LL#103): an activity's own moment, so a back-dated run lands on
    // its day in workout_sessions and in NCC (see sessionMoment).
    // v1.22 (limelog#123): as the user's LOCAL day. The column is a `date`,
    // and Postgres keeps the literal date part of an ISO moment, which is the
    // UTC day: a workout finished at 00:30 in Helsinki or after ~19:00 in New
    // York landed on the wrong day in NCC, which reads it as a local day.
    // Builds before 1.22 still send the ISO moment; their rows keep the UTC
    // day until the session is pushed again.
    date: localParts(new Date(sessionMoment(log))).date,
    notes: log.notes,
    sets,
    activityType: log.activityType,
    durationSeconds: log.durationSeconds,
    distanceMeters: log.distanceMeters,
    aiDebriefRaw: log.aiDebriefRaw ?? null,
    aiRpe: log.aiRpe ?? null,
    aiPainFlags: log.aiPainFlags ?? null,
    aiMood: log.aiMood ?? null,
    aiNoteSummary: log.aiNoteSummary ?? null,
  };
}

/** v1.18.1 (LimeLog#88) — the session's account changed between the outbox
 *  picking an item and the push asking who is signed in. */
export class AccountChangedError extends Error {
  constructor() {
    super('The signed-in account changed; not sent');
    this.name = 'AccountChangedError';
  }
}

export interface NexusBodyMetricPayload {
  id: string;
  date: string;
  // limelog#292: absent leaves the column as it is, null clears it.
  weightKg?: number | null;
  chestCm?: number | null;
  waistCm?: number | null;
  hipsCm?: number | null;
  armsCm?: number | null;
  legsCm?: number | null;
  // v1.19 (LL#104) — smart-scale readings and height. See lib/bodyScale.ts.
  heightCm?: number | null;
  bodyFatPct?: number | null;
  waterPct?: number | null;
  proteinPct?: number | null;
  bmrKcal?: number | null;
  visceralFat?: number | null;
  boneMassKg?: number | null;
  muscleMassKg?: number | null;
  bodyAge?: number | null;
  notes?: string | null;
}

/** v1.22 (limecore#91) — consent given: a debrief recorded before it goes up
 *  on its own, into the workout's row (an update; a workout not on the server
 *  yet carries it when it is pushed). Skipped if consent is gone by the time
 *  it is sent. */
export interface NexusSessionDebriefPayload {
  sessionId: string;
  aiDebriefRaw: string | null;
  aiPainFlags: string[] | null;
  aiNoteSummary: string | null;
}

// v1.6 — Personal Records. Each detected PR is one row; since v1.18.1 a row is
// deleted again when its workout is undone or discarded (LimeLog#72).
// Upsert by primary id keeps retries idempotent (the local PR keeps a stable
// id). All derived from already-pushed workout sets — no new user input.
export interface NexusExercisePRPayload {
  id: string;
  exerciseId: string;
  exerciseName: string;
  weightKg: number;
  reps: number;
  oneRepMaxKg: number;
  sessionId: string;
  date: string;
}

// -- v1.10: in-app feedback ------------------------------------------------
// `id` comes from the caller so an outbox retry files the same report rather
// than a second one. Retry safety is INSERT + duplicate-key check rather than
// UPSERT: `feedback` deliberately has no UPDATE policy, and an UPSERT onto an
// existing row becomes an UPDATE, which RLS would refuse. A 23505 means the
// first attempt landed, so it is success, not an error to surface.
export interface NexusFeedbackPayload {
  id: string;
  category: string;
  rating: number | null;
  message: string;
  appVersion: string;
  platform: string;
}

export interface NexusAppOpenPayload {
  appVersion: string;
  platform: string;
  /** The user's own calendar date (YYYY-MM-DD), never the UTC one. */
  openedOn: string;
}
