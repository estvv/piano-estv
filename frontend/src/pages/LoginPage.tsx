import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from '../app/auth';

// Sign-in is on auth-estv, shared by every estv app: this page only sends the
// browser there, and back to `from` once signed in.
export function LoginPage() {
  const { user, loading, login } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';

  useEffect(() => {
    if (!loading && !user) login(from);
  }, [loading, user, login, from]);

  if (user) return <Navigate to={from} replace />;
  return null;
}
