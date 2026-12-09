'use client';

import React from 'react';
import { CircleAlert } from 'lucide-react';
import styles from './InlineError.module.css';

export function InlineError({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${styles.alert} inline-alert alert-error`} role="alert">
      <CircleAlert size={16} />
      {children}
    </div>
  );
}
