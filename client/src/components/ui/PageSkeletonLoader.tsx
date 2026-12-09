'use client';

import React from 'react';
import styles from './PageSkeletonLoader.module.css';

export function PageSkeletonLoader() {
  return (
    <div
      className={`${styles.loader} page-skeleton-loader`}
      role="status"
      aria-label="Loading page content"
    >
      <div
        className="skeleton-pulse"
        style={{ width: '240px', height: '32px', borderRadius: '8px' }}
      />
      <div
        className="skeleton-pulse"
        style={{ width: '100%', height: '180px', borderRadius: '14px' }}
      />
      <div
        className="skeleton-pulse"
        style={{ width: '100%', height: '320px', borderRadius: '14px' }}
      />
    </div>
  );
}
