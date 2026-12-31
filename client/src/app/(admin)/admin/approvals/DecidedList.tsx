'use client';

import React, { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { formatDate, get } from '@/lib/api';
import { lateDecisionLabels } from '@/lib/attendance-day';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { InlineError } from '@/components/ui/InlineError';
import { Spinner } from '@/components/ui/Spinner';
import { requestDates, requestLabel } from './request-words';
import styles from './approvals.module.css';

const OUTCOMES: Record<string, [string, string]> = {
  APPROVED: ['Approved', 'status-success'],
  REJECTED: ['Declined', 'status-danger'],
};

/** The last decisions, by any administrator. Asked for only when someone looks. */
export function DecidedList() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let here = true;
    get('/admin/approvals/decided').then(
      (r) => here && setRows(r.decided || []),
      (x) => here && setError(x.message),
    );
    return () => {
      here = false;
    };
  }, []);

  if (error) return <InlineError>{error}</InlineError>;
  if (!rows)
    return (
      <div className="loading-panel">
        <Spinner />
      </div>
    );
  if (!rows.length)
    return (
      <Card>
        <EmptyState
          level={2}
          icon={History}
          title="No decisions yet"
          body="Requests appear here once someone decides them."
        />
      </Card>
    );
  return (
    <Card>
      <ul className={styles.decided}>
        {rows.map((r) => {
          const [outcome, tone] = OUTCOMES[r.decision] || [lateDecisionLabels[r.decision], ''];
          return (
            <li key={`${r.type}-${r.id}`}>
              <h2>{r.full_name}</h2>
              <span className={`status ${tone}`}>
                <i className="status-dot" aria-hidden="true" />
                {outcome}
              </span>
              <p>
                {requestLabel(r)}, {requestDates(r)}
              </p>
              <p className={styles.meta}>
                {r.decided_by || 'Someone'} on{' '}
                {formatDate(r.decided_at, { day: 'numeric', month: 'short' })}
                {r.note && `: ${r.note}`}
              </p>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
