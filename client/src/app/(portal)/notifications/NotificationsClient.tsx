'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  CheckCheck,
  Bell,
  ShieldCheck,
  Settings,
  CircleAlert,
  RefreshCw,
  Check,
} from 'lucide-react';
import { get, post, formatDate, formatTime } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState } from '@/components/ui/EmptyState';
import styles from './notifications.module.css';

export default function NotificationsClient() {
  const { notifications, refreshNotifications, notify } = useApp();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | number | null>(null);
  const [filter, setFilter] = useState('ALL');
  const [kindFilter, setKindFilter] = useState('ALL');
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefs, setPrefs] = useState<Record<string, boolean>>(() => {
    try {
      if (typeof window === 'undefined') return {};
      return JSON.parse(localStorage.getItem('hrms-notification-prefs') || '{}');
    } catch {
      return {};
    }
  });
  const notificationRequest = useRef(0);
  const notificationsLoaded = useRef(false);

  const load = async () => {
    const requestId = ++notificationRequest.current;
    if (!notificationsLoaded.current) setLoading(true);
    else setRefreshing(true);
    setLoadError('');
    setActionError('');
    try {
      const data = await get('/account/notifications');
      if (requestId !== notificationRequest.current) return;
      setItems(Array.isArray(data.notifications) ? data.notifications : []);
      notificationsLoaded.current = true;
      void refreshNotifications();
    } catch (e: any) {
      if (requestId === notificationRequest.current)
        setLoadError(e.message || 'Notifications could not be loaded.');
    } finally {
      if (requestId === notificationRequest.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  useEffect(() => {
    void load();
    return () => {
      notificationRequest.current += 1;
    };
  }, []);

  const unreadCount = items.filter((item) => !item.read_at).length;

  const mark = async (id: string | number) => {
    if (busy || busyId !== null) return;
    setBusyId(id);
    setActionError('');
    try {
      await post(`/account/notifications/${id}/read`);
      setItems((all) =>
        all.map((item) => (item.id === id ? { ...item, read_at: new Date().toISOString() } : item)),
      );
      void refreshNotifications();
    } catch (e: any) {
      setActionError(e.message || 'This notification could not be marked as read.');
    } finally {
      setBusyId(null);
    }
  };

  const markAll = async () => {
    if (busy || busyId !== null || unreadCount === 0) return;
    setBusy(true);
    setActionError('');
    try {
      await post('/account/notifications/read-all');
      setItems((all) =>
        all.map((item) => ({ ...item, read_at: item.read_at || new Date().toISOString() })),
      );
      void refreshNotifications();
      notify('All notifications marked as read.');
    } catch (e: any) {
      setActionError(e.message || 'Notifications could not be marked as read.');
    } finally {
      setBusy(false);
    }
  };

  const updatePreference = (key: string) =>
    setPrefs((previous) => {
      const next = { ...previous, [key]: previous[key] === false };
      try {
        localStorage.setItem('hrms-notification-prefs', JSON.stringify(next));
      } catch {
        /* Preferences still work for this session if storage is unavailable. */
      }
      return next;
    });

  const visible = items.filter((item) => {
    const unreadMatch = filter !== 'UNREAD' || !item.read_at;
    const kind = String(item.kind || '').toUpperCase();
    const category =
      kind === 'ANNOUNCEMENT'
        ? 'announcements'
        : ['REQUEST', 'APPROVAL'].includes(kind)
          ? 'requests'
          : 'updates';
    const prefMatch = prefs[category] !== false;
    const kindMatch =
      kindFilter === 'ALL' ||
      (kindFilter === 'ANNOUNCEMENT' && kind === 'ANNOUNCEMENT') ||
      (kindFilter === 'REQUEST' && ['REQUEST', 'APPROVAL'].includes(kind)) ||
      (kindFilter === 'UPDATE' && !['ANNOUNCEMENT', 'REQUEST', 'APPROVAL'].includes(kind));
    return unreadMatch && kindMatch && prefMatch;
  });

  return (
    <>
      <PageTitle
        eyebrow="STAY IN THE LOOP"
        title="Notifications"
        description="Approvals, attendance updates and other useful workplace messages."
        action={
          <Button
            variant="soft"
            icon={CheckCheck}
            onClick={markAll}
            disabled={!unreadCount || busy || busyId !== null}
            loading={busy}
          >
            Mark all read
          </Button>
        }
      />
      <div className={`${styles.summary} notification-page-summary`}>
        <Card>
          <span>
            <Bell size={17} />
          </span>
          <div>
            <b>{unreadCount}</b>
            <small>Unread</small>
          </div>
        </Card>
        <Card>
          <span>
            <CheckCheck size={17} />
          </span>
          <div>
            <b>{items.length}</b>
            <small>Recent messages</small>
          </div>
        </Card>
        <Card>
          <span>
            <ShieldCheck size={17} />
          </span>
          <div>
            <b>Private</b>
            <small>Only visible to you</small>
          </div>
        </Card>
      </div>
      <div className={`${styles.toolbar} notification-page-toolbar`}>
        <div className="notification-filter-stack">
          <div className="approval-tabs">
            <button
              type="button"
              className={filter === 'ALL' ? 'approval-tab-active' : ''}
              onClick={() => setFilter('ALL')}
            >
              All
            </button>
            <button
              type="button"
              className={filter === 'UNREAD' ? 'approval-tab-active' : ''}
              onClick={() => setFilter('UNREAD')}
            >
              Unread {unreadCount ? '(' + unreadCount + ')' : ''}
            </button>
          </div>
          <div className="approval-tabs notification-kind-tabs">
            <button
              type="button"
              className={kindFilter === 'ALL' ? 'approval-tab-active' : ''}
              onClick={() => setKindFilter('ALL')}
            >
              Everything
            </button>
            <button
              type="button"
              className={kindFilter === 'ANNOUNCEMENT' ? 'approval-tab-active' : ''}
              onClick={() => setKindFilter('ANNOUNCEMENT')}
            >
              Announcements
            </button>
            <button
              type="button"
              className={kindFilter === 'REQUEST' ? 'approval-tab-active' : ''}
              onClick={() => setKindFilter('REQUEST')}
            >
              Requests
            </button>
          </div>
        </div>
        <div className="notification-toolbar-actions">
          <button
            type="button"
            className="icon-button"
            onClick={() => setPrefsOpen((v) => !v)}
            aria-label="Notification preferences"
          >
            <Settings size={16} />
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => void load()}
            disabled={loading || refreshing}
          >
            {loading || refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>
      {prefsOpen && (
        <Card className="notification-preferences">
          <div>
            <span className="eyebrow">PREFERENCES</span>
            <b>Choose what appears in this browser</b>
            <small>These settings only control display on this device.</small>
          </div>
          <div className="notification-preference-switches">
            {[
              ['announcements', 'Announcements'],
              ['requests', 'Requests'],
              ['updates', 'Updates'],
            ].map(([key, label]) => (
              <button
                type="button"
                className={prefs[key] !== false ? 'selected' : ''}
                key={key}
                onClick={() => updatePreference(key)}
              >
                <span className={prefs[key] !== false ? 'pref-check' : 'pref-empty'}>
                  {prefs[key] !== false ? <Check size={12} /> : null}
                </span>
                {label}
              </button>
            ))}
          </div>
        </Card>
      )}
      {loadError && (
        <div className="employee-page-error" role="alert">
          <CircleAlert size={16} />
          <span>{loadError}</span>
          <button
            type="button"
            className="button button-soft button-small"
            onClick={() => void load()}
            disabled={loading || refreshing}
          >
            <RefreshCw size={14} />
            {loading || refreshing ? 'Refreshing…' : 'Retry notifications'}
          </button>
        </div>
      )}
      {actionError && (
        <div className="employee-page-error-inline" role="alert">
          <CircleAlert size={15} />
          <span>{actionError}</span>
        </div>
      )}
      <Card className={`${styles.card} notification-page-card`} aria-busy={loading || refreshing}>
        {loading ? (
          <div className="employee-page-loading notification-loading" role="status">
            <Spinner />
            <span>Loading your notifications…</span>
          </div>
        ) : visible.length ? (
          <div className={`${styles.list} notification-page-list`}>
            {visible.map((item) => (
              <button
                type="button"
                key={item.id}
                className={`notification-page-item${item.read_at ? '' : ' notification-page-item-unread'}`}
                onClick={() => !item.read_at && mark(item.id)}
                disabled={busyId === item.id}
              >
                <span className="notification-page-icon">
                  <Bell size={16} />
                </span>
                <span className="notification-page-copy">
                  <b>{item.title}</b>
                  <small>{item.body}</small>
                  <em>
                    {formatDate(String(item.created_at).slice(0, 10), {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                    })}{' '}
                    · {formatTime(item.created_at)}
                  </em>
                </span>
                <span className="notification-page-state">{item.read_at ? 'Read' : 'Unread'}</span>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState
            level={2}
            icon={Bell}
            title={
              loadError
                ? 'Could not load notifications.'
                : filter === 'UNREAD'
                  ? 'You have no unread notifications.'
                  : 'No notifications yet.'
            }
            body={
              loadError
                ? 'Retry to load your notifications.'
                : 'New approvals and workplace updates will appear here.'
            }
          />
        )}
      </Card>
    </>
  );
}
