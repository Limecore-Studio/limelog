// v1.23 (limecore#136) — an account deletion waiting out its 7 days.
//
// delete-account no longer erases at once: it writes a `pending_deletions`
// row (user_id, requested_at, erase_after) and a daily job erases the
// accounts whose row is still there after erase_after. RLS lets a user SELECT
// and DELETE their own row only (no INSERT/UPDATE: only the function writes
// it), so deleting the row is the whole of Cancel. Any of the three apps can
// do it; the banner (PendingDeletionBanner) offers it on sign-in and resume.
//
// Read failures are "no pending deletion", on purpose: this ships before the
// table exists (PostgREST answers 404 / PGRST205 for an unknown table), and a
// banner that cannot be read must not stand between the user and the app.
// Signing in does not cancel anything by itself.

import { supabase, isNexusConfigured } from './supabase';

export interface PendingDeletion {
  eraseAfter: string;
}

export async function readPendingDeletion(userId: string): Promise<PendingDeletion | null> {
  if (!isNexusConfigured || !userId) return null;
  try {
    const { data, error } = await supabase
      .from('pending_deletions')
      .select('erase_after')
      .eq('user_id', userId)
      .maybeSingle();
    if (error || !data) return null;
    const eraseAfter = (data as { erase_after?: unknown }).erase_after;
    return typeof eraseAfter === 'string' ? { eraseAfter } : null;
  } catch {
    return null;
  }
}

/** Cancel: delete the user's own row. Throws when the server refuses, so the
 *  banner stays up and says so. A row already gone counts as cancelled. */
export async function cancelPendingDeletion(userId: string): Promise<void> {
  const { error } = await supabase.from('pending_deletions').delete().eq('user_id', userId);
  if (error) throw new Error(error.message || 'Cancel failed');
}

/** The erase date in the app's language, or null for a missing or unreadable
 *  timestamp (the caller then words it without a date). */
export function formatEraseDate(eraseAfter: string | undefined, lang: string): string | null {
  if (!eraseAfter) return null;
  const d = new Date(eraseAfter);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return d.toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}
