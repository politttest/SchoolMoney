import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthResponse, CurrentUser, LoginInput, RegisterInput } from '@schoolmoney/shared';
import { tokenStorage } from '../api/client';
import { endpoints } from '../api/endpoints';
import { qk } from '../api/hooks';

type AuthState = {
  user: CurrentUser | null;
  isLoading: boolean;
  login: (input: LoginInput) => Promise<CurrentUser>;
  register: (input: RegisterInput) => Promise<CurrentUser>;
  logout: () => void;
  isTreasurerOf: (classId: string | undefined) => boolean;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  // Token kept in state so login/logout re-render the route guards immediately.
  const [token, setToken] = useState(() => tokenStorage.get());
  const hasToken = !!token;

  const meQuery = useQuery({
    queryKey: [...qk.me, token],
    queryFn: endpoints.me,
    enabled: hasToken,
    retry: false,
    staleTime: 30_000,
  });

  const finish = useCallback(
    (res: AuthResponse) => {
      tokenStorage.set(res.token);
      qc.setQueryData([...qk.me, res.token], res.user);
      setToken(res.token);
      return res.user;
    },
    [qc],
  );

  const logout = useCallback(() => {
    tokenStorage.clear();
    setToken(null);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    const onUnauthorized = () => logout();
    window.addEventListener('sm:unauthorized', onUnauthorized);
    return () => window.removeEventListener('sm:unauthorized', onUnauthorized);
  }, [logout]);

  const user = (hasToken ? meQuery.data : null) ?? null;

  const value = useMemo<AuthState>(
    () => ({
      user,
      isLoading: hasToken && meQuery.isLoading,
      login: async (input) => finish(await endpoints.login(input)),
      register: async (input) => finish(await endpoints.register(input)),
      logout,
      isTreasurerOf: (classId) => !!classId && !!user?.treasurerOfClassIds.includes(classId),
    }),
    [user, hasToken, meQuery.isLoading, finish, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
