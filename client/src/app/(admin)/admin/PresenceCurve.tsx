'use client';

import React, { useRef, useState } from 'react';
import { formatTime, initials } from '@/lib/api';
import { atWorkAt, clockLabel, hourLabel, indiaMinute, shiftSpan } from '@/lib/day-time';
import { Rolling } from '@/components/ui/Rolling';
import styles from './presence-curve.module.css';

const TICKS = [9 * 60, 12 * 60, 15 * 60, 18 * 60];
const NAMES_SHOWN = 12;

/**
 * People at work through today: up one for each check-in, down one for each check-out. Slide back
 * along it to see who was in at that moment. Drawn from the same rows the attendance table shows, so
 * it needs no request of its own.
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
  const [picked, setPicked] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const nowAt = indiaMinute(now) ?? 0;
  const events = rows
    .flatMap((row) => {
      const span = shiftSpan(row);
      if (!span) return [];
      return [
        { minute: span.in, step: 1, row },
        ...(span.out === null ? [] : [{ minute: span.out, step: -1, row }]),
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

  // ---------- Going back ----------
  const canRewind = events.length > 0 && nowAt > from;
  const at = canRewind && picked !== null && picked < nowAt ? Math.max(from, picked) : null;
  const go = (minute: number) =>
    setPicked(minute >= nowAt ? null : Math.max(from, Math.round(minute)));
  const slideTo = (event: React.PointerEvent) => {
    const box = plot.current?.getBoundingClientRect();
    if (box?.width) go(from + ((event.clientX - box.left) / box.width) * (to - from));
  };
  const people = at === null ? [] : atWorkAt(rows, at);

  return (
    <div className={styles.chart}>
      <div
        ref={plot}
        className={`${styles.plot}${canRewind ? ' ' + styles.slides : ''}`}
        role="img"
        aria-label={
          events.length
            ? `${arrivals.length} of ${headcount} people have checked in today. ${count} at work now.`
            : 'No one has checked in yet today.'
        }
        onPointerDown={(event) => {
          if (!canRewind || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          slideTo(event);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) slideTo(event);
        }}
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
        {at !== null && <i className={styles.later} style={{ left: x(at) + '%' }} />}
        {nowAt >= from && <i className={styles.now} style={{ left: x(nowAt) + '%' }} />}
        {at !== null && <i className={styles.at} style={{ left: x(at) + '%' }} />}
      </div>
      {canRewind && (
        <input
          className={styles.slider}
          style={{ '--reach': x(nowAt) / 100 } as React.CSSProperties}
          type="range"
          min={from}
          max={nowAt}
          value={at ?? nowAt}
          aria-label="Time of day"
          aria-valuetext={
            at === null ? `Now, ${count} at work` : `${clockLabel(at)}, ${people.length} at work`
          }
          onChange={(event) => go(Number(event.target.value))}
          onKeyDown={(event) => {
            const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[event.key];
            if (!step) return;
            event.preventDefault();
            go((at ?? nowAt) + step);
          }}
        />
      )}
      <div className={styles.ticks} aria-hidden="true">
        {TICKS.map((minute) => (
          <span key={minute} style={{ left: x(minute) + '%' }}>
            {hourLabel(minute)}
          </span>
        ))}
      </div>
      {canRewind && (
        <div className={styles.moment}>
          {at === null ? (
            <p>Slide back along the day to see who was in.</p>
          ) : (
            <>
              <p>
                <b>{clockLabel(at)}</b>
                <span>
                  <Rolling value={people.length} /> of {headcount} at work
                </span>
                <button type="button" className="text-link" onClick={() => setPicked(null)}>
                  Back to now
                </button>
              </p>
              {people.length > 0 && (
                <ul aria-label={`At work at ${clockLabel(at)}`}>
                  {people.slice(0, NAMES_SHOWN).map((row) => (
                    <li key={row.employee_id}>
                      <span aria-hidden="true">{initials(row.full_name)}</span>
                      {row.full_name}
                    </li>
                  ))}
                  {people.length > NAMES_SHOWN && (
                    <li className={styles.more}>and {people.length - NAMES_SHOWN} more</li>
                  )}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
