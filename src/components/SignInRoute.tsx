import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { FirstLaunchAuth } from '@/components/FirstLaunchAuth';
import { useNexusStore } from '@/store/nexusStore';

// limelog#352 — the sign-in screens, opened from Settings > Account by someone
// using the app without an account. Signed in, there is nothing left to show.
export function SignInRoute() {
  const userId = useNexusStore((s) => s.userId);
  const navigate = useNavigate();
  const fromSettings = useLocation().key !== 'default';
  const close = () => (fromSettings ? navigate(-1) : navigate('/profile', { replace: true }));
  if (userId) return <Navigate to="/profile?section=account" replace />;
  return <FirstLaunchAuth onContinue={close} onClose={close} />;
}
