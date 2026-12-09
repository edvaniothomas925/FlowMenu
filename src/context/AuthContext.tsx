import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ApiError,
  fetchMe,
  fetchUnifiedNotifications,
  markUnifiedNotificationsReadApi,
  postBootstrapSuperAdmin,
  postCompleteGoogleOnboarding,
  postDemoLogin,
  postLogin,
  postLogout,
  postRefreshSession,
  postRegister,
  registerUnauthorizedHandler,
  subscribeUnifiedNotifications,
} from '../services/api.ts';
import type { DemoAccountKey } from '../shared/demoAccounts.ts';
import {
  clearOfflineVault,
  enrollOfflineVault,
  getOfflineVaultSummary,
  unlockOfflineVault,
  updateOfflineVaultSnapshot,
} from '../services/offlineAuthVault.ts';
import type {
  OfflineOperationalSnapshot,
  OfflineVaultSummary,
  OfflineVaultUnlockResult,
} from '../services/offlineAuthVault.ts';
import { NOTIFICATION_CATEGORY_META } from '../shared/notifications.ts';
import type { AuthUser } from '../types/auth.ts';
import type { UnifiedNotificationRecord } from '../types/menu.ts';

function playNotificationChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.29);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Ignore browser audio autoplay restrictions
  }
}

function triggerBrowserNotification(alert: UnifiedNotificationRecord): void {
  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    window.Notification.permission === 'granted'
  ) {
    try {
      new window.Notification(alert.title, { body: alert.message });
    } catch {
      // Ignore browser notification restrictions
    }
  }
}

function isNetworkOrUnavailableError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (err instanceof ApiError) {
    return err.status >= 500;
  }
  return true;
}

export interface CompleteOnboardingPayload {
  accountType: 'customer' | 'restaurant';
  name: string;
  phone: string;
  pin: string;
  restaurantName?: string;
  city?: string;
  neighborhood?: string;
}

interface AuthContextValue {
  token: string | null;
  user: AuthUser | null;
  isAuthenticated: boolean;
  isOfflineSession: boolean;
  initializingSession: boolean;
  offlineVaultSummary: OfflineVaultSummary | null;
  offlineSnapshot: OfflineOperationalSnapshot | null;
  offlineFallbackRecommended: boolean;
  sessionSyncNotice: string | null;
  notifications: UnifiedNotificationRecord[];
  unreadNotificationsCount: number;
  latestAlert: UnifiedNotificationRecord | null;
  login: (payload: { email: string; password: string; rememberMe?: boolean }) => Promise<AuthUser>;
  loginDemo: (payload: { accountKey: DemoAccountKey; rememberMe?: boolean }) => Promise<AuthUser>;
  register: (payload: {
    name: string;
    email: string;
    phone?: string;
    password: string;
    restaurantName?: string;
    rememberMe?: boolean;
  }) => Promise<AuthUser>;
  loginWithGoogleResult: (payload: { token: string; user: AuthUser }) => AuthUser;
  completeOnboarding: (payload: CompleteOnboardingPayload) => Promise<AuthUser>;
  bootstrapSuperAdmin: (payload: {
    name: string;
    email: string;
    password: string;
  }) => Promise<AuthUser>;
  enableOfflineAccess: (
    pin: string,
    snapshot?: Partial<OfflineOperationalSnapshot>,
  ) => Promise<OfflineVaultSummary>;
  unlockOfflineSession: (pin: string) => Promise<OfflineVaultUnlockResult>;
  lockOfflineSession: () => void;
  disableOfflineAccess: () => Promise<void>;
  updateOfflineSnapshot: (patch: Partial<OfflineOperationalSnapshot>) => Promise<void>;
  syncOfflineToOnline: () => Promise<'upgraded' | 'reauth_required' | 'still_offline'>;
  dismissSessionSyncNotice: () => void;
  updateAccessToken: (newToken: string) => void;
  refreshMe: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  markNotificationsRead: (notificationId?: string) => Promise<void>;
  dismissLatestAlert: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isOfflineSession, setIsOfflineSession] = useState(false);
  const [initializingSession, setInitializingSession] = useState(true);
  const [offlineVaultSummary, setOfflineVaultSummary] = useState<OfflineVaultSummary | null>(null);
  const [offlineSnapshot, setOfflineSnapshot] = useState<OfflineOperationalSnapshot | null>(null);
  const [offlineFallbackRecommended, setOfflineFallbackRecommended] = useState(false);
  const [sessionSyncNotice, setSessionSyncNotice] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<UnifiedNotificationRecord[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [latestAlert, setLatestAlert] = useState<UnifiedNotificationRecord | null>(null);

  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const notificationsHydratedRef = useRef(false);
  const manualSessionOverrideRef = useRef(false);
  const sessionVaultKeyRef = useRef<CryptoKey | null>(null);
  const offlineSnapshotRef = useRef<OfflineOperationalSnapshot | null>(null);
  const syncOfflinePromiseRef = useRef<Promise<
    'upgraded' | 'reauth_required' | 'still_offline'
  > | null>(null);
  offlineSnapshotRef.current = offlineSnapshot;

  const clearClientSession = useCallback((options?: { preserveVault?: boolean }) => {
    manualSessionOverrideRef.current = true;
    setToken(null);
    setUser(null);
    setIsOfflineSession(false);
    setNotifications([]);
    setUnreadNotificationsCount(0);
    setLatestAlert(null);
    seenNotificationIdsRef.current.clear();
    notificationsHydratedRef.current = false;
    sessionVaultKeyRef.current = null;
    if (!options?.preserveVault) {
      setOfflineSnapshot(null);
      setOfflineVaultSummary(null);
      void clearOfflineVault();
    }
  }, []);

  useEffect(() => {
    return registerUnauthorizedHandler(() => {
      setSessionSyncNotice('A sua sessão expirou ou foi revogada no servidor. Inicie sessão novamente.');
      clearClientSession();
    });
  }, [clearClientSession]);

  useEffect(() => {
    let active = true;

    async function bootstrapAuth() {
      const vaultSummary = await getOfflineVaultSummary();
      if (!active || manualSessionOverrideRef.current) return;

      if (vaultSummary && vaultSummary.isExpired) {
        await clearOfflineVault();
        setOfflineVaultSummary(null);
      } else {
        setOfflineVaultSummary(vaultSummary);
      }

      const navigatorOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (navigatorOffline) {
        setOfflineFallbackRecommended(Boolean(vaultSummary && !vaultSummary.isExpired));
        setInitializingSession(false);
        return;
      }

      try {
        const res = await postRefreshSession();
        if (!active || manualSessionOverrideRef.current) return;
        if (res.authenticated && res.token && res.user) {
          setToken(res.token);
          setUser(res.user);
          setIsOfflineSession(false);
          setOfflineFallbackRecommended(false);
        } else {
          setOfflineFallbackRecommended(false);
        }
      } catch (err: unknown) {
        if (!active || manualSessionOverrideRef.current) return;
        if (isNetworkOrUnavailableError(err) && vaultSummary && !vaultSummary.isExpired) {
          setOfflineFallbackRecommended(true);
        }
      } finally {
        if (active) {
          setInitializingSession(false);
        }
      }
    }

    void bootstrapAuth();

    return () => {
      active = false;
    };
  }, []);

  const syncOfflineToOnline = useCallback(async (): Promise<
    'upgraded' | 'reauth_required' | 'still_offline'
  > => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'still_offline';
    }
    if (syncOfflinePromiseRef.current) {
      return syncOfflinePromiseRef.current;
    }

    const pendingSync = (async (): Promise<
      'upgraded' | 'reauth_required' | 'still_offline'
    > => {
      try {
        const res = await postRefreshSession();
        if (res.authenticated && res.token && res.user) {
          setToken(res.token);
          setUser(res.user);
          setIsOfflineSession(false);
          setOfflineFallbackRecommended(false);
          setSessionSyncNotice(null);

          if (sessionVaultKeyRef.current) {
            const nextSnap: OfflineOperationalSnapshot = {
              ...(offlineSnapshotRef.current ?? { capturedAt: new Date().toISOString() }),
              capturedAt: new Date().toISOString(),
            };
            const updatedSummary = await updateOfflineVaultSnapshot({
              key: sessionVaultKeyRef.current,
              user: res.user,
              snapshot: nextSnap,
            });
            if (updatedSummary) {
              setOfflineVaultSummary(updatedSummary);
            }
          }
          return 'upgraded';
        }

        // Server answered explicitly that session is no longer valid -> drop offline mode cleanly
        setSessionSyncNotice(
          'A ligação voltou, mas a sessão no servidor expirou. Inicie sessão online para continuar.',
        );
        clearClientSession({ preserveVault: false });
        return 'reauth_required';
      } catch (err: unknown) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setSessionSyncNotice(
            'A conta ou sessão foi revogada no servidor. Inicie sessão online novamente.',
          );
          clearClientSession({ preserveVault: false });
          return 'reauth_required';
        }
        return 'still_offline';
      } finally {
        syncOfflinePromiseRef.current = null;
      }
    })();

    syncOfflinePromiseRef.current = pendingSync;
    return pendingSync;
  }, [clearClientSession]);

  useEffect(() => {
    if (!isOfflineSession || typeof window === 'undefined') return;
    const handleOnline = () => {
      void syncOfflineToOnline();
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [isOfflineSession, syncOfflineToOnline]);

  const notifyIncomingAlert = useCallback((alert: UnifiedNotificationRecord) => {
    setLatestAlert(alert);
    if (NOTIFICATION_CATEGORY_META[alert.category]?.playChime) {
      playNotificationChime();
    }
    triggerBrowserNotification(alert);
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (!token) {
      setNotifications([]);
      setUnreadNotificationsCount(0);
      seenNotificationIdsRef.current.clear();
      notificationsHydratedRef.current = false;
      return;
    }
    try {
      const res = await fetchUnifiedNotifications(token);
      if (!notificationsHydratedRef.current) {
        for (const item of res.notifications) {
          seenNotificationIdsRef.current.add(item.id);
        }
        notificationsHydratedRef.current = true;
      } else {
        const newlyArrivedUnread = res.notifications.filter(
          (item) => !item.isRead && !seenNotificationIdsRef.current.has(item.id),
        );
        for (const item of res.notifications) {
          seenNotificationIdsRef.current.add(item.id);
        }
        if (newlyArrivedUnread.length > 0) {
          notifyIncomingAlert(newlyArrivedUnread[0]);
        }
      }
      setNotifications(res.notifications);
      setUnreadNotificationsCount(res.unreadCount);
    } catch {
      // Ignore transient network failures while keeping current UI state
    }
  }, [token, notifyIncomingAlert]);

  useEffect(() => {
    if (!token || !user || user.onboardingCompleted === false) {
      setNotifications([]);
      setUnreadNotificationsCount(0);
      setLatestAlert(null);
      seenNotificationIdsRef.current.clear();
      notificationsHydratedRef.current = false;
      return;
    }

    let active = true;
    let reconnectTimer: number | undefined;
    let pollTimer: number | undefined;
    let retryAttempt = 0;
    let sseHealthy = false;
    let pollingOnlyMode = false;
    let unsubscribe = () => {};

    const isOperator = user.globalRole === 'SUPER_ADMIN' || user.memberships.length > 0;
    const fallbackPollMs = isOperator ? 12000 : 18000;
    const healthySafetyNetMs = 60000;

    const scheduleNextPoll = () => {
      if (!active) return;
      if (pollTimer !== undefined) {
        window.clearTimeout(pollTimer);
      }
      const intervalMs = sseHealthy ? healthySafetyNetMs : fallbackPollMs;
      pollTimer = window.setTimeout(() => {
        if (!active) return;
        if (document.visibilityState !== 'hidden') {
          void refreshNotifications().finally(() => {
            scheduleNextPoll();
          });
        } else {
          scheduleNextPoll();
        }
      }, intervalMs);
    };

    void refreshNotifications();
    scheduleNextPoll();

    const scheduleReconnect = () => {
      if (!active || pollingOnlyMode || document.visibilityState === 'hidden') return;
      const delayMs = Math.min(60000, 5000 * Math.pow(2, Math.min(retryAttempt, 3)));
      retryAttempt += 1;
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
      }
      reconnectTimer = window.setTimeout(connectStream, delayMs);
    };

    const connectStream = () => {
      if (!active || pollingOnlyMode || document.visibilityState === 'hidden') return;
      unsubscribe();
      unsubscribe = subscribeUnifiedNotifications(
        token,
        (alert) => {
          if (!active) return;
          retryAttempt = 0;
          if (!sseHealthy) {
            sseHealthy = true;
            scheduleNextPoll();
          }
          if (seenNotificationIdsRef.current.has(alert.id)) {
            return;
          }
          seenNotificationIdsRef.current.add(alert.id);
          notificationsHydratedRef.current = true;
          setNotifications((prev) => {
            if (prev.some((n) => n.id === alert.id)) return prev;
            return [alert, ...prev].slice(0, 50);
          });
          setUnreadNotificationsCount((prev) => prev + (alert.isRead ? 0 : 1));
          if (!alert.isRead) {
            notifyIncomingAlert(alert);
          }
        },
        (status) => {
          if (!active) return;
          if (sseHealthy) {
            sseHealthy = false;
            scheduleNextPoll();
          }
          if (status === 401 || status === 403) {
            return;
          }
          scheduleReconnect();
        },
        () => {
          if (!active) return;
          retryAttempt = 0;
          sseHealthy = true;
          scheduleNextPoll();
        },
        (mode) => {
          if (!active) return;
          if (mode === 'serverless') {
            pollingOnlyMode = true;
            sseHealthy = false;
            scheduleNextPoll();
            return;
          }
          retryAttempt = 0;
          if (reconnectTimer !== undefined) {
            window.clearTimeout(reconnectTimer);
          }
          if (document.visibilityState !== 'hidden') {
            reconnectTimer = window.setTimeout(connectStream, 1500);
          }
        },
      );
    };

    const handleVisibilityChange = () => {
      if (!active) return;
      if (document.visibilityState === 'visible') {
        retryAttempt = 0;
        void refreshNotifications();
        if (!pollingOnlyMode) {
          connectStream();
        }
        scheduleNextPoll();
      } else {
        sseHealthy = false;
        unsubscribe();
        if (reconnectTimer !== undefined) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = undefined;
        }
        if (pollTimer !== undefined) {
          window.clearTimeout(pollTimer);
          pollTimer = undefined;
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (document.visibilityState !== 'hidden') {
      connectStream();
    }

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      unsubscribe();
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
      }
      if (pollTimer !== undefined) {
        window.clearTimeout(pollTimer);
      }
    };
  }, [token, user, refreshNotifications, notifyIncomingAlert]);

  const login = useCallback(
    async (payload: { email: string; password: string; rememberMe?: boolean }) => {
      manualSessionOverrideRef.current = true;
      seenNotificationIdsRef.current.clear();
      notificationsHydratedRef.current = false;
      const res = await postLogin(payload);
      setToken(res.token);
      setUser(res.user);
      setIsOfflineSession(false);
      setOfflineFallbackRecommended(false);
      setSessionSyncNotice(null);
      return res.user;
    },
    [],
  );

  const loginDemo = useCallback(
    async (payload: { accountKey: DemoAccountKey; rememberMe?: boolean }) => {
      manualSessionOverrideRef.current = true;
      seenNotificationIdsRef.current.clear();
      notificationsHydratedRef.current = false;
      const res = await postDemoLogin(payload);
      setToken(res.token);
      setUser(res.user);
      setIsOfflineSession(false);
      setOfflineFallbackRecommended(false);
      setSessionSyncNotice(null);
      return res.user;
    },
    [],
  );

  const register = useCallback(
    async (payload: {
      name: string;
      email: string;
      phone?: string;
      password: string;
      restaurantName?: string;
      rememberMe?: boolean;
    }) => {
      manualSessionOverrideRef.current = true;
      seenNotificationIdsRef.current.clear();
      notificationsHydratedRef.current = false;
      const res = await postRegister(payload);
      setToken(res.token);
      setUser(res.user);
      setIsOfflineSession(false);
      setOfflineFallbackRecommended(false);
      setSessionSyncNotice(null);
      return res.user;
    },
    [],
  );

  const loginWithGoogleResult = useCallback((payload: { token: string; user: AuthUser }) => {
    manualSessionOverrideRef.current = true;
    seenNotificationIdsRef.current.clear();
    notificationsHydratedRef.current = false;
    setToken(payload.token);
    setUser(payload.user);
    setIsOfflineSession(false);
    setOfflineFallbackRecommended(false);
    setSessionSyncNotice(null);
    return payload.user;
  }, []);

  const completeOnboarding = useCallback(
    async (payload: CompleteOnboardingPayload) => {
      if (!token) {
        throw new Error('Sessão inválida. Inicie sessão novamente.');
      }
      const res = await postCompleteGoogleOnboarding(token, payload);
      setUser(res.user);
      return res.user;
    },
    [token],
  );

  const bootstrapSuperAdmin = useCallback(
    async (payload: { name: string; email: string; password: string }) => {
      manualSessionOverrideRef.current = true;
      seenNotificationIdsRef.current.clear();
      notificationsHydratedRef.current = false;
      const res = await postBootstrapSuperAdmin(payload);
      setToken(res.token);
      setUser(res.user);
      setIsOfflineSession(false);
      setOfflineFallbackRecommended(false);
      setSessionSyncNotice(null);
      return res.user;
    },
    [],
  );

  const enableOfflineAccess = useCallback(
    async (pin: string, snapshotPatch?: Partial<OfflineOperationalSnapshot>) => {
      if (!token || !user) {
        throw new Error('Inicie sessão online antes de activar o acesso rápido offline.');
      }
      const nextSnapshot: OfflineOperationalSnapshot = {
        ...(offlineSnapshotRef.current ?? {}),
        ...snapshotPatch,
        capturedAt: new Date().toISOString(),
      };
      const { summary, key } = await enrollOfflineVault({
        pin,
        user,
        snapshot: nextSnapshot,
      });
      sessionVaultKeyRef.current = key;
      setOfflineSnapshot(nextSnapshot);
      setOfflineVaultSummary(summary);
      return summary;
    },
    [token, user],
  );

  const unlockOfflineSession = useCallback(async (pin: string) => {
    const { result, summary } = await unlockOfflineVault(pin);
    setOfflineVaultSummary(summary);

    if (result.ok) {
      manualSessionOverrideRef.current = true;
      seenNotificationIdsRef.current.clear();
      notificationsHydratedRef.current = false;
      sessionVaultKeyRef.current = result.key;
      setToken(null);
      setUser(result.payload.user);
      setOfflineSnapshot(result.payload.snapshot ?? null);
      setIsOfflineSession(true);
      setSessionSyncNotice(null);
    }
    return result;
  }, []);

  const lockOfflineSession = useCallback(() => {
    clearClientSession({ preserveVault: true });
    setOfflineFallbackRecommended(true);
  }, [clearClientSession]);

  const disableOfflineAccess = useCallback(async () => {
    sessionVaultKeyRef.current = null;
    setOfflineSnapshot(null);
    setOfflineVaultSummary(null);
    setOfflineFallbackRecommended(false);
    await clearOfflineVault();
  }, []);

  const updateOfflineSnapshot = useCallback(
    async (patch: Partial<OfflineOperationalSnapshot>) => {
      if (!token || !user || !sessionVaultKeyRef.current) return;
      const nextSnapshot: OfflineOperationalSnapshot = {
        ...(offlineSnapshotRef.current ?? {}),
        ...patch,
        capturedAt: new Date().toISOString(),
      };
      offlineSnapshotRef.current = nextSnapshot;
      setOfflineSnapshot(nextSnapshot);
      const updated = await updateOfflineVaultSnapshot({
        key: sessionVaultKeyRef.current,
        user,
        snapshot: nextSnapshot,
      });
      if (updated) {
        setOfflineVaultSummary(updated);
      }
    },
    [token, user],
  );

  const dismissSessionSyncNotice = useCallback(() => {
    setSessionSyncNotice(null);
  }, []);

  const updateAccessToken = useCallback((newToken: string) => {
    manualSessionOverrideRef.current = true;
    setToken(newToken);
  }, []);

  const refreshMe = useCallback(async () => {
    if (!token) return;
    const res = await fetchMe(token);
    setUser(res.user);
  }, [token]);

  const markNotificationsRead = useCallback(
    async (notificationId?: string) => {
      if (!token) return;
      const res = await markUnifiedNotificationsReadApi(token, notificationId);
      setUnreadNotificationsCount(res.unreadCount);
      setNotifications((prev) =>
        prev.map((n) =>
          !notificationId || n.id === notificationId ? { ...n, isRead: true } : n,
        ),
      );
      if (latestAlert && (!notificationId || latestAlert.id === notificationId)) {
        setLatestAlert(null);
      }
    },
    [token, latestAlert],
  );

  const dismissLatestAlert = useCallback(() => {
    setLatestAlert(null);
  }, []);

  const logout = useCallback(async () => {
    const activeToken = token;
    clearClientSession({ preserveVault: false });
    try {
      await postLogout(activeToken);
    } catch {
      // Ignore network errors on logout after clearing local session memory & attempting cookie revocation
    }
  }, [token, clearClientSession]);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        isAuthenticated: Boolean(user && (token || isOfflineSession)),
        isOfflineSession,
        initializingSession,
        offlineVaultSummary,
        offlineSnapshot,
        offlineFallbackRecommended,
        sessionSyncNotice,
        notifications,
        unreadNotificationsCount,
        latestAlert,
        login,
        loginDemo,
        register,
        loginWithGoogleResult,
        completeOnboarding,
        bootstrapSuperAdmin,
        enableOfflineAccess,
        unlockOfflineSession,
        lockOfflineSession,
        disableOfflineAccess,
        updateOfflineSnapshot,
        syncOfflineToOnline,
        dismissSessionSyncNotice,
        updateAccessToken,
        refreshMe,
        refreshNotifications,
        markNotificationsRead,
        dismissLatestAlert,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider.');
  }
  return ctx;
}
