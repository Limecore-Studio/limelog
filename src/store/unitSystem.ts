// v1.24 (limelog#229): the unit system Body shows in, from the one Units
// setting. Its own module so the startup chunk does not carry it: only the
// (lazy) Body components import it.
import { useUserStore } from '@/store/userStore';
import { unitSystemFor, type UnitSystem } from '@/types/bodyMetrics';

export function useUnitSystem(): UnitSystem {
  return useUserStore((s) => unitSystemFor(s.profile.unitPreference));
}
