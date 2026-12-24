'use client';

import React from 'react';
import { formatTime } from '@/lib/api';
import { hourLabel, indiaMinute } from '@/lib/day-time';
import styles from './presence-curve.module.css';

const TICKS = [9 * 60, 12 * 60, 15 * 60, 18 * 60];

/**
 * People at work through today: up one for each check-in, down one for each check-out. Drawn from the
 * same rows the attendance table shows, so it needs no request of its own.
 */
export function PresenceCurve({
  rows,
  headcount,
  now,
}: {
  rows: any[];
  headcount: number;
  now: number;
}) {
  const nowAt = indiaMinute(now) ?? 0;
  const events = rows
    .flatMap((row) => {
      const inAt = indiaMinute(row.check_in_at);
      const outAt = indiaMinute(row.check_out_at);
      return [
        ...(inAt === null ? [] : [{ minute: inAt, step: 1, row }]),
        ...(outAt === null || inAt === null
          ? []
          : [{ minute: outAt < inAt ? 1440 : outAt, step: -1, row }]),
      ];
    })
    .sort((a, b) => a.minute - b.minute || b.step - a.step);
  const top = Math.max(1, headcount);
  const from = Math.min(8 * 60, ...events.map((event) => event.minute - 15));
  const to = Math.min(1440, Math.max(19 * 60, nowAt + 30));
  const x = (minute: number) => ((minute - from) / (to - from)) * 100;
  const y = (count: number) => 100 - (count / top) * 100;

  let count = 0;
  let path = 'M0 100';
  const arrivals: { row: any; left: number; top: number }[] = [];
  for (const event of events) {
    const left = x(event.minute);
    path += ` H${left}`;
    count += event.step;
    path += ` V${y(count)}`;
    if (event.step > 0) arrivals.push({ row: event.row, left, top: y(count) });
  }
  const end = Math.max(x(nowAt), events.length ? x(events[events.length - 1].minute) : 0);
  path += ` H${end}`;

  return (
    <div className={styles.chart}>
      <div
        className={styles.plot}
        role="img"
        aria-label={
          events.length
            ? `${arrivals.length} of ${headcount} people have checked in today. ${count} at work now.`
            : 'No one has checked in yet today.'
        }
      >
        <span className={styles.top}>
          {headcount} {headcount === 1 ? 'person' : 'people'}
        </span>
        {events.length ? (
          <div className={styles.drawn}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path className={styles.area} d={`${path} V100 H0 Z`} />
              <path className={styles.step} d={path} />
            </svg>
          </div>
        ) : (
          <p>No one has checked in yet.</p>
        )}
        {arrivals.map(({ row, left, top: dotTop }) => (
          <span
            key={row.employee_id}
            className={`${styles.dot}${row.status === 'LATE_ENTRY' ? ' ' + styles.late : ''}${left > 70 ? ' ' + styles.flip : ''}`}
            style={{ left: left + '%', top: dotTop + '%' }}
          >
            <span className={styles.tip}>
              <b>{row.full_name}</b> {formatTime(row.check_in_at)}
            </span>
          </span>
        ))}
        {nowAt >= from && <i className={styles.now} style={{ left: x(nowAt) + '%' }} />}
      </div>
      <div className={styles.ticks} aria-hidden="true">
        {TICKS.map((minute) => (
          <span key={minute} style={{ left: x(minute) + '%' }}>
            {hourLabel(minute)}
          </span>
        ))}
      </div>
    </div>
  );
}
