import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

export type OverlayThemePreset = 'royal' | 'carbon' | 'emerald' | 'crimson';

export interface ManagedAccount {
  id: string;
  slug: string;
  displayName: string;
  brandName: string;
  defaultVenue: string;
  themeColor: string;
  overlayTheme: OverlayThemePreset;
  status: 'active' | 'revoked';
  revokedAt?: string;
  revokedReason?: string;
  createdAt: string;
  updatedAt: string;
  controllerPath: string;
  overlayPath: string;
}

export interface AdminStatus {
  configured: boolean;
  envConfigured: boolean;
  loading: boolean;
  apiUnavailable?: boolean;
  apiError?: string;
  persistentStorage?: boolean;
  platform?: string;
}

export interface CreateAccountInput {
  displayName: string;
  slug: string;
  passcode: string;
  brandName?: string;
  defaultVenue?: string;
  overlayTheme?: OverlayThemePreset;
}

async function parseApiJson<T = any>(res: Response): Promise<T> {
  const raw = await res.text();
  if (!raw || !raw.trim()) {
    throw new Error(`Empty response from server (HTTP ${res.status}).`);
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    if (res.status === 404) {
      throw new Error(
        'Backend API route not found (HTTP 404). Make sure the server or Vercel API functions are deployed.'
      );
    }
    throw new Error(`Unexpected server response (HTTP ${res.status}). Please refresh and try again.`);
  }
}

interface AuthContextType {
  // URL Route Context (/u/<slug> or /)
  accountSlug: string | null;
  accountInfo: ManagedAccount | null;
  accountLoading: boolean;
  accountNotFound: boolean;
  accountToken: string | null;
  accountUnlocked: boolean;
  isAccountRevoked: boolean;
  unlockAccount: (passcode: string) => Promise<ManagedAccount>;
  lockAccount: () => void;
  refreshAccountInfo: () => Promise<void>;
  updateAccountBranding: (data: {
    brandName?: string;
    defaultVenue?: string;
    overlayTheme?: OverlayThemePreset;
  }) => Promise<ManagedAccount | null>;
  navigateToAccount: (slug: string) => void;
  navigateToHome: () => void;

  // Admin Hub Context
  adminStatus: AdminStatus;
  adminToken: string | null;
  adminUnlocked: boolean;
  refreshAdminStatus: () => Promise<void>;
  claimAdminHub: (passcode: string) => Promise<void>;
  unlockAdminHub: (passcode: string) => Promise<void>;
  lockAdminHub: () => void;
  changeAdminPasscode: (currentPasscode: string, newPasscode: string) => Promise<void>;
  fetchAllAccounts: () => Promise<ManagedAccount[]>;
  createManagedAccount: (input: CreateAccountInput) => Promise<ManagedAccount>;
  resetAccountPasscode: (slug: string, passcode: string) => Promise<ManagedAccount>;
  setAccountStatus: (slug: string, status: 'active' | 'revoked', reason?: string) => Promise<ManagedAccount>;
  deleteManagedAccount: (slug: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  accountSlug: null,
  accountInfo: null,
  accountLoading: false,
  accountNotFound: false,
  accountToken: null,
  accountUnlocked: false,
  isAccountRevoked: false,
  unlockAccount: async () => {
    throw new Error('Not initialized');
  },
  lockAccount: () => {},
  refreshAccountInfo: async () => {},
  updateAccountBranding: async () => null,
  navigateToAccount: () => {},
  navigateToHome: () => {},

  adminStatus: { configured: false, envConfigured: false, loading: true },
  adminToken: null,
  adminUnlocked: false,
  refreshAdminStatus: async () => {},
  claimAdminHub: async () => {},
  unlockAdminHub: async () => {},
  lockAdminHub: () => {},
  changeAdminPasscode: async () => {},
  fetchAllAccounts: async () => [],
  createManagedAccount: async () => {
    throw new Error('Not initialized');
  },
  resetAccountPasscode: async () => {
    throw new Error('Not initialized');
  },
  setAccountStatus: async () => {
    throw new Error('Not initialized');
  },
  deleteManagedAccount: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export function parseAccountSlugFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const pathMatch = window.location.pathname.match(/^\/u\/([a-zA-Z0-9_-]+)\/?$/);
  if (pathMatch && pathMatch[1]) {
    return pathMatch[1].toLowerCase().slice(0, 48);
  }
  const params = new URLSearchParams(window.location.search);
  const queryAcc = params.get('account');
  if (queryAcc && /^[a-zA-Z0-9_-]{2,48}$/.test(queryAcc)) {
    return queryAcc.toLowerCase();
  }
  return null;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [accountSlug, setAccountSlug] = useState<string | null>(() => parseAccountSlugFromLocation());
  const [accountInfo, setAccountInfo] = useState<ManagedAccount | null>(null);
  const [accountLoading, setAccountLoading] = useState<boolean>(() => Boolean(parseAccountSlugFromLocation()));
  const [accountNotFound, setAccountNotFound] = useState<boolean>(false);
  // Tokens stay strictly in React memory (never persisted to localStorage or sessionStorage)
  const [accountToken, setAccountToken] = useState<string | null>(null);

  const [adminStatus, setAdminStatus] = useState<AdminStatus>({
    configured: false,
    envConfigured: false,
    loading: true,
    apiUnavailable: false,
  });
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const accountUnlocked = Boolean(accountSlug && accountToken && accountInfo && accountInfo.status !== 'revoked');
  const isAccountRevoked = Boolean(accountInfo?.status === 'revoked');
  const adminUnlocked = Boolean(adminToken);

  // Sync URL slug on browser back/forward
  useEffect(() => {
    const onPopState = () => {
      const nextSlug = parseAccountSlugFromLocation();
      setAccountSlug((prevSlug) => {
        if (prevSlug !== nextSlug) {
          setAccountToken(null);
        }
        return nextSlug;
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const refreshAccountInfo = useCallback(async () => {
    if (!accountSlug) {
      setAccountInfo(null);
      setAccountNotFound(false);
      setAccountLoading(false);
      return;
    }
    setAccountLoading(true);
    try {
      const res = await fetch(`/api/accounts/${encodeURIComponent(accountSlug)}/info`, { cache: 'no-store' });
      const data = await parseApiJson<any>(res);
      if (!res.ok || !data?.success || !data?.account) {
        setAccountInfo(null);
        setAccountNotFound(true);
      } else {
        setAccountInfo(data.account as ManagedAccount);
        setAccountNotFound(false);
        if (data.account.status === 'revoked') {
          setAccountToken(null);
        }
      }
    } catch {
      setAccountInfo(null);
      setAccountNotFound(true);
    } finally {
      setAccountLoading(false);
    }
  }, [accountSlug]);

  useEffect(() => {
    refreshAccountInfo();
  }, [refreshAccountInfo]);

  const refreshAdminStatus = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (adminToken) headers['Authorization'] = `Bearer ${adminToken}`;
      const res = await fetch('/api/admin/status', { headers, cache: 'no-store' });
      const data = await parseApiJson<any>(res);
      if (res.ok && data?.success) {
        setAdminStatus({
          configured: Boolean(data.configured),
          envConfigured: Boolean(data.envConfigured),
          loading: false,
          apiUnavailable: false,
          apiError: undefined,
          persistentStorage: data.persistentStorage !== false,
          platform: typeof data.platform === 'string' ? data.platform : undefined,
        });
        if (adminToken && !data.unlocked) {
          setAdminToken(null);
        }
      } else {
        setAdminStatus((prev) => ({
          ...prev,
          loading: false,
          apiUnavailable: true,
          apiError: data?.error || `Admin service unavailable (HTTP ${res.status}).`,
        }));
      }
    } catch (err: any) {
      setAdminStatus((prev) => ({
        ...prev,
        loading: false,
        apiUnavailable: true,
        apiError: err?.message || 'Unable to reach Admin Hub server endpoint.',
      }));
    }
  }, [adminToken]);

  useEffect(() => {
    refreshAdminStatus();
  }, [refreshAdminStatus]);

  const navigateToAccount = useCallback((slug: string) => {
    const clean = slug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!clean) return;
    window.history.pushState({}, '', `/u/${clean}`);
    setAccountToken(null);
    setAccountNotFound(false);
    setAccountLoading(true);
    setAccountSlug(clean);
  }, []);

  const navigateToHome = useCallback(() => {
    window.history.pushState({}, '', '/');
    setAccountToken(null);
    setAccountInfo(null);
    setAccountNotFound(false);
    setAccountLoading(false);
    setAccountSlug(null);
  }, []);

  const unlockAccount = useCallback(
    async (passcode: string): Promise<ManagedAccount> => {
      if (!accountSlug) throw new Error('No account URL active.');
      const res = await fetch(`/api/accounts/${encodeURIComponent(accountSlug)}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = await parseApiJson<any>(res);
      if (!res.ok || !data?.success || !data?.token) {
        throw new Error(data?.error || 'Incorrect passcode.');
      }
      setAccountToken(data.token);
      setAccountInfo(data.account as ManagedAccount);
      setAccountNotFound(false);
      return data.account as ManagedAccount;
    },
    [accountSlug]
  );

  const lockAccount = useCallback(() => {
    setAccountToken(null);
  }, []);

  const updateAccountBranding = useCallback(
    async (payload: {
      brandName?: string;
      defaultVenue?: string;
      overlayTheme?: OverlayThemePreset;
    }): Promise<ManagedAccount | null> => {
      if (!accountSlug || !accountToken) return null;
      const res = await fetch(`/api/accounts/${encodeURIComponent(accountSlug)}/branding`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accountToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await parseApiJson<any>(res);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to save branding.');
      }
      setAccountInfo(data.account as ManagedAccount);
      return data.account as ManagedAccount;
    },
    [accountSlug, accountToken]
  );

  const claimAdminHub = useCallback(async (passcode: string) => {
    const res = await fetch('/api/admin/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || !data?.success || !data?.token) {
      throw new Error(data?.error || 'Failed to claim Admin Hub.');
    }
    setAdminToken(data.token);
    setAdminStatus((prev) => ({
      ...prev,
      configured: true,
      envConfigured: false,
      loading: false,
      apiUnavailable: false,
      apiError: undefined,
    }));
  }, []);

  const unlockAdminHub = useCallback(async (passcode: string) => {
    const res = await fetch('/api/admin/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || !data?.success || !data?.token) {
      throw new Error(data?.error || 'Incorrect admin passcode.');
    }
    setAdminToken(data.token);
  }, []);

  const lockAdminHub = useCallback(() => {
    setAdminToken(null);
  }, []);

  const changeAdminPasscode = useCallback(
    async (currentPasscode: string, newPasscode: string) => {
      if (!adminToken) throw new Error('Admin Hub must be unlocked.');
      const res = await fetch('/api/admin/change-passcode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ currentPasscode, newPasscode }),
      });
      const data = await parseApiJson<any>(res);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to update admin passcode.');
      }
    },
    [adminToken]
  );

  const fetchAllAccounts = useCallback(async (): Promise<ManagedAccount[]> => {
    if (!adminToken) throw new Error('Admin Hub is locked.');
    const res = await fetch('/api/admin/accounts', {
      headers: { Authorization: `Bearer ${adminToken}` },
      cache: 'no-store',
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || !data?.success) {
      if (res.status === 401) setAdminToken(null);
      throw new Error(data?.error || 'Failed to load accounts.');
    }
    return (data.accounts || []) as ManagedAccount[];
  }, [adminToken]);

  const createManagedAccount = useCallback(
    async (input: CreateAccountInput): Promise<ManagedAccount> => {
      if (!adminToken) throw new Error('Admin Hub is locked.');
      const res = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(input),
      });
      const data = await parseApiJson<any>(res);
      if (!res.ok || !data?.success) {
        if (res.status === 401) setAdminToken(null);
        throw new Error(data?.error || 'Failed to create account.');
      }
      return data.account as ManagedAccount;
    },
    [adminToken]
  );

  const resetAccountPasscode = useCallback(
    async (slug: string, passcode: string): Promise<ManagedAccount> => {
      if (!adminToken) throw new Error('Admin Hub is locked.');
      const res = await fetch(`/api/admin/accounts/${encodeURIComponent(slug)}/passcode`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ passcode }),
      });
      const data = await parseApiJson<any>(res);
      if (!res.ok || !data?.success) {
        if (res.status === 401) setAdminToken(null);
        throw new Error(data?.error || 'Failed to reset passcode.');
      }
      return data.account as ManagedAccount;
    },
    [adminToken]
  );

  const setAccountStatus = useCallback(
    async (slug: string, status: 'active' | 'revoked', reason?: string): Promise<ManagedAccount> => {
      if (!adminToken) throw new Error('Admin Hub is locked.');
      const res = await fetch(`/api/admin/accounts/${encodeURIComponent(slug)}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status, reason }),
      });
      const data = await parseApiJson<any>(res);
      if (!res.ok || !data?.success) {
        if (res.status === 401) setAdminToken(null);
        throw new Error(data?.error || 'Failed to update account status.');
      }
      return data.account as ManagedAccount;
    },
    [adminToken]
  );

  const deleteManagedAccount = useCallback(
    async (slug: string): Promise<void> => {
      if (!adminToken) throw new Error('Admin Hub is locked.');
      const res = await fetch(`/api/admin/accounts/${encodeURIComponent(slug)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await parseApiJson<any>(res);
      if (!res.ok || !data?.success) {
        if (res.status === 401) setAdminToken(null);
        throw new Error(data?.error || 'Failed to delete account.');
      }
    },
    [adminToken]
  );

  return (
    <AuthContext.Provider
      value={{
        accountSlug,
        accountInfo,
        accountLoading,
        accountNotFound,
        accountToken,
        accountUnlocked,
        isAccountRevoked,
        unlockAccount,
        lockAccount,
        refreshAccountInfo,
        updateAccountBranding,
        navigateToAccount,
        navigateToHome,

        adminStatus,
        adminToken,
        adminUnlocked,
        refreshAdminStatus,
        claimAdminHub,
        unlockAdminHub,
        lockAdminHub,
        changeAdminPasscode,
        fetchAllAccounts,
        createManagedAccount,
        resetAccountPasscode,
        setAccountStatus,
        deleteManagedAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
