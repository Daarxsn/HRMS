'use client';

import React, { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { TriangleAlert } from 'lucide-react';
import styles from './NotFoundView.module.css';

/** One screen failed. The menu and the rest of the app stay usable around it. */
export function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const admin = (usePathname() || '').startsWith('/admin');
  useEffect(() => {
    console.error('HRMS page error', error);
  }, [error]);
  return (
    <div className={styles.wrap} role="alert">
      <TriangleAlert size={32} aria-hidden="true" />
      <h1>This page stopped working</h1>
      <p>Anything you already saved is safe. Try again, or carry on from another page.</p>
      <div className={styles.actions}>
        <button type="button" className="button button-primary" onClick={() => retry()}>
          Try again
        </button>
        <Link href={admin ? '/admin' : '/'} className="button button-soft">
          Go to overview
        </Link>
      </div>
    </div>
  );
}
