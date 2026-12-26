'use client';

import React, { useState, useEffect, useRef } from 'react';
import { CheckCheck, Bell, Settings, CircleAlert, RefreshCw } from 'lucide-react';
import { get, post, formatDate, formatTime, indiaDay } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { InlineError } from '@/components/ui/InlineError';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState } from '@/components/ui/EmptyState';
import { PhoneAlerts } from './PhoneAlerts';
import styles from './notifications.module.css';

export default function NotificationsClient() {
  const { notifications, refreshNotifications, notify, today } = useApp();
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

  // Newest first, under the day each one arrived.
  const groups: { day: string; items: any[] }[] = [];
  for (const item of visible) {
    const day = indiaDay(String(item.created_at));
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }

  return (
    <div className="fx-stack">
      <PageTitle
        title="Notifications"
        description={
          loading
            ? undefined
            : unreadCount
              ? `${unreadCount} unread. Only you can see these.`
              : 'You are up to date. Only you can see these.'
        }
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
      <PhoneAlerts />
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
      {actionError && <InlineError>{actionError}</InlineError>}
      <Card className={styles.card} aria-busy={loading || refreshing}>
        <div className={`${styles.toolbar} notification-page-summary`}>
          <div className="fx-segments" role="group" aria-label="Show">
            {[
              ['ALL', 'All', items.length],
              ['UNREAD', 'Unread', unreadCount],
            ].map(([value, label, count]) => (
              <button
                type="button"
                key={value}
                aria-pressed={filter === value}
                onClick={() => setFilter(String(value))}
              >
                {label} <small>{count}</small>
              </button>
            ))}
          </div>
          <div className={`${styles.kind} select-wrap`}>
            <select
              aria-label="Kind of notification"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
            >
              <option value="ALL">Every kind</option>
              <option value="ANNOUNCEMENT">Announcements</option>
              <option value="REQUEST">Requests</option>
              <option value="UPDATE">Other updates</option>
            </select>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={() => void load()}
            disabled={loading || refreshing}
            aria-label="Refresh notifications"
            title="Refresh"
          >
            <RefreshCw size={18} className={refreshing ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => setPrefsOpen((v) => !v)}
            aria-expanded={prefsOpen}
            aria-label="Notification preferences"
            title="Choose what appears"
          >
            <Settings size={18} />
          </button>
        </div>
        {prefsOpen && (
          <fieldset className={styles.prefs}>
            <legend>Show on this device</legend>
            {[
              ['announcements', 'Announcements'],
              ['requests', 'Requests'],
              ['updates', 'Other updates'],
            ].map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={prefs[key] !== false}
                  onChange={() => updatePreference(key)}
                />
                {label}
              </label>
            ))}
          </fieldset>
        )}
        {loading ? (
          <div className="loading-panel" role="status">
            <Spinner />
            <span>Loading your notifications…</span>
          </div>
        ) : groups.length ? (
          groups.map((group) => (
            <section key={group.day} className={styles.group}>
              <h2>
                {group.day === today
                  ? 'Today'
                  : formatDate(group.day, { weekday: 'long', day: 'numeric', month: 'long' })}
              </h2>
              {group.items.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`${styles.item}${item.read_at ? '' : ` ${styles.unread}`}`}
                  onClick={() => !item.read_at && mark(item.id)}
                  disabled={busyId === item.id}
                >
                  <i aria-hidden="true" />
                  <span>
                    <b>{item.title}</b>
                    <small>{item.body}</small>
                  </span>
                  <span className={styles.meta}>
                    {formatTime(item.created_at)}
                    {item.read_at ? (
                      <span className="sr-only">Read</span>
                    ) : (
                      <em>{busyId === item.id ? 'Saving…' : 'Mark read'}</em>
                    )}
                  </span>
                </button>
              ))}
            </section>
          ))
        ) : (
          <EmptyState
            level={2}
            icon={Bell}
            title={
              loadError
                ? 'Could not load notifications.'
                : filter === 'UNREAD'
                  ? 'You have no unread notifications.'
                  : items.length
                    ? 'Nothing matches this filter.'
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
    </div>
  );
}
