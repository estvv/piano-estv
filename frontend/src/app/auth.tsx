import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../lib/api';
import { setGuest } from '../lib/guest';
import { DEFAULT_LOGIN, goToLogin, logoutUrl } from '../lib/sso';

export interface User {
  id: number;
  username: string;
  display_name: string;
  is_admin: boolean;
  avatar_url: string | null;
}

interface AuthState {
  user: User | null;
  loading: boolean;
  // Signed in on estv, but this account may not open piano.
  denied: boolean;
  refresh(): Promise<void>;
  // Sign-in and sign-out happen on auth-estv (single sign-on): both leave the page.
  login(from?: string): void;
  logout(): void;
}

const RETRIES = 10;
const RETRY_MS = 1500;

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [loginUrl, setLoginUrl] = useState(DEFAULT_LOGIN);

  const refresh = useCallback(async () => {
    // The server restarting, or no network, is no logging out: asked again, for a while.
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
        if (!res.ok) throw new ApiError(`Erreur ${res.status}`, res.status);
        const { data: me, denied: refused, login } = (await res.json()) as { data: User | null; denied?: boolean; login?: string };
        setGuest(!me);
        setUser(me);
        setDenied(!!refused);
        if (login) setLoginUrl(login);
        break;
      } catch (e) {
        const down = !(e instanceof ApiError) || e.status >= 500;
        if (!down || attempt >= RETRIES) {
          setGuest(true);
          setUser(null);
          break;
        }
        await new Promise((r) => setTimeout(r, RETRY_MS));
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => void refresh(), [refresh]);

  const login = useCallback((from = '/') => {
    goToLogin({ login: loginUrl, denied, next: new URL(from, window.location.origin).href });
  }, [loginUrl, denied]);

  const logout = useCallback(() => {
    window.location.assign(logoutUrl());
  }, []);

  return <AuthContext.Provider value={{ user, loading, denied, refresh, login, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
