'use client';

import React from 'react';
import styles from './IconLogo.module.css';

export function IconLogo({ small = false }: { small?: boolean }) {
  return (
    <span
      className={`${styles.logo} brand-logo-image${small ? ` ${styles.small} brand-logo-image-small` : ''}`}
      aria-hidden="true"
    >
      <img src="/falchion-xeniaa-horizontal.svg" alt="" />
    </span>
  );
}
