'use client';

import React from 'react';
import styles from './Gauge.module.css';

/** How much of an allowance is left, with the figure inside the ring. The words beside it say the rest. */
export function Gauge({
  value,
  of,
  children,
}: {
  value: number;
  of: number;
  children: React.ReactNode;
}) {
  const part = of > 0 ? Math.min(1, Math.max(0, value / of)) : 0;
  return (
    <span className={styles.gauge}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle className={styles.track} cx="32" cy="32" r="28" />
        {part > 0 && (
          <circle
            className={styles.value}
            cx="32"
            cy="32"
            r="28"
            pathLength={1}
            strokeDasharray={`${part} 1`}
          />
        )}
      </svg>
      <b>{children}</b>
    </span>
  );
}
