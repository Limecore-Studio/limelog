// LimeLog → Nexus push handler.
//
// v1.0–v1.1: this file owned BOTH the push (`pushWorkoutToNexus`) AND the
// retry queue (`pushOrQueue`, `drainPendingQueue`, `wt_nexus_pending`
// localStorage). v1.2 split the queue out to `lib/outbox.ts` — that's where
// persistence, single-flight, attempt cap, and online/visibility re-triggers
// now live. The legacy `wt_nexus_pending` key is auto-migrated by outbox.ts
// on first load.
//
// This file is now just the handler + the payload mapper. Call sites use
// `enqueue('upsert_workout_session', payload)` from outbox.ts instead of the
// removed `pushOrQueue` wrapper.

import { wholeReps } from './wholeReps';
import { supabase, isNexusConfigured } from './supabase';
import type { SessionLog } from '@/types/logging';
import { sessionMoment, localParts } from '@/lib/sessionMoment';
import type { Exercise, SessionTemplate } from '@/types/program';
import { healthAllowed, HEALTH_BODY_COLUMNS, HEALTH_SESSION_COLUMNS } from './healthConsent';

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
    sessionType: session?.name ?? log.activityType ?? 'workout',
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

/**
 * Deterministic UUID for the set at `index` of `sessionId` (limelog#28).
 * SHA-256 of the pair, shaped as an RFC 4122 version-8 ("custom") UUID so the
 * `uuid` column accepts it. Session ids are unique per workout, so two
 * sessions — or two users — never share a set id.
 */
export async function setRowId(sessionId: string, index: number): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`limelog-set:${sessionId}:${index}`)),
  ).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80; // version 8
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** v1.22 (limelog#118) — true when the stored row carries a newer stamp than
 *  the one sent, i.e. the LWW guard kept the stored row. An accepted write
 *  stores the sent stamp, or an earlier one when the server clamped a stamp
 *  from the future. No row (or no stamp) is not proof of a rejection, so it
 *  counts as accepted, as every push did before. */
export function sessionRejected(stored: unknown, sentStamp: string): boolean {
  const row = Array.isArray(stored) ? stored[0] : stored;
  const at = (row as { updated_at?: unknown } | null | undefined)?.updated_at;
  if (typeof at !== 'string') return false;
  const storedMs = Date.parse(at);
  const sentMs = Date.parse(sentStamp);
  return Number.isFinite(storedMs) && Number.isFinite(sentMs) && storedMs > sentMs;
}

/** v1.18.1 (LimeLog#88) — the session's account changed between the outbox
 *  picking an item and the push asking who is signed in. */
export class AccountChangedError extends Error {
  constructor() {
    super('The signed-in account changed; not sent');
    this.name = 'AccountChangedError';
  }
}

/**
 * The signed-in user, for a push. Throws when there is none, and when the
 * session now belongs to another account than `forUserId` (the account the
 * outbox is sending for). Required on every push, so tsc catches a handler
 * that stops passing it.
 *
 * v1.18.1 (LimeLog#88) — the outbox checks the queue's owner before each item,
 * but each push asks auth-js for the user itself, a network round trip later.
 * A different account signed in between would otherwise get the previous
 * account's item with its own user_id. With the check, the rows carry the
 * outbox's account, and a session switched after it is refused by RLS.
 */
export async function requireSessionUser(forUserId: string) {
  const { data: { user }, error: authErr } = await supabase.auth.getUser();
  if (authErr) throw authErr;
  if (!user) throw new Error('Not signed in to Nexus');
  if (user.id !== forUserId) throw new AccountChangedError();
  return user;
}

/**
 * Push one workout payload to Supabase: upsert the session row, upsert its
 * sets under deterministic ids, then drop the session's other set rows.
 * Idempotent — any number of pushes, sequential or overlapping, converge on
 * the same rows. Throws on any failure; the caller decides whether to retry.
 *
 * Called by:
 *   - outbox.ts dispatch for the `upsert_workout_session` kind (typical path)
 *   - directly during dev/testing if needed
 */
export async function pushWorkoutToNexus(workout: NexusWorkoutPayload, forUserId: string): Promise<string> {
  if (!isNexusConfigured) throw new Error('Nexus not configured');

  const user = await requireSessionUser(forUserId);

  // v1.6.1 — idempotent push, honouring the outbox's UPSERT-style contract.
  // Use the STABLE local session id (not a fresh random one) and UPSERT, so a
  // retry / double-dispatch converges on the same row instead of inserting a
  // duplicate. Sets follow the same rule below (limelog#28).
  const sessionId = workout.sessionId;
  const now = new Date().toISOString();

  const { data: stored, error: sessionErr } = await supabase
    .from('workout_sessions')
    .upsert({
      id: sessionId,
      user_id: user.id,
      session_type: workout.sessionType,
      activity_type: workout.activityType ?? null,
      duration_seconds: workout.durationSeconds ?? null,
      distance_meters: workout.distanceMeters ?? null,
      date: workout.date,
      notes: workout.notes ?? null,
      ai_rpe: workout.aiRpe ?? null,
      ai_mood: workout.aiMood ?? null,
      // v1.22 (limecore#91) — the debrief's pain content only with consent.
      // Left out otherwise, so a row already on the server keeps what it has
      // until the person answers (a withdrawal clears it: clearHealthData).
      ...(healthAllowed()
        ? {
            ai_debrief_raw: workout.aiDebriefRaw ?? null,
            ai_pain_flags: workout.aiPainFlags ?? null,
            ai_note_summary: workout.aiNoteSummary ?? null,
          }
        : {}),
      // The moment the workout was saved, not the moment it was sent — a
      // session saved offline and pushed hours later must not beat an edit
      // made in between on another device (limecore#27, registry P6).
      updated_at: workout.updatedAt ?? now,
    })
    .select('updated_at');
  if (sessionErr) throw sessionErr;

  // v1.22 (limelog#118) — the server's LWW guard (set_updated_at) keeps the
  // stored row when this payload is older, and RETURNING then hands back the
  // stored, newer stamp. The sets below belong to that rejected, older save:
  // writing them, and above all deleting every set not in them, would cut a
  // finished workout back to an earlier set list. So they are skipped too.
  //
  // RETURNING is usually EMPTY on a rejection: the LWW guard returns OLD, and
  // `zz_skip_noop_update` (which fires after it, by name) then sees nothing
  // changed and skips the row. A real no-op re-push is skipped the same way.
  // So an empty reply is settled by reading the stored stamp: newer than the
  // one sent is a rejection; older or equal is the no-op, and goes on.
  if (workout.updatedAt) {
    let row: unknown = stored;
    if (!Array.isArray(stored) || stored.length === 0) {
      const { data, error } = await supabase.from('workout_sessions').select('updated_at').eq('id', sessionId);
      if (error) throw error;
      row = data;
    }
    if (sessionRejected(row, workout.updatedAt)) return sessionId;
  }

  // Limekana/limelog#28 — sets are written idempotently. The old
  // delete-everything-then-insert-fresh-uuids shape multiplied rows whenever
  // two pushes of one session overlapped (5 parallel pushes → 5 copies, seen in
  // production), and a failed insert after the delete left the session empty.
  //
  // Each set now has an id derived from (session, position), so any number of
  // pushes of the same workout upsert the SAME rows. Only after that succeeds
  // are this session's other rows removed — sets the user deleted, and the
  // random-id duplicates older versions left behind, which a re-push therefore
  // also cleans up.
  const setRows = await Promise.all(workout.sets.map(async (s, i) => ({
    id: await setRowId(sessionId, i),
    user_id: user.id,
    session_id: sessionId,
    exercise: s.exercise,
    weight_kg: s.weightKg ?? null,
    // limelog#295: the column is an integer. A fraction saved by an older
    // build, possibly in a payload already queued, would be refused for ever.
    reps: s.reps == null ? null : wholeReps(s.reps),
    rpe: s.rpe ?? null,
  })));

  if (setRows.length > 0) {
    const { error: setsErr } = await supabase.from('workout_sets').upsert(setRows);
    if (setsErr) throw setsErr;
  }

  let clear = supabase.from('workout_sets').delete().eq('session_id', sessionId);
  if (setRows.length > 0) clear = clear.not('id', 'in', `(${setRows.map((r) => r.id).join(',')})`);
  const { error: clearErr } = await clear;
  if (clearErr) throw clearErr;

  return sessionId;
}

// ── v1.2 Body Metrics push ────────────────────────────────────────────────
//
// Upsert by (user_id, date) — the UNIQUE constraint at the DB lets us write
// a fresh row OR overwrite an existing one for the same day in a single
// statement. Useful when the user weighs themselves in the morning, logs
// it, then edits later that day to add measurements.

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

// v1.19 (LL#104) — the columns added by 20261023_body_metrics_scale.sql.
const SCALE_COLUMNS = ['height_cm', 'body_fat_pct', 'water_pct', 'protein_pct', 'bmr_kcal', 'visceral_fat', 'bone_mass_kg', 'muscle_mass_kg', 'body_age'];

export async function pushBodyMetricToNexus(p: NexusBodyMetricPayload, forUserId: string): Promise<void> {
  if (!isNexusConfigured) throw new Error('Nexus not configured');
  const user = await requireSessionUser(forUserId);

  // v1.18.1 (LimeLog#76): two devices that log the same day hold the row
  // under different local ids. Upserting on (user_id, date) while sending
  // `id` rewrote the row's primary key to the second device's id, so the
  // first device's delete by id then matched nothing, and every field the
  // second device had not set was written as null. Now the day's row is
  // updated in place with only the fields this device has, and inserted
  // (with this device's id, as the column has no default) only when there
  // is none. An update that matches no row, or changes nothing (the no-op
  // guard skips it), falls through to an insert that does nothing if the
  // day's row exists.
  const fields: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const set = (col: string, v: number | string | null | undefined) => {
    if (v !== undefined) fields[col] = v;
  };
  set('weight_kg', p.weightKg);
  set('chest_cm', p.chestCm);
  set('waist_cm', p.waistCm);
  set('hips_cm', p.hipsCm);
  set('arms_cm', p.armsCm);
  set('legs_cm', p.legsCm);
  set('height_cm', p.heightCm);
  set('body_fat_pct', p.bodyFatPct);
  set('water_pct', p.waterPct);
  set('protein_pct', p.proteinPct);
  set('bmr_kcal', p.bmrKcal);
  set('visceral_fat', p.visceralFat);
  set('bone_mass_kg', p.boneMassKg);
  set('muscle_mass_kg', p.muscleMassKg);
  set('body_age', p.bodyAge);
  set('notes', p.notes);
  // v1.22 (limecore#91) — the body-composition readings only with consent;
  // at send time, so items queued before this version are covered too.
  if (!healthAllowed()) for (const c of HEALTH_BODY_COLUMNS) delete fields[c];

  let { data, error } = await supabase
    .from('body_metrics')
    .update(fields)
    .eq('user_id', user.id)
    .eq('date', p.date)
    .select('id');
  // v1.19 (LL#104) — before the migration is applied, PostgREST refuses the
  // new columns (PGRST204, or 42703 from Postgres). Retry without them so the
  // day's weight still lands instead of the item retrying for ever; the scale
  // readings stay on the device until the columns exist.
  if (error && (error.code === 'PGRST204' || error.code === '42703')) {
    for (const c of SCALE_COLUMNS) delete fields[c];
    ({ data, error } = await supabase
      .from('body_metrics')
      .update(fields)
      .eq('user_id', user.id)
      .eq('date', p.date)
      .select('id'));
  }
  if (error) throw error;
  if (data && data.length > 0) return;
  const { error: insertError } = await supabase
    .from('body_metrics')
    .upsert({ id: p.id, user_id: user.id, date: p.date, ...fields }, { onConflict: 'user_id,date', ignoreDuplicates: true });
  if (insertError) throw insertError;
}

/** v1.22 (limecore#91) — consent withdrawn: the health columns of this
 *  account's rows are set to null on the server. Only rows that hold any, so
 *  the rest keep their stamps. The rows themselves (weight, girths, the
 *  workout) stay, and the device keeps its own copy. */
export async function clearHealthDataInNexus(forUserId: string): Promise<void> {
  if (!isNexusConfigured) throw new Error('Nexus not configured');
  const user = await requireSessionUser(forUserId);
  const now = new Date().toISOString();
  const nulls = (cols: readonly string[]) => Object.fromEntries(cols.map((c) => [c, null]));
  const any = (cols: readonly string[]) => cols.map((c) => `${c}.not.is.null`).join(',');
  const body = await supabase
    .from('body_metrics')
    .update({ ...nulls(HEALTH_BODY_COLUMNS), updated_at: now })
    .eq('user_id', user.id)
    .or(any(HEALTH_BODY_COLUMNS));
  // Before the scale migration the columns do not exist: nothing to clear.
  if (body.error && body.error.code !== 'PGRST204' && body.error.code !== '42703') throw body.error;
  const sessions = await supabase
    .from('workout_sessions')
    .update({ ...nulls(HEALTH_SESSION_COLUMNS), updated_at: now })
    .eq('user_id', user.id)
    .or(any(HEALTH_SESSION_COLUMNS));
  if (sessions.error) throw sessions.error;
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
export async function pushSessionDebriefToNexus(p: NexusSessionDebriefPayload, forUserId: string): Promise<void> {
  if (!isNexusConfigured) throw new Error('Nexus not configured');
  const user = await requireSessionUser(forUserId);
  if (!healthAllowed()) return;
  const { error } = await supabase
    .from('workout_sessions')
    .update({
      ai_debrief_raw: p.aiDebriefRaw,
      ai_pain_flags: p.aiPainFlags,
      ai_note_summary: p.aiNoteSummary,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', user.id)
    .eq('id', p.sessionId);
  if (error) throw error;
}

/** v1.18.1 (LimeLog#76): by day, as the row may carry another device's id
 *  (see pushBodyMetricToNexus). A delete queued by an older build carries no
 *  date and still goes by id. */
export async function deleteBodyMetricFromNexus(id: string, date: string | undefined, forUserId: string): Promise<void> {
  if (!isNexusConfigured) throw new Error('Nexus not configured');
  if (!date) {
    // v1.18.1 (LimeLog#88) — the account is checked on this path too.
    await requireSessionUser(forUserId);
    const { error } = await supabase.from('body_metrics').delete().eq('id', id);
    if (error) throw error;
    return;
  }
  const user = await requireSessionUser(forUserId);
  const { error } = await supabase.from('body_metrics').delete().eq('user_id', user.id).eq('date', date);
  if (error) throw error;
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

export async function pushFeedbackToNexus(p: NexusFeedbackPayload, forUserId: string): Promise<void> {
  if (!isNexusConfigured) throw new Error('Nexus not configured');
  const user = await requireSessionUser(forUserId);

  const { error } = await supabase.from('feedback').insert({
    id: p.id,
    user_id: user.id,
    app: 'limelog',
    app_version: p.appVersion || null,
    platform: p.platform || null,
    category: p.category,
    rating: p.rating,
    message: p.message,
  });
  if (error && (error as { code?: string }).code !== '23505') throw error;
}

// ── retention (v1.12 Item 0) ─────────────────────────────────────────────────

export interface NexusAppOpenPayload {
  appVersion: string;
  platform: string;
  /** The user's own calendar date (YYYY-MM-DD), never the UTC one. */
  openedOn: string;
}

/**
 * Record that the user opened LimeLog today.
 *
 * Retention across the suite was previously inferred from content-row
 * timestamps and `auth.users.last_sign_in_at`; the latter moves on a silent
 * token refresh, so it recorded that the client woke up rather than that the
 * person came back.
 *
 * `app_opens`'s primary key is (user_id, app, opened_on), so this is idempotent
 * by construction — the caller upserts on every foreground and the database
 * collapses same-day repeats.
 */
export async function pushAppOpenToNexus(p: NexusAppOpenPayload, forUserId: string): Promise<void> {
  if (!isNexusConfigured) throw new Error('Nexus not configured');
  const user = await requireSessionUser(forUserId);

  const { error } = await supabase.from('app_opens').upsert({
    user_id: user.id,
    app: 'limelog',
    app_version: p.appVersion || null,
    platform: p.platform || null,
    opened_on: p.openedOn,
  }, { onConflict: 'user_id,app,opened_on' });
  if (error) throw error;
}

export async function pushExercisePRToNexus(p: NexusExercisePRPayload, forUserId: string): Promise<void> {
  if (!isNexusConfigured) throw new Error('Nexus not configured');
  const user = await requireSessionUser(forUserId);

  const row = {
    id: p.id,
    user_id: user.id,
    exercise_id: p.exerciseId,
    exercise_name: p.exerciseName,
    weight_kg: p.weightKg,
    reps: wholeReps(p.reps),
    one_rep_max_kg: p.oneRepMaxKg,
    session_id: p.sessionId,
    pr_date: p.date,
  };
  const { error } = await supabase.from('exercise_prs').upsert(row);
  if (error) throw error;
}

// v1.18.1 (LimeLog#72) — retract a PR whose workout was undone or discarded.
// Before this a PR row was permanent: a typo'd 1000 kg, fixed after Undo, left
// a phantom PR every later lift was measured against. A hard delete by id, the
// same as `deleteBodyMetricFromNexus`: the row carries no `deleted_at` or
// `updated_at` in anything LimeLog writes, nothing pulls PRs back down, and a
// re-finalize mints a fresh id, so there is nothing for a tombstone to guard.
// Matching no row (a PR that never reached the cloud) is a no-op.
// Since the v1.18.1 merge it checks the account like every other outbox
// handler (LimeLog#88): a retraction queued by one account never runs as another.
export async function deleteExercisePRFromNexus(id: string, forUserId: string): Promise<void> {
  if (!isNexusConfigured) throw new Error('Nexus not configured');
  await requireSessionUser(forUserId);
  const { error } = await supabase.from('exercise_prs').delete().eq('id', id);
  if (error) throw error;
}
