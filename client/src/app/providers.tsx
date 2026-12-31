'use client';

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { get, post, todayLocal } from '@/lib/api';
import { AppContext, type AppContextValue } from '@/lib/app-context';
import { rulesOn, type RuleBook } from '@/lib/rules';
import { forgetAlerts, keepAlertsPrivate } from '@/lib/phone-alerts';
import { useVisibleRefresh } from '@/lib/use-visible-refresh';
import { setMotionOrigin, withMotion } from '@/lib/motion';
import { AppErrorBoundary } from '@/components/ui/AppErrorBoundary';
import { Toast } from '@/components/ui/Toast';
import { DatePickerLayer } from '@/components/ui/DatePickerLayer';

interface BootState {
  loading: boolean;
  bootError: string;
  retryBoot: () => void;
}

const BootContext = createContext<BootState>({
  loading: true,
  bootError: '',
  retryBoot: () => {},
});

export const useBootState = () => useContext(BootContext);

const NO_NOTIFICATIONS: AppContextValue['notifications'] = {
  unread: 0,
  notifications: [],
  loaded: false,
};

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<any>(null);
  const [book, setBook] = useState<RuleBook | null>(null);
  // The day the rules were last read. An app left open reads them again on a new day.
  const rulesReadOn = useRef('');
  const begin = (start: { user: any; rules: RuleBook }) => {
    rulesReadOn.current = todayLocal();
    setBook(start.rules);
    setUser(start.user);
  };
  const reloadRules = async () => {
    const day = todayLocal();
    const answer = await get('/rules');
    rulesReadOn.current = day;
    setBook(answer.book);
    return answer;
  };
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ message: string; type: string } | null>(null);
  const [bootError, setBootError] = useState('');
  const [notifications, setNotifications] = useState(NO_NOTIFICATIONS);
  const [refresh, setRefresh] = useState(0);
  const [currentDate, setCurrentDate] = useState(() => todayLocal());

  useEffect(() => {
    let activeToday = todayLocal();
    const syncCurrentDate = () => {
      const fresh = todayLocal();
      if (fresh !== activeToday) {
        activeToday = fresh;
        setCurrentDate(fresh);
      }
    };
    const timer = window.setInterval(syncCurrentDate, 15000);
    window.addEventListener('focus', syncCurrentDate);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') syncCurrentDate();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncCurrentDate);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      process.env.NODE_ENV === 'production'
    ) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {
          // Progressive shell caching; failures never block the app.
        });
      });
    }
  }, []);

  const [theme, setThemeState] = useState(() => {
    try {
      return localStorage.getItem('hrms-theme') || 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('hrms-theme', theme);
    } catch {}
  }, [theme]);

  // The new theme opens out from the control that was used.
  const setTheme = (next: string) => {
    setMotionOrigin(document.activeElement);
    withMotion('theme', () => {
      document.documentElement.dataset.theme = next;
      setThemeState(next);
    });
  };

  const notify = (message: string, type = 'success') => setToast({ message, type });

  const signOut = async () => {
    try {
      await post('/auth/logout');
    } catch (error: any) {
      if (error?.status !== 401) {
        notify(`You are still signed in. ${error?.message || 'Try again.'}`, 'error');
        return;
      }
    }
    void forgetAlerts();
    setUser(null);
    setToast(null);
    setNotifications(NO_NOTIFICATIONS);
  };

  const refreshNotifications = async () => {
    if (!user) return;
    try {
      const { unread } = await get('/account/notifications/unread');
      setNotifications((current) => ({ ...current, unread }));
    } catch {}
  };

  const loadNotifications = async () => {
    if (!user) return;
    try {
      setNotifications({ ...(await get('/account/notifications')), loaded: true });
    } catch {}
  };

  const pollNotifications = async () => {
    if (!user) return;
    try {
      const { unread } = await get('/account/notifications/unread');
      // A screen is showing the list, or has shown it, so bring it up to date too.
      if (notifications.loaded && unread !== notifications.unread) await loadNotifications();
      else setNotifications((current) => ({ ...current, unread }));
    } catch {}
  };
  useEffect(() => {
    if (user?.id) void keepAlertsPrivate(user.id);
  }, [user?.id]);
  useVisibleRefresh(() => void pollNotifications(), 5 * 60_000, {
    restartKey: `${user?.id || ''}:${refresh}`,
  });

  // Tried again every few minutes, in case the connection was not back yet when the day began.
  useVisibleRefresh(
    () => {
      if (user && rulesReadOn.current !== currentDate) void reloadRules().catch(() => {});
    },
    5 * 60_000,
    { restartKey: `${user?.id || ''}:${currentDate}` },
  );

  useEffect(() => {
    let live = true;

    Promise.allSettled([get('/auth/me')])
      .then(([me]) => {
        if (!live) return;
        if (me.status === 'fulfilled') begin(me.value);
        if (me.status === 'rejected' && (me.reason as any)?.status !== 401) {
          setBootError((me.reason as any)?.message || 'We could not reach the HRMS server.');
        }
        setLoading(false);
      })
      .catch(() => {
        if (live) setLoading(false);
      });

    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const onSessionExpired = () => {
      setUser(null);
      setNotifications(NO_NOTIFICATIONS);
      try {
        if (
          typeof window !== 'undefined' &&
          window.location.pathname !== '/' &&
          window.location.pathname !== '/login'
        ) {
          sessionStorage.setItem(
            'fx_hrms_return_url',
            window.location.pathname + window.location.search,
          );
        }
      } catch {}
      setToast({ message: 'Your session has expired. Please sign in again.', type: 'error' });
    };
    window.addEventListener('hrms:session-expired', onSessionExpired);
    return () => window.removeEventListener('hrms:session-expired', onSessionExpired);
  }, []);

  useEffect(() => {
    if (
      !loading &&
      !user &&
      typeof window !== 'undefined' &&
      window.location.pathname !== '/' &&
      window.location.pathname !== '/login'
    ) {
      try {
        sessionStorage.setItem(
          'fx_hrms_return_url',
          window.location.pathname + window.location.search,
        );
      } catch {}
    }
  }, [loading, user]);

  const value = useMemo(
    () => ({
      user,
      setUser,
      begin,
      reloadRules,
      rules: book && { today: rulesOn(book, currentDate), book },
      notify,
      refresh: () => setRefresh((v) => v + 1),
      notifications,
      refreshNotifications,
      loadNotifications,
      theme,
      setTheme,
      signOut,
      today: currentDate,
      currentDate,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, book, notifications, theme, currentDate],
  );

  const retryBoot = () => {
    setBootError('');
    setLoading(true);
    if (typeof window !== 'undefined') window.location.reload();
  };

  const bootValue = useMemo(() => ({ loading, bootError, retryBoot }), [loading, bootError]);

  const googleClientId =
    (typeof process !== 'undefined' &&
      (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
        process.env.VITE_GOOGLE_CLIENT_ID ||
        process.env.GOOGLE_CLIENT_ID)) ||
    '';

  const wrapped = (
    <BootContext.Provider value={bootValue}>
      <AppContext.Provider value={value}>
        <AppErrorBoundary>
          {children}
          <Toast toast={toast} onClose={() => setToast(null)} />
          <DatePickerLayer />
        </AppErrorBoundary>
      </AppContext.Provider>
    </BootContext.Provider>
  );

  if (googleClientId) {
    return <GoogleOAuthProvider clientId={googleClientId}>{wrapped}</GoogleOAuthProvider>;
  }

  return wrapped;
}
