import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  fetchMe,
  fetchUnifiedNotifications,
  markUnifiedNotificationsReadApi,
  postBootstrapSuperAdmin,
  postCompleteGoogleOnboarding,
  postLogin,
  postLogout,
  postRefreshSession,
  postRegister,
  registerUnauthorizedHandler,
  subscribeUnifiedNotifications,
} from '../services/api.ts';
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
  initializingSession: boolean;
  notifications: UnifiedNotificationRecord[];
  unreadNotificationsCount: number;
  latestAlert: UnifiedNotificationRecord | null;
  login: (payload: { email: string; password: string; rememberMe?: boolean }) => Promise<AuthUser>;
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
  const [initializingSession, setInitializingSession] = useState(true);
  const [notifications, setNotifications] = useState<UnifiedNotificationRecord[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [latestAlert, setLatestAlert] = useState<UnifiedNotificationRecord | null>(null);

  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const notificationsHydratedRef = useRef(false);
  const manualSessionOverrideRef = useRef(false);

  const clearClientSession = useCallback(() => {
    manualSessionOverrideRef.current = true;
    setToken(null);
    setUser(null);
    setNotifications([]);
    setUnreadNotificationsCount(0);
    setLatestAlert(null);
    seenNotificationIdsRef.current.clear();
    notificationsHydratedRef.current = false;
  }, []);

  useEffect(() => {
    return registerUnauthorizedHandler(clearClientSession);
  }, [clearClientSession]);

  useEffect(() => {
    let active = true;
    postRefreshSession()
      .then((res) => {
        if (!active || manualSessionOverrideRef.current) return;
        if (res.authenticated && res.token && res.user) {
          setToken(res.token);
          setUser(res.user);
        }
      })
      .catch(() => {
        // Ignore transient startup refresh errors; user stays unauthenticated cleanly
      })
      .finally(() => {
        if (active) {
          setInitializingSession(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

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
      return res.user;
    },
    [],
  );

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
    clearClientSession();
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
        isAuthenticated: Boolean(token && user),
        initializingSession,
        notifications,
        unreadNotificationsCount,
        latestAlert,
        login,
        register,
        loginWithGoogleResult,
        completeOnboarding,
        bootstrapSuperAdmin,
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
