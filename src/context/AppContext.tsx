import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { PRICING_CONFIG, type PlanDefinition } from '../config/plans';
import type { BatchSettingsSnapshot } from '../db/schema';
import { apiFetch, getAuthAdapter, type AuthSessionUser } from '../platform';

export interface BatchAssetRecord {
  id: string;
  batchId: string;
  originalFilename: string;
  outputFilename: string;
  originalMime: string;
  outputFormat: string;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  originalBytes: number;
  outputBytes: number;
  storageKey: string | null;
  storageProvider: string;
  status: string;
  errorMessage: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface BatchRecord {
  id: string;
  title: string;
  status: string;
  presetId: string;
  settingsJson: BatchSettingsSnapshot;
  totalFiles: number;
  succeededFiles: number;
  failedFiles: number;
  totalInputBytes: number;
  totalOutputBytes: number;
  createdAt: string;
  assets: BatchAssetRecord[];
}

export interface AccountSummary {
  user: {
    id: number;
    uid: string;
    email: string;
    displayName: string | null;
    locale: string;
    currency: string;
    themePreference: 'dark' | 'light';
    defaultFormat: 'jpeg' | 'png' | 'webp';
    defaultQuality: number;
    onboardingCompleted: boolean;
    planTier: 'free' | 'pro';
    premiumUntil: string | null;
    createdAt: string;
  };
  plan: PlanDefinition;
  usage: {
    periodKey: string;
    monthlyUsed: number;
    monthlyLimit: number;
    remaining: number;
    totalProcessed: number;
    totalBatches?: number;
  };
  subscription: {
    id: string;
    provider: string;
    status: string;
    currency: string;
    amountMinor: number;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
  batches: BatchRecord[];
}

export interface PublicCapabilities {
  storageEnabled: boolean;
  stripeEnabled: boolean;
  paystackEnabled: boolean;
  primaryBillingProvider: 'stripe' | 'paystack';
  retentionPolicy: {
    freeDays: number;
    proDays: number;
  };
}

export type AppRoute =
  | '/'
  | '/features'
  | '/pricing'
  | '/help'
  | '/privacy'
  | '/terms'
  | '/contact'
  | '/auth'
  | '/workspace'
  | '/dashboard'
  | '/history'
  | '/billing'
  | '/settings';

interface AppContextValue {
  route: AppRoute;
  navigate: (to: AppRoute) => void;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  firebaseUser: AuthSessionUser | null;
  authLoading: boolean;
  getIdToken: () => Promise<string | null>;
  account: AccountSummary | null;
  accountLoading: boolean;
  accountError: string | null;
  refreshAccount: () => Promise<void>;
  capabilities: PublicCapabilities;
  signOut: () => Promise<void>;
  presetJumpId: string | null;
  setPresetJumpId: (id: string | null) => void;
  isOnline: boolean;
  justReconnected: boolean;
  dismissReconnected: () => void;
  isProcessingBatch: boolean;
  setIsProcessingBatch: (processing: boolean) => void;
}

const VALID_ROUTES: AppRoute[] = [
  '/',
  '/features',
  '/pricing',
  '/help',
  '/privacy',
  '/terms',
  '/contact',
  '/auth',
  '/workspace',
  '/dashboard',
  '/history',
  '/billing',
  '/settings',
];

function resolveInitialRoute(): AppRoute {
  const params = new URLSearchParams(window.location.search);
  if (params.get('autostart') === '1') {
    return '/workspace';
  }
  const path = window.location.pathname as AppRoute;
  return VALID_ROUTES.includes(path) ? path : '/';
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<AppRoute>(() => resolveInitialRoute());
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [firebaseUser, setFirebaseUser] = useState<AuthSessionUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [presetJumpId, setPresetJumpId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [justReconnected, setJustReconnected] = useState(false);
  const [isProcessingBatch, setIsProcessingBatch] = useState(false);
  const [capabilities, setCapabilities] = useState<PublicCapabilities>({
    storageEnabled: false,
    stripeEnabled: false,
    paystackEnabled: false,
    primaryBillingProvider: 'stripe',
    retentionPolicy: {
      freeDays: PRICING_CONFIG.plans.free.retentionDays,
      proDays: PRICING_CONFIG.plans.pro.retentionDays,
    },
  });

  useEffect(() => {
    let timerId: number | undefined;
    const handleOnline = () => {
      setIsOnline(true);
      setJustReconnected(true);
      if (timerId) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => setJustReconnected(false), 4500);
    };
    const handleOffline = () => {
      if (timerId) window.clearTimeout(timerId);
      setJustReconnected(false);
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      if (timerId) window.clearTimeout(timerId);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const dismissReconnected = useCallback(() => {
    setJustReconnected(false);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname as AppRoute;
      setRoute(VALID_ROUTES.includes(path) ? path : '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    apiFetch('/api/public/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.capabilities) {
          setCapabilities(data.capabilities);
        }
      })
      .catch(() => undefined);
  }, []);

  const navigate = useCallback((to: AppRoute) => {
    if (window.location.pathname !== to) {
      window.history.pushState({}, '', to);
    }
    setRoute(to);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const getIdToken = useCallback(async () => {
    return getAuthAdapter().getIdToken();
  }, []);

  const refreshAccount = useCallback(async () => {
    const authAdapter = getAuthAdapter();
    if (!authAdapter.getCurrentUser()) {
      setAccount(null);
      setAccountError(null);
      return;
    }
    setAccountLoading(true);
    setAccountError(null);
    try {
      const token = await authAdapter.getIdToken();
      if (!token) {
        setAccount(null);
        setAccountError(null);
        return;
      }
      const res = await apiFetch('/api/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Unable to load account summary.');
      }
      const data = (await res.json()) as AccountSummary;
      setAccount(data);
      if (data.user.themePreference === 'light' || data.user.themePreference === 'dark') {
        setTheme(data.user.themePreference);
      }
    } catch (error) {
      setAccountError(error instanceof Error ? error.message : 'Unable to sync account.');
    } finally {
      setAccountLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = getAuthAdapter().onAuthStateChanged((user) => {
      setFirebaseUser(user);
      setAuthLoading(false);
      if (user) {
        void refreshAccount();
      } else {
        setAccount(null);
      }
    });
    return () => unsub();
  }, [refreshAccount]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      const authAdapter = getAuthAdapter();
      if (authAdapter.getCurrentUser()) {
        authAdapter
          .getIdToken()
          .then((token) => {
            if (!token) return;
            return apiFetch('/api/me/preferences', {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ themePreference: next }),
            });
          })
          .catch(() => undefined);
      }
      return next;
    });
  }, []);

  const signOut = useCallback(async () => {
    await getAuthAdapter().signOut();
    setAccount(null);
    navigate('/');
  }, [navigate]);

  return (
    <AppContext.Provider
      value={{
        route,
        navigate,
        theme,
        toggleTheme,
        firebaseUser,
        authLoading,
        getIdToken,
        account,
        accountLoading,
        accountError,
        refreshAccount,
        capabilities,
        signOut,
        presetJumpId,
        setPresetJumpId,
        isOnline,
        justReconnected,
        dismissReconnected,
        isProcessingBatch,
        setIsProcessingBatch,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider.');
  }
  return ctx;
}

export function getActivePlanForSession(account: AccountSummary | null): PlanDefinition {
  if (!account) return PRICING_CONFIG.plans.free;
  return account.plan;
}
