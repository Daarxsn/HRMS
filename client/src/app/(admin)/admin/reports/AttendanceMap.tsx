'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatDate, formatTime } from '@/lib/api';
import { ChevronDown } from 'lucide-react';
import { dayShare, isRemoteDay } from '@/lib/attendance-day';
import { useIsPhone } from '@/lib/phone';
import styles from './attendance-map.module.css';

const DAYS_SHOWN = 31;
const PEOPLE_SHOWN = 12;

/** Every kind of day has its own mark as well as its own colour. */
const KINDS = {
  office: ['', 'On time'],
  remote: ['R', 'On time, remote'],
  late: ['L', 'Late'],
  waiting: ['?', 'Late, HR to decide'],
  half: ['½', 'Half day off'],
  absent: ['A', 'Absent'],
  leave: ['O', 'On leave'],
} as const;
type Kind = keyof typeof KINDS;

const kindOf = (r: any): Kind | null => {
  if (r.status === 'ON_LEAVE') return 'leave';
  if (r.status === 'ABSENT' || r.late_review === 'FULL_DAY') return 'absent';
  if (r.late_review === 'HALF_DAY') return 'half';
  if (r.late_review === 'PENDING') return 'waiting';
  if (r.status === 'LATE_ENTRY') return 'late';
  if (r.status === 'ON_TIME') return isRemoteDay(r) ? 'remote' : 'office';
  return null;
};

const times = (r: any) =>
  r.check_in_at
    ? `, ${formatTime(r.check_in_at)}${r.check_out_at ? ` to ${formatTime(r.check_out_at)}` : ', not checked out'}`
    : '';
const percent = (rows: any[]) =>
  Math.round((rows.reduce((sum, r) => sum + dayShare(r).present, 0) / rows.length) * 100);

/** Who was in on which day: people down the side, days across, each day's rate as a bar above it. */
export function AttendanceMap({ rows }: { rows: any[] }) {
  const isPhone = useIsPhone();
  const [everyone, setEveryone] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const { days, people, allDays } = useMemo(() => {
    const dates = [...new Set(rows.map((r) => String(r.attendance_date || '')).filter(Boolean))];
    dates.sort();
    const shown = dates.slice(-DAYS_SHOWN);
    const byPerson = new Map<string, { name: string; days: Map<string, any> }>();
    for (const r of rows) {
      const key = String(r.employee_code || r.full_name);
      if (!byPerson.has(key)) byPerson.set(key, { name: r.full_name || key, days: new Map() });
      byPerson.get(key)!.days.set(String(r.attendance_date), r);
    }
    return {
      allDays: dates.length,
      days: shown.map((date) => {
        const recorded = rows.filter((r) => r.attendance_date === date);
        return { date, rate: percent(recorded), total: recorded.length };
      }),
      people: [...byPerson.entries()]
        .map(([key, person]) => {
          const recorded = shown.map((date) => person.days.get(date)).filter(Boolean);
          return { key, ...person, rate: recorded.length ? percent(recorded) : null };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [rows]);

  // The newest days are the ones people come for.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [days.length]);

  const visible = everyone ? people : people.slice(0, PEOPLE_SHOWN);
  const used = new Set(rows.map(kindOf));
  const show = (event: React.PointerEvent | React.MouseEvent) =>
    setPicked((event.target as Element).closest('[data-note]')?.getAttribute('data-note') ?? null);

  const key = (
    <ul className={styles.key} aria-label="What the marks mean">
      {(Object.keys(KINDS) as Kind[])
        .filter((kind) => used.has(kind))
        .map((kind) => (
          <li key={kind}>
            {isPhone ? (
              <i className={styles.day} data-kind={kind} aria-hidden="true" />
            ) : (
              <span className={styles.mark} data-kind={kind} aria-hidden="true">
                {KINDS[kind][0]}
              </span>
            )}
            {KINDS[kind][1]}
          </li>
        ))}
    </ul>
  );
  const more = (people.length > PEOPLE_SHOWN || allDays > DAYS_SHOWN) && (
    <p>
      {allDays > DAYS_SHOWN && `Showing the last ${DAYS_SHOWN} of ${allDays} working days. `}
      {people.length > PEOPLE_SHOWN && (
        <button type="button" className="text-button" onClick={() => setEveryone(!everyone)}>
          {everyone ? `Show the first ${PEOPLE_SHOWN}` : `Show all ${people.length} people`}
        </button>
      )}
    </p>
  );

  // The table would run off the side of a phone, so each person is a line there, with the days on tap.
  if (isPhone)
    return (
      <>
        <ul className={styles.people}>
          {visible.map((person) => (
            <li key={person.key}>
              <details>
                <summary>
                  <b>{person.name}</b>
                  <span>
                    {person.rate === null ? '—' : `${person.rate}%`}
                    <ChevronDown size={16} aria-hidden="true" />
                  </span>
                  <span className={styles.strip} aria-hidden="true">
                    {days.map(({ date }) => (
                      <i
                        key={date}
                        className={styles.day}
                        data-kind={kindOf(person.days.get(date) || {}) ?? 'none'}
                      />
                    ))}
                  </span>
                </summary>
                <ol>
                  {days
                    .filter(({ date }) => kindOf(person.days.get(date) || {}))
                    .reverse()
                    .map(({ date }) => {
                      const record = person.days.get(date);
                      return (
                        <li key={date}>
                          <span>
                            {formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' })}
                          </span>
                          <span>
                            {KINDS[kindOf(record)!][1]}
                            <small>{times(record).slice(2)}</small>
                          </span>
                        </li>
                      );
                    })}
                </ol>
              </details>
            </li>
          ))}
        </ul>
        <div className={styles.foot}>
          {key}
          {more}
        </div>
      </>
    );

  return (
    <>
      <div
        className={styles.scroller}
        ref={scroller}
        // Focusable, so the arrow keys can scroll it.
        tabIndex={0}
        role="group"
        aria-label="Attendance by day, scrolls sideways"
        onPointerLeave={() => setPicked(null)}
      >
        <table
          className={styles.map}
          aria-label="Attendance by person and day"
          data-map
          onPointerOver={show}
          onClick={show}
        >
          <thead>
            <tr>
              <th scope="col" className={styles.name}>
                <span className="sr-only">Person</span>
              </th>
              {days.map((day, i) => {
                const month = day.date.slice(0, 7);
                const label = formatDate(day.date, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                });
                return (
                  <th scope="col" key={day.date} data-note={`${label}: ${day.rate}% present`}>
                    <span className="sr-only">
                      {label}, {day.rate}% present
                    </span>
                    <span className={styles.bar} aria-hidden="true">
                      <i style={{ height: `${day.rate}%` }} />
                    </span>
                    <span className={styles.date} aria-hidden="true">
                      <small>{formatDate(day.date, { weekday: 'narrow' })}</small>
                      {Number(day.date.slice(8))}
                      <em>
                        {(i === 0 || days[i - 1].date.slice(0, 7) !== month) &&
                          formatDate(day.date, { month: 'short' })}
                      </em>
                    </span>
                  </th>
                );
              })}
              <th scope="col" className={styles.rate}>
                Present
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((person) => (
              <tr key={person.key}>
                <th scope="row" className={styles.name}>
                  {person.name}
                </th>
                {days.map(({ date }) => {
                  const record = person.days.get(date);
                  const kind = record ? kindOf(record) : null;
                  if (!kind)
                    return (
                      <td key={date}>
                        <span className="sr-only">No record</span>
                      </td>
                    );
                  const [mark, words] = KINDS[kind];
                  const day = formatDate(date, {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                  });
                  return (
                    <td
                      key={date}
                      data-note={`${person.name}, ${day}: ${words.toLowerCase()}${times(record)}`}
                    >
                      <span className={styles.mark} data-kind={kind} aria-hidden="true">
                        {mark}
                      </span>
                      <span className="sr-only">
                        {words}
                        {times(record)}
                      </span>
                    </td>
                  );
                })}
                <td className={styles.rate}>{person.rate === null ? '—' : `${person.rate}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={styles.foot}>
        <p className={styles.note}>{picked || 'Point at a day, or tap it, to see the times.'}</p>
        {key}
        {more}
      </div>
    </>
  );
}
