/**
 * Authentication context.
 *
 * Holds the signed-in user, the shop profile and the session token. The token
 * is persisted in localStorage so a page reload keeps the user signed in, and
 * mirrored into an httpOnly cookie by the API.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { apiRequest, ApiError, getStoredToken, setStoredToken } from '@/lib/apiClient';
import type { AuthUser, LoginResponse, ShopProfile } from '@wholesale/types';

interface AuthContextValue {
  user: AuthUser | null;
  shop: ShopProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  setShop: (shop: ShopProfile) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [shop, setShop] = useState<ShopProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadSession = useCallback(async () => {
    if (!getStoredToken()) {
      setIsLoading(false);
      return;
    }
    try {
      const response = await apiRequest<{ data: { user: AuthUser; shop: ShopProfile } }>('/auth/me');
      setUser(response.data.user);
      setShop(response.data.shop);
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 401 || caught.status === 403)) {
        setStoredToken(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const signIn = useCallback(async (email: string, password: string) => {
    setError(null);
    const response = await apiRequest<{ data: LoginResponse }>('/auth/login', {
      method: 'POST',
      body: { email, password },
      anonymous: true,
    });
    setStoredToken(response.data.token);
    setUser(response.data.user);
    setShop(response.data.shop);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      /* Signing out locally is enough even if the server call fails. */
    }
    setStoredToken(null);
    setUser(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    const response = await apiRequest<{ data: { user: AuthUser; shop: ShopProfile } }>('/auth/me');
    setUser(response.data.user);
    setShop(response.data.shop);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      shop,
      isAuthenticated: Boolean(user),
      isLoading,
      error,
      signIn,
      signOut,
      refreshProfile,
      setShop,
    }),
    [user, shop, isLoading, error, signIn, signOut, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return context;
}
