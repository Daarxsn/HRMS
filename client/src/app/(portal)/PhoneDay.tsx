'use client';

import React from 'react';
import Link from 'next/link';
import { CalendarDays, Check, CircleAlert, Fingerprint, LogOut, X } from 'lucide-react';
import { formatTime } from '@/lib/api';
import { spanLabel } from '@/lib/day-time';
import { useApp } from '@/lib/app-context';
import { timeSpan } from '@/lib/rules';
import { Button } from '@/components/ui/Button';
import { TIME_ZONE } from '@/lib/zone';
import { DayLine } from '@/components/ui/DayLine';
import { RecordedMark } from '@/components/ui/RecordedMark';
import styles from './phone-day.module.css';

const clock = (time: Date) =>
  time.toLocaleTimeString('en-IN', {
    timeZone: TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
  });

/** Today on a phone: one figure and one round button. The computer version is in EmployeeHomeClient. */
export function PhoneDay({
  status,
  title,
  row,
  nightShift,
  holiday,
  time,
  minutesSoFar,
  remote,
  recorded,
  busy,
  stage,
  error,
  onDismiss,
  onPunch,
  onDetails,
}: {
  status: { label: string; tone: string };
  title: string;
  row: any;
  nightShift: any;
  holiday: any;
  time: Date;
  minutesSoFar: number;
  remote: boolean;
  recorded: boolean;
  busy: boolean;
  stage: string;
  error: string;
  onDismiss: () => void;
  onPunch: (type: 'check-in' | 'check-out', workLocation?: string) => void;
  onDetails: () => void;
}) {
  const { today: rules } = useApp().rules;
  const lunch = row?.lunch_minutes ?? rules.lunchMinutes;
  const checkedIn = Boolean(row?.check_in_at);
  const checkedOut = Boolean(row?.check_out_at);
  const working = nightShift || (checkedIn && !checkedOut);
  const figure =
    holiday && !nightShift
      ? holiday.name
      : nightShift || !checkedIn
        ? clock(time)
        : spanLabel(checkedOut && row.worked_minutes != null ? row.worked_minutes : minutesSoFar);
  const line = nightShift
    ? `You checked in at ${formatTime(nightShift.check_in_at)} yesterday`
    : holiday
      ? 'No attendance is expected today'
      : checkedOut
        ? `In at ${formatTime(row.check_in_at)}, out at ${formatTime(row.check_out_at)}${lunch ? `, less ${lunch} min for lunch` : ''}`
        : checkedIn
          ? `Since you checked in at ${formatTime(row.check_in_at)}`
          : `Report time ${timeSpan(rules.workStart, rules.lateFrom, ' to ')}`;
  return (
    <section
      className={`${styles.day} fx-hero employee-attendance-hero`}
      aria-label="Today’s attendance"
    >
      <span className={`status ${status.tone}`}>
        <i className="status-dot" aria-hidden="true" /> {status.label}
      </span>
      <h2 className="sr-only">{title}</h2>
      <p className={`${styles.figure}${holiday && !nightShift ? ` ${styles.words}` : ''}`}>
        {recorded && <RecordedMark />}
        <b data-day="total">{figure}</b>
      </p>
      <p className={styles.line}>{line}</p>
      {holiday && !nightShift ? (
        <Link className="button button-soft" href="/calendar">
          <CalendarDays size={17} /> View calendar
        </Link>
      ) : checkedOut && !nightShift ? (
        <span className={styles.done}>
          <Check size={34} strokeWidth={2.2} aria-hidden="true" />
          Checked out
        </span>
      ) : (
        <Button
          data-day="button"
          className={`${styles.round}${working ? ` ${styles.out}` : ''}`}
          loading={busy}
          icon={working ? LogOut : Fingerprint}
          onClick={() => onPunch(working ? 'check-out' : 'check-in')}
        >
          <span>
            {working ? 'Check out' : 'Check in'}{' '}
            {nightShift ? (
              <small>of yesterday’s shift</small>
            ) : (
              !working && remote && <small>remotely</small>
            )}
          </span>
        </Button>
      )}
      {stage && (
        <small className={styles.line} role="status" aria-live="polite">
          {stage}
        </small>
      )}
      {error && (
        <div className={`${styles.error} inline-alert alert-error`} role="alert">
          <CircleAlert size={16} />
          <span>{error}</span>
          <button type="button" className="icon-button" onClick={onDismiss} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      )}
      {nightShift && !holiday && (
        <button
          type="button"
          className="text-link"
          onClick={() => onPunch('check-in')}
          disabled={busy}
        >
          Check in for today instead
        </button>
      )}
      {!nightShift && !holiday && !checkedIn && !remote && (
        <p className={styles.line}>Your location is checked once, when you check in.</p>
      )}
      {!nightShift && !holiday && !checkedIn && remote && (
        <button
          type="button"
          className="text-link"
          onClick={() => onPunch('check-in', 'OFFICE')}
          disabled={busy}
        >
          At the office? Check in with office verification
        </button>
      )}
      {!holiday && !nightShift && checkedIn && (
        <div className={styles.rail}>
          <DayLine row={row} now={time.getTime()} />
        </div>
      )}
      {checkedIn && (
        <button type="button" className="text-link" onClick={onDetails}>
          Today’s details
        </button>
      )}
    </section>
  );
}
