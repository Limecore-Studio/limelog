// v1.24 polish (B1): the avatar at the end of every page header. It opens
// Settings. Moved here from Layout's avatar row, which the one-row header
// replaces (about 140 dp back on every page).
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useUserStore } from '@/store/userStore';
import { useNexusStore } from '@/store/nexusStore';

const DEFAULT_PROFILE_NAME = 'Athlete';

function initialsFromWords(parts: string[]): string | null {
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** null when there is nothing to show — the caller renders the silhouette.
 *  Not exported: this module exports only a component (react-refresh). */
function avatarInitials(
  profileName: string,
  userName: string | null,
  userEmail: string | null,
): string | null {
  // Only a *deliberate* local name outranks the account; the stock one does not.
  const chosen = (profileName || '').trim();
  if (chosen && chosen !== DEFAULT_PROFILE_NAME) {
    return initialsFromWords(chosen.split(/\s+/).filter(Boolean));
  }
  const provided = (userName || '').trim();
  if (provided) return initialsFromWords(provided.split(/\s+/).filter(Boolean));

  const local = (userEmail || '').split('@')[0] || '';
  if (!local) return null;
  const parts = local.split(/[.\-_]+/).filter(Boolean);
  return initialsFromWords(parts) || local.slice(0, 2).toUpperCase() || null;
}

/** Anonymous-profile silhouette, matching StudyDesk's. Replaces the "·" this
 *  showed for a nameless guest — the same interpunct StudyDesk removed in
 *  SD-F3 once it was clear half the userbase never signs in and saw it on
 *  every screen. Sized in `em` so it inherits the avatar's type size. */
function GuestAvatar() {
  return (
    <svg
      viewBox="0 0 32 32"
      width="1.15em"
      height="1.15em"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="16" cy="11.5" r="5.5" />
      <path d="M6.5 26.5v-1.8c0-3.1 2.5-5.6 5.6-5.6h7.8c3.1 0 5.6 2.5 5.6 5.6v1.8" />
    </svg>
  );
}

export function HeaderAvatar({ to }: { to: string }) {
  const { t } = useTranslation();
  const name = useUserStore((s) => s.profile.name);
  const userName = useNexusStore((s) => s.userName);
  const userEmail = useNexusStore((s) => s.userEmail);
  const initials = avatarInitials(name, userName, userEmail);
  return (
    <NavLink
      to={to}
      className={({ isActive }) => `app-avatar${isActive ? ' app-avatar--active' : ''}`}
      aria-label={t('nav.profileSettings')}
      title={t('nav.profileSettings')}
    >
      {initials ?? <GuestAvatar />}
    </NavLink>
  );
}
