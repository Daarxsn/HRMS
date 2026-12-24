'use client';

import React from 'react';
import Link from 'next/link';
import { FileQuestion } from 'lucide-react';
import styles from './NotFoundView.module.css';

export function NotFoundView({ isAdmin }: { isAdmin?: boolean }) {
  return (
    <div className={`${styles.wrap} not-found-page`}>
      <FileQuestion size={32} aria-hidden="true" />
      <h1>We couldn’t find that page</h1>
      <p>The link may be broken, or the page may have moved.</p>
      <div className={styles.actions}>
        <Link href={isAdmin ? '/admin' : '/'} className="button button-primary">
          Go to overview
        </Link>
        <Link href="/attendance" className="button button-soft">
          View attendance
        </Link>
      </div>
    </div>
  );
}
