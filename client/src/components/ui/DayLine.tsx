'use client';

import React from 'react';
import { formatTime, toInstant } from '@/lib/api';
import { hourLabel, indiaMinute, spanLabel } from '@/lib/day-time';
import styles from './DayLine.module.css';

const DAY_START = 9 * 60;
const DAY_END = 18 * 60;
const TICKS = [DAY_START, 12 * 60, 15 * 60, DAY_END];

/**
 * One person's working day drawn to scale: standard hours as the rail, the time worked on it, and
 * where the day is now. Every position comes from recorded times; nothing is estimated.
 */
export function DayLine({ row, now }: { row: any; now?: number }) {
  const inAt = indiaMinute(row?.check_in_at);
  const outAt = indiaMinute(row?.check_out_at);
  const nowAt = now == null ? null : indiaMinute(now);
  const open = inAt !== null && outAt === null;
  // A shift that ran past midnight is drawn to the end of the day it began on.
  const last = outAt ?? (open ? nowAt : null);
  const end = inAt === null || last === null ? null : last < inAt ? 1440 : last;
  const from = Math.min(DAY_START - 30, (inAt ?? DAY_START) - 15);
  const to = Math.min(1440, Math.max(DAY_END + 30, (end ?? 0) + 15, (nowAt ?? 0) + 15));
  const at = (minute: number) => ((minute - from) / (to - from)) * 100;
  const late = row?.status === 'LATE_ENTRY';

  const elapsed = (() => {
    const start = toInstant(row?.check_in_at);
    const stop = toInstant(row?.check_out_at) || (now == null ? null : new Date(now));
    return start && stop ? Math.max(0, Math.round((+stop - +start) / 60000)) : 0;
  })();
  const label =
    inAt === null
      ? 'Not checked in. Standard hours are 9 am to 6 pm.'
      : `Checked in at ${formatTime(row.check_in_at)}${
          outAt !== null
            ? `, out at ${formatTime(row.check_out_at)}`
            : now == null
              ? ', no check-out'
              : `, ${spanLabel(elapsed)} so far`
        }. Standard hours are 9 am to 6 pm.`;

  return (
    <div className={styles.line} role="img" aria-label={label}>
      <div className={styles.rail} data-day="rail">
        <i
          className={styles.hours}
          style={{ left: at(DAY_START) + '%', width: at(DAY_END) - at(DAY_START) + '%' }}
        />
        {inAt !== null && end !== null && (
          <i
            key={outAt === null ? 'open' : 'closed'}
            className={`${styles.worked}${late ? ' ' + styles.late : ''}${open ? ' ' + styles.open : ''}`}
            style={{ left: at(inAt) + '%', width: Math.max(0.6, at(end) - at(inAt)) + '%' }}
          />
        )}
        {inAt !== null && (
          <i
            className={`${styles.mark}${late ? ' ' + styles.late : ''}`}
            style={{ left: at(inAt) + '%' }}
          />
        )}
        {nowAt !== null && outAt === null && nowAt >= from && (
          <i className={styles.now} style={{ left: at(nowAt) + '%' }} />
        )}
      </div>
      <div className={styles.ticks}>
        {TICKS.map((minute) => (
          <span key={minute} style={{ left: at(minute) + '%' }}>
            {hourLabel(minute)}
          </span>
        ))}
      </div>
    </div>
  );
}
