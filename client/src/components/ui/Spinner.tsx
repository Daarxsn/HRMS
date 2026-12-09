'use client';

import React from 'react';
import styles from './Spinner.module.css';

export function Spinner({ large = false }: { large?: boolean }) {
  return (
    <span
      className={`${styles.spinner} spinner${large ? ` ${styles.large} spinner-large` : ''}`}
      aria-label="Loading"
      role="status"
    />
  );
}
