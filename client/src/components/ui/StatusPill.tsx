'use client';

import React from 'react';
import styles from './StatusPill.module.css';

const LABELS: Record<string, string> = {
  on_time: 'On time',
  late_entry: 'Late entry',
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Declined',
  cancelled: 'Withdrawn',
  active: 'Active',
  inactive: 'Inactive',
  wfh: 'Working remotely',
  on_leave: 'On leave',
  gps: 'GPS verified',
  absent: 'Absent',
};

export function StatusPill({
  value,
  children,
}: {
  value?: string | null;
  children?: React.ReactNode;
}) {
  const raw = value || children || '—';
  const key = String(raw).toLowerCase().replaceAll('_', '-').replaceAll(' ', '-');
  return (
    <span className={`${styles.pill} status status-${key}`}>
      <i className="status-dot" aria-hidden="true" />
      {LABELS[String(raw).toLowerCase()] || raw}
    </span>
  );
}
