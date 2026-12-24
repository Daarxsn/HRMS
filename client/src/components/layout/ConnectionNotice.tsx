'use client';

import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { WifiOff } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import styles from './ConnectionNotice.module.css';

const watch = (changed: () => void) => {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
};

/** Says so when the device loses its connection, and again when it is back. */
export function ConnectionNotice() {
  const { notify } = useApp();
  const online = useSyncExternalStore(
    watch,
    () => navigator.onLine,
    () => true,
  );
  const wasOffline = useRef(false);
  useEffect(() => {
    if (online && wasOffline.current) notify('You’re back online.');
    wasOffline.current = !online;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);
  return (
    <div role="status">
      {!online && (
        <p className={styles.notice}>
          <WifiOff size={16} aria-hidden="true" />
          <span>
            <b>You’re offline.</b> You can read what is on screen. Check-ins and requests can’t be
            sent until you reconnect.
          </span>
        </p>
      )}
    </div>
  );
}
