import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  fetchCustomerNotifications,
  fetchMe,
  markCustomerNotificationsRead,
  postBootstrapSuperAdmin,
  postLogin,
  postLogout,
  postRegister,
  subscribeCustomerOrderAlerts,
} from '../services/api.ts';
import type { AuthUser } from '../types/auth.ts';
import type { OrderNotificationRecord } from '../types/menu.ts';

interface AuthContextValue {
  token: string | null;
  user: AuthUser | null;
  isAuthenticated: boolean;
  notifications: OrderNotificationRecord[];
  unreadNotificationsCount: number;
  latestAlert: OrderNotificationRecord | null;
  login: (payload: { email: string; password: string }) => Promise<AuthUser>;
  register: (payload: {
    name: string;
    email: string;
    phone?: string;
    password: string;
    restaurantName?: string;
  }) => Promise<AuthUser>;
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
  const [notifications, setNotifications] = useState<OrderNotificationRecord[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [latestAlert, setLatestAlert] = useState<OrderNotificationRecord | null>(null);

  const refreshNotifications = useCallback(async () => {
    if (!token) {
      setNotifications([]);
      setUnreadNotificationsCount(0);
      return;
    }
    try {
      const res = await fetchCustomerNotifications(token);
      setNotifications(res.notifications);
      setUnreadNotificationsCount(res.unreadCount);
    } catch {
      // Ignore transient network failures while keeping current UI state
    }
  }, [token]);

  useEffect(() => {
    if (!token || !user) {
      setNotifications([]);
      setUnreadNotificationsCount(0);
      setLatestAlert(null);
      return;
    }

    let active = true;
    let reconnectTimer: number | undefined;
    let unsubscribe = () => {};

    void refreshNotifications();

    const connectStream = () => {
      if (!active) return;
      unsubscribe();
      unsubscribe = subscribeCustomerOrderAlerts(
        token,
        (alert) => {
          if (!active) return;
          setNotifications((prev) => {
            if (prev.some((n) => n.id === alert.id)) return prev;
            return [alert, ...prev].slice(0, 40);
          });
          setUnreadNotificationsCount((prev) => prev + (alert.isRead ? 0 : 1));
          setLatestAlert(alert);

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
        },
        () => {
          if (!active) return;
          reconnectTimer = window.setTimeout(connectStream, 5000);
        },
      );
    };

    connectStream();
    const pollInterval = window.setInterval(() => {
      void refreshNotifications();
    }, 20000);

    return () => {
      active = false;
      unsubscribe();
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
      }
      window.clearInterval(pollInterval);
    };
  }, [token, user, refreshNotifications]);

  const login = useCallback(async (payload: { email: string; password: string }) => {
    const res = await postLogin(payload);
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(
    async (payload: {
      name: string;
      email: string;
      phone?: string;
      password: string;
      restaurantName?: string;
    }) => {
      const res = await postRegister(payload);
      setToken(res.token);
      setUser(res.user);
      return res.user;
    },
    [],
  );

  const bootstrapSuperAdmin = useCallback(
    async (payload: { name: string; email: string; password: string }) => {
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
      const res = await markCustomerNotificationsRead(token, notificationId);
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
    setToken(null);
    setUser(null);
    setNotifications([]);
    setUnreadNotificationsCount(0);
    setLatestAlert(null);
    if (activeToken) {
      try {
        await postLogout(activeToken);
      } catch {
        // Ignore network errors on logout after clearing local session memory
      }
    }
  }, [token]);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        isAuthenticated: Boolean(token && user),
        notifications,
        unreadNotificationsCount,
        latestAlert,
        login,
        register,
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
