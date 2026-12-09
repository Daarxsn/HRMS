'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, Clock3, ShieldAlert } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import styles from './NotFoundView.module.css';

export function NotFoundView({ isAdmin }: { isAdmin?: boolean }) {
  return (
    <div className={`${styles.wrap} not-found-page`}>
      <Card className={styles.card}>
        <div className={styles.badge}>
          <ShieldAlert size={14} /> 404 NOT FOUND
        </div>
        <h1 className={styles.title}>We couldn’t find that page</h1>
        <p className={styles.body}>
          The link you followed may be broken or the page may have been moved. Return to your
          overview to continue your workday.
        </p>
        <div className={styles.actions}>
          <Link href={isAdmin ? '/admin' : '/'} className="button button-primary">
            Return to overview <ArrowRight size={16} />
          </Link>
          <Link href="/attendance" className="button button-soft">
            <Clock3 size={16} /> View attendance
          </Link>
        </div>
      </Card>
    </div>
  );
}
