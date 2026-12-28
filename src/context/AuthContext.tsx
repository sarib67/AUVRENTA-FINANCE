import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiClient } from '../api/client';
import { wsService } from '../api/websocket';
import type { OtpChallenge, User, Workspace } from '../types';
import { useTheme } from './ThemeContext';

export type LoginResult =
  | { otpRequired: true; challenge: OtpChallenge }
  | { otpRequired: false; user: User };

export type VerifyOtpResult =
  | { authenticated: true; user: User }
  | { authenticated: false; resetToken: string; challengeToken: string };

interface AuthContextValue {
  user: User | null;
  workspace: Workspace | null;
  workspaces: Workspace[];
  loading: boolean;
  login: (
    email: string,
    password: string,
    options?: { remember_me?: boolean; website_url?: string; form_started_at?: number }
  ) => Promise<LoginResult>;
  loginDemo: (meta?: { website_url?: string; form_started_at?: number }) => Promise<void>;
  register: (payload: {
    email: string;
    password: string;
    confirm_password?: string;
    full_name: string;
    workspace_name?: string;
    company_name?: string;
    remember_me?: boolean;
    website_url?: string;
    form_started_at?: number;
  }) => Promise<OtpChallenge>;
  verifyOtp: (payload: {
    challenge_token: string;
    otp: string;
    purpose?: 'register_workspace' | 'login' | 'forgot_password';
    remember_me?: boolean;
    trust_device?: boolean;
    deferSessionState?: boolean;
  }) => Promise<VerifyOtpResult & { access_token?: string; workspace?: Workspace | null }>;
  finalizeDeferredSession: (token: string, nextUser: User, nextWorkspace?: Workspace | null) => void;
  resendOtp: (challengeToken: string) => Promise<OtpChallenge>;
  changeRegistrationEmail: (challengeToken: string, newEmail: string) => Promise<OtpChallenge>;
  forgotPassword: (email: string) => Promise<OtpChallenge>;
  resetPassword: (payload: { challenge_token: string; reset_token: string; new_password: string }) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  switchWorkspace: (workspaceId: number) => Promise<void>;
  createWorkspace: (name: string) => Promise<Workspace>;
  updateUserLocal: (user: User) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);
  const { setMode } = useTheme();

  const loadWorkspaces = useCallback(async () => {
    try {
      const data = await apiClient.get<{ workspaces: Workspace[] }>('/workspaces');
      setWorkspaces(data.workspaces);
      const current = data.workspaces.find((w) => w.is_current === 1) || data.workspaces[0] || null;
      if (current) setWorkspace(current);
    } catch {
      // Ignore if unauthenticated
    }
  }, []);

  const handleSessionEstablished = useCallback(
    (token: string, nextUser: User, nextWorkspace?: Workspace | null) => {
      apiClient.setToken(token);
      setUser(nextUser);
      if (nextWorkspace) setWorkspace(nextWorkspace);
      wsService.connect(token);
      if (nextUser.animation_enabled === 0) {
        document.documentElement.classList.add('reduce-motion');
      } else {
        document.documentElement.classList.remove('reduce-motion');
      }
      if (
        nextUser.theme_preference === 'light' ||
        nextUser.theme_preference === 'dark' ||
        nextUser.theme_preference === 'system'
      ) {
        if (!window.localStorage.getItem('aurelis_theme_mode')) {
          setMode(nextUser.theme_preference);
        }
      }
      void loadWorkspaces();
    },
    [loadWorkspaces, setMode]
  );

  useEffect(() => {
    apiClient.setUnauthorizedHandler(() => {
      apiClient.clearCache();
      wsService.disconnect();
      setUser(null);
      setWorkspace(null);
      setWorkspaces([]);
    });

    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/v1/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        });
        if (res.ok && active) {
          const data = (await res.json()) as { access_token?: string | null; user?: User | null; workspace?: Workspace | null };
          if (data.access_token && data.user) {
            handleSessionEstablished(data.access_token, data.user, data.workspace);
          }
        }
      } catch {
        // No existing refresh session
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      wsService.disconnect();
    };
  }, [handleSessionEstablished]);

  const login = async (
    email: string,
    password: string,
    options?: { remember_me?: boolean; website_url?: string; form_started_at?: number }
  ): Promise<LoginResult> => {
    const data = await apiClient.post<
      | (OtpChallenge & { otp_required: true })
      | { otp_required: false; access_token: string; user: User; workspace?: Workspace | null }
    >('/auth/login', {
      email,
      password,
      ...options,
    });

    if (data.otp_required === false && 'access_token' in data) {
      handleSessionEstablished(data.access_token, data.user, data.workspace);
      return { otpRequired: false, user: data.user };
    }

    return { otpRequired: true, challenge: data as OtpChallenge };
  };

  const loginDemo = async (meta?: { website_url?: string; form_started_at?: number }) => {
    const data = await apiClient.post<{ access_token: string; user: User; workspace?: Workspace | null }>(
      '/auth/demo',
      meta || {}
    );
    handleSessionEstablished(data.access_token, data.user, data.workspace);
  };

  const register = async (payload: {
    email: string;
    password: string;
    confirm_password?: string;
    full_name: string;
    workspace_name?: string;
    company_name?: string;
    remember_me?: boolean;
    website_url?: string;
    form_started_at?: number;
  }): Promise<OtpChallenge> => {
    return apiClient.post<OtpChallenge>('/auth/register', payload);
  };

  const verifyOtp = async (payload: {
    challenge_token: string;
    otp: string;
    purpose?: 'register_workspace' | 'login' | 'forgot_password';
    remember_me?: boolean;
    trust_device?: boolean;
    deferSessionState?: boolean;
  }) => {
    const { deferSessionState, ...body } = payload;
    const data = await apiClient.post<{
      authenticated: boolean;
      verified?: boolean;
      access_token?: string;
      user?: User;
      workspace?: Workspace | null;
      reset_token?: string;
      challenge_token?: string;
    }>('/auth/verify-otp', body);

    if (data.authenticated && data.access_token && data.user) {
      if (!deferSessionState) {
        handleSessionEstablished(data.access_token, data.user, data.workspace);
      }
      return {
        authenticated: true as const,
        user: data.user,
        access_token: data.access_token,
        workspace: data.workspace,
      };
    }

    return {
      authenticated: false as const,
      resetToken: data.reset_token || '',
      challengeToken: data.challenge_token || payload.challenge_token,
    };
  };

  const finalizeDeferredSession = (token: string, nextUser: User, nextWorkspace?: Workspace | null) => {
    handleSessionEstablished(token, nextUser, nextWorkspace);
  };

  const resendOtp = async (challengeToken: string): Promise<OtpChallenge> => {
    return apiClient.post<OtpChallenge>('/auth/resend-otp', { challenge_token: challengeToken });
  };

  const changeRegistrationEmail = async (challengeToken: string, newEmail: string): Promise<OtpChallenge> => {
    return apiClient.post<OtpChallenge>('/auth/change-registration-email', {
      challenge_token: challengeToken,
      new_email: newEmail,
    });
  };

  const forgotPassword = async (email: string): Promise<OtpChallenge> => {
    return apiClient.post<OtpChallenge>('/auth/forgot-password', { email });
  };

  const resetPassword = async (payload: {
    challenge_token: string;
    reset_token: string;
    new_password: string;
  }): Promise<void> => {
    await apiClient.post('/auth/reset-password', payload);
  };

  const logout = async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // Ignore logout network error
    }
    apiClient.setToken(null);
    apiClient.clearCache();
    wsService.disconnect();
    setUser(null);
    setWorkspace(null);
    setWorkspaces([]);
  };

  const refreshUser = async () => {
    const data = await apiClient.get<{ user: User; workspace?: Workspace | null }>('/auth/me');
    setUser(data.user);
    if (data.workspace) setWorkspace(data.workspace);
  };

  const switchWorkspace = async (workspaceId: number) => {
    const data = await apiClient.put<{ workspace: Workspace }>(`/workspaces/${workspaceId}/select`, {});
    apiClient.clearCache();
    setWorkspace(data.workspace);
    setUser((prev) => (prev ? { ...prev, company_name: data.workspace.name } : prev));
    await loadWorkspaces();
  };

  const createWorkspace = async (name: string): Promise<Workspace> => {
    const data = await apiClient.post<{ workspace: Workspace }>('/workspaces', { name });
    apiClient.clearCache();
    setWorkspace(data.workspace);
    setUser((prev) => (prev ? { ...prev, company_name: data.workspace.name } : prev));
    await loadWorkspaces();
    return data.workspace;
  };

  const updateUserLocal = (nextUser: User) => {
    setUser(nextUser);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        workspace,
        workspaces,
        loading,
        login,
        loginDemo,
        register,
        verifyOtp,
        finalizeDeferredSession,
        resendOtp,
        changeRegistrationEmail,
        forgotPassword,
        resetPassword,
        logout,
        refreshUser,
        refreshWorkspaces: loadWorkspaces,
        switchWorkspace,
        createWorkspace,
        updateUserLocal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
