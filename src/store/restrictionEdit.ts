// v1.24 polish (limelog#231): editing a restriction (tap a row). Kept out of
// userStore, which is in the startup chunk; only the lazy InjuryForm imports
// this. Writes the profile the same way the store's own actions do.
import { useUserStore } from '@/store/userStore';
import { storage } from '@/utils/storage';
import type { InjuryRestriction } from '@/types/user';

export function updateRestriction(id: string, patch: Partial<Omit<InjuryRestriction, 'id' | 'createdAt'>>): void {
  const prev = useUserStore.getState().profile;
  const profile = {
    ...prev,
    activeRestrictions: prev.activeRestrictions.map((r) => (r.id === id ? { ...r, ...patch } : r)),
  };
  storage.setProfile(profile);
  useUserStore.setState({ profile });
}
