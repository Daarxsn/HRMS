'use client';

import React from 'react';
import Link from 'next/link';
import {
  CalendarCheck,
  CalendarDays,
  ChevronRight,
  CircleAlert,
  Clock3,
  House,
  PencilLine,
  Sunrise,
} from 'lucide-react';
import { monthName } from '@/lib/months';
import { Rolling } from '@/components/ui/Rolling';
import styles from './phone-today.module.css';

/** The kinds of request in the order they are shown: one of them, several of them, and an icon. */
const KINDS: [string, string, string, React.ElementType][] = [
  ['late', 'late arrival', 'late arrivals', Clock3],
  ['leave', 'leave request', 'leave requests', CalendarDays],
  ['wfh', 'work from home request', 'work from home requests', House],
  ['correction', 'attendance correction', 'attendance corrections', PencilLine],
  ['flex', 'flexible start', 'flexible starts', Sunrise],
];

export type Waiting = { item: any; urgency: { level: string; label: string } };

/** How many people are in, on a phone. The computer version is the "Workplace pulse" panel. */
export function WhoIsIn({
  stats,
  ready,
  holiday,
}: {
  stats: any;
  ready: boolean;
  /** Set on a day off: its name. */
  holiday: string | null;
}) {
  const people = Number(stats.employees || 0);
  const here = Number(stats.present || 0);
  const notIn = Math.max(0, people - here - Number(stats.onLeave || 0));
  const counts: [string, number, string][] = [
    ['in the office', stats.inOffice, 'PRESENT'],
    ['remote', stats.approvedWfh, 'WFH'],
    ['late', stats.late, 'LATE'],
    ['on leave', stats.onLeave, 'LEAVE'],
    // Before the cutoff nobody is absent yet, only not in.
    stats.absent ? ['absent', stats.absent, 'ABSENT'] : ['not in yet', notIn, 'NOT_IN'],
  ];
  return (
    <section className={`${styles.card} card`} aria-labelledby="who-is-in">
      <h2 id="who-is-in" className={styles.figure}>
        {ready ? (
          <>
            <Rolling value={here} /> of {people} in
          </>
        ) : (
          'Loading…'
        )}
      </h2>
      {holiday ? (
        <p className={styles.quiet}>{holiday}, attendance not expected</p>
      ) : (
        <>
          <span className={styles.bar} aria-hidden="true">
            <i style={{ transform: `scaleX(${ready && people ? here / people : 0})` }} />
          </span>
          <ul className={styles.counts}>
            {counts
              .filter(([, count]) => ready && Number(count) > 0)
              .map(([label, count, status]) => (
                <li key={status}>
                  <Link href={`/admin/attendance?status=${status}`}>
                    <b>{count}</b> {label}
                  </Link>
                </li>
              ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Everything that waits for an administrator, in one list. */
export function NeedsYou({
  queue,
  loading,
  ready,
  retry,
  monthToClose,
  issues,
  canOpenSettings,
}: {
  queue: Waiting[];
  loading: boolean;
  ready: boolean;
  retry: () => void;
  monthToClose: string | null;
  issues: unknown[];
  canOpenSettings: boolean;
}) {
  const rows: {
    to?: string;
    title: string;
    detail: string;
    Icon: React.ElementType;
    due?: string;
  }[] = KINDS.flatMap(([type, one, many, Icon]) => {
    const waiting = queue.filter(({ item }) => item.type === type);
    if (!waiting.length) return [];
    const names = [...new Set(waiting.map(({ item }) => String(item.full_name)))];
    // The queue is sorted, so the first is the most pressing.
    const { urgency } = waiting[0];
    return [
      {
        to: `/admin/approvals?filter=${type.toUpperCase()}`,
        title: `${waiting.length} ${waiting.length === 1 ? one : many}`,
        detail:
          names.length > 2 ? `${names[0]} and ${names.length - 1} others` : names.join(' and '),
        Icon,
        due: urgency.level === 'normal' ? '' : urgency.label,
      },
    ];
  });
  if (monthToClose)
    rows.push({
      to: `/admin/month-end?month=${monthToClose}`,
      title: `Close ${monthName(monthToClose, false)}`,
      detail: 'Locks the month for payroll',
      Icon: CalendarCheck,
    });
  if (issues.length)
    rows.push({
      to: canOpenSettings ? '/admin/settings' : undefined,
      title: 'System health',
      detail: issues.join(' and '),
      Icon: CircleAlert,
    });
  return (
    <section className={`${styles.card} card`} aria-labelledby="needs-you">
      <h2 id="needs-you">Needs you</h2>
      {loading ? (
        <p className={styles.quiet} role="status">
          Loading…
        </p>
      ) : !ready ? (
        <p className={styles.quiet}>
          Requests could not be loaded.{' '}
          <button type="button" className="text-link" onClick={retry}>
            Try again
          </button>
        </p>
      ) : rows.length ? (
        <ul className={`${styles.rows} fx-menu`}>
          {rows.map(({ to, title, detail, Icon, due }) => {
            const inside = (
              <>
                <i aria-hidden="true">
                  <Icon size={19} />
                </i>
                <span>
                  <b>{title}</b>
                  <small>{detail}</small>
                </span>
                {due && <em>{due}</em>}
              </>
            );
            return (
              <li key={title}>
                {to ? (
                  <Link href={to}>
                    {inside}
                    <ChevronRight size={17} aria-hidden="true" />
                  </Link>
                ) : (
                  <div className={styles.still}>{inside}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={styles.quiet}>Nothing is waiting for you.</p>
      )}
    </section>
  );
}
