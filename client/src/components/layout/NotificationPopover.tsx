'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { formatDate, formatTime, indiaDay, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import styles from './NotificationPopover.module.css';

export function NotificationPopover({
  close,
  refresh,
}: {
  close: () => void;
  refresh: () => void;
}) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const { notifications, loadNotifications, notify } = useApp();
  const [items, setItems] = useState(notifications.notifications);
  const [ready, setReady] = useState(notifications.loaded);
  const [busy, setBusy] = useState(false);
  const [, setBusyId] = useState<string | number | null>(null);

  useEffect(() => setItems(notifications.notifications), [notifications.notifications]);

  // The bell only polls the unread count; the list is fetched when someone opens it.
  useEffect(() => {
    void loadNotifications().finally(() => setReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        !target?.closest?.('.notification-button')
      ) {
        close();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [close]);

  const mark = async (id: string | number) => {
    setBusyId(id);
    try {
      await post(`/account/notifications/${id}/read`);
      setItems((all: any[]) =>
        all.map((x) => (x.id === id ? { ...x, read_at: new Date().toISOString() } : x)),
      );
      refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const markAll = async () => {
    setBusy(true);
    try {
      await post('/account/notifications/read-all');
      setItems((all: any[]) => all.map((x) => ({ ...x, read_at: new Date().toISOString() })));
      refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={popoverRef}
      className={`${styles.popover} notification-popover`}
      role="dialog"
      aria-label="Notifications popover"
    >
      <div className={styles.head}>
        <b>Notifications</b>
        <button className="text-button" disabled={!notifications.unread || busy} onClick={markAll}>
          Mark all read
        </button>
      </div>
      {items.length ? (
        <div className={styles.list}>
          {items.slice(0, 8).map((item: any) => (
            <button
              className={item.read_at ? '' : styles.unread}
              key={item.id}
              onClick={() => mark(item.id)}
            >
              <i aria-hidden="true" />
              <span>
                <b>
                  {item.title}
                  {!item.read_at && <span className="sr-only">, unread</span>}
                </b>
                <small>{item.body}</small>
                <em>
                  {formatDate(indiaDay(String(item.created_at)), {
                    day: 'numeric',
                    month: 'short',
                  })}
                  , {formatTime(item.created_at)}
                </em>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className={styles.empty}>{ready ? 'No notifications yet' : 'Loading notifications…'}</p>
      )}
      <Link className={styles.all} href="/notifications" onClick={close}>
        See all notifications
      </Link>
    </div>
  );
}
