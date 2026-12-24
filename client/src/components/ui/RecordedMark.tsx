'use client';

import React from 'react';
import styles from './RecordedMark.module.css';

/** The signature moment. Shown only after the server has saved a check-in or check-out. */
export function RecordedMark() {
  return (
    <svg className={styles.mark} viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="17" pathLength={1} />
      <path d="M12.5 20.5 18 26l10-11.5" pathLength={1} />
    </svg>
  );
}
