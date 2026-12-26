'use client';

import React, { useEffect, useState } from 'react';
import { lastSeen, rememberSeen } from '@/lib/last-seen';
import styles from './Gauge.module.css';

/**
 * How much of an allowance is left, with the figure inside the ring. The words beside it say the rest.
 * With `remember` the ring starts from where it was last seen instead of filling again on each visit.
 */
export function Gauge({
  value,
  of,
  remember,
  children,
}: {
  value: number;
  of: number;
  remember?: string;
  children: React.ReactNode;
}) {
  const part = of > 0 ? Math.min(1, Math.max(0, value / of)) : 0;
  const key = remember && `ring:${remember}`;
  const [from] = useState(() => lastSeen(key) ?? 0);
  useEffect(() => {
    if (of > 0) rememberSeen(key, part);
  }, [key, of, part]);
  return (
    <span className={styles.gauge}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle className={styles.track} cx="32" cy="32" r="28" />
        {of > 0 && (
          <circle
            className={`${styles.value}${part === 0 ? ' ' + styles.empty : ''}`}
            cx="32"
            cy="32"
            r="28"
            pathLength={1}
            style={{ strokeDasharray: `${part} 1`, '--from': from } as React.CSSProperties}
          />
        )}
      </svg>
      <b>{children}</b>
    </span>
  );
}
