'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, CircleAlert } from 'lucide-react';
import { dayRange, formatDate, get } from '@/lib/api';
import {
  addDays,
  countLeave,
  countsAsLeave,
  daysBetween,
  monthWeeks,
  quarterOf,
  type CalendarHoliday,
} from '@/lib/leave-days';
import { addMonths, dayCount, monthName } from '@/lib/months';
import { useApp } from '@/lib/app-context';
import { listOf } from '@/lib/rule-words';
import { isDayOff, rulesOn, type RuleBook } from '@/lib/rules';
import { leaveLabel } from '@/lib/words';
import { Gauge } from '@/components/ui/Gauge';
import { Rolling } from '@/components/ui/Rolling';
import styles from './leave-calendar.module.css';

type Holidays = Map<string, CalendarHoliday>;
type Balance = { type: string; accrued: number; remaining: number; reviewRequired?: boolean };
type Range = { start: string; end: string };

const round = (days: number) => Math.round(days * 10) / 10;
const inOrder = (a: string, b: string): Range =>
  a <= b ? { start: a, end: b } : { start: b, end: a };

/** "2 Sundays and Republic Day are already off, so they do not count." */
function skippedLine(days: string[], holidays: Holidays, book: RuleBook) {
  const off = days.filter((date) => !countsAsLeave(date, holidays, book));
  if (!off.length) return '';
  const weekly = new Map<string, number>();
  const names: string[] = [];
  for (const date of off) {
    const weekday = formatDate(date, { weekday: 'long' });
    if (isDayOff(book, date)) weekly.set(weekday, (weekly.get(weekday) ?? 0) + 1);
    else names.push(holidays.get(date)!.name);
  }
  const counts = [...weekly].map(([weekday, n]) => `${n} ${weekday}${n === 1 ? '' : 's'}`);
  return `${listOf([...counts, ...names])} ${off.length === 1 ? 'is already off and does' : 'are already off and do'} not count.`;
}

/**
 * Choose leave by dragging across the days, or by choosing the first and then the last. Days that are
 * already off stay unpainted, and the ring shows what would be left. The date fields hold the same dates.
 */
export function LeaveCalendar({
  today,
  start,
  end,
  half,
  type,
  balances,
  requests,
  version,
  onChange,
  onCount,
}: {
  today: string;
  start: string;
  end: string;
  half: boolean;
  type: string;
  balances: Balance[];
  requests: any[];
  version: number;
  onChange: (start: string, end: string) => void;
  /** What the chosen days cost, in words, for the next step of the form on a phone. */
  onCount?: (words: string) => void;
}) {
  const { book } = useApp().rules as { book: RuleBook };
  const thisYear = Number(today.slice(0, 4));
  const last = `${thisYear + 1}-12-31`;
  const [month, setMonth] = useState((start || today).slice(0, 7));
  const [calendars, setCalendars] = useState<Record<string, Holidays | 'failed'>>({});
  const [otherYear, setOtherYear] = useState<{ key: string; rows: Balance[] } | null>(null);
  const [drag, setDrag] = useState<{ from: string; to: string; moved: boolean } | null>(null);
  const [focused, setFocused] = useState('');
  // The one day chosen so far, when the next choice may still be the last day.
  const [open, setOpen] = useState('');
  const grid = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  const lastPointer = useRef(0);

  const valid = Boolean(start && end && start >= today && start <= end && end <= last);
  const chosen: Range | null = drag?.moved
    ? half
      ? { start: drag.to, end: drag.to }
      : inOrder(drag.from, drag.to)
    : valid
      ? { start, end }
      : null;

  // ---------- What the days are: holidays by year, and next year's balance when it is needed ----------
  const years = [...new Set([month, chosen?.start || month, chosen?.end || month])]
    .map((date) => date.slice(0, 4))
    .filter((year, i, all) => all.indexOf(year) === i);
  const missing = years.filter((year) => !calendars[year]).join();
  useEffect(() => {
    if (!missing) return;
    let active = true;
    for (const year of missing.split(','))
      get(`/calendar?year=${year}`)
        .then(
          (result): Holidays | 'failed' =>
            new Map((result.holidays || []).map((h: CalendarHoliday) => [h.date, h])),
        )
        .catch((): Holidays | 'failed' => 'failed')
        .then((found) => active && setCalendars((known) => ({ ...known, [year]: found })));
    return () => {
      active = false;
    };
  }, [missing]);

  const startYear = Number((chosen?.start || today).slice(0, 4));
  const otherKey = startYear !== thisYear && type !== 'LEARNING' ? `${startYear}:${version}` : '';
  useEffect(() => {
    if (!otherKey) return;
    let active = true;
    get(`/leave/balances?year=${otherKey.split(':')[0]}`)
      .then((result) => active && setOtherYear({ key: otherKey, rows: result.balances || [] }))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [otherKey]);

  // Dates from the fields or the planner bring their month into view.
  useEffect(() => {
    if (valid) setMonth(start.slice(0, 7));
  }, [start, valid]);

  const holidays: Holidays = new Map(
    years.flatMap((year) => {
      const found = calendars[year];
      return found && found !== 'failed' ? [...found] : [];
    }),
  );
  const holidaysFailed = years.some((year) => calendars[year] === 'failed');
  const holidaysReady = !missing && !holidaysFailed;

  const asked = new Map<string, string>();
  for (const r of requests)
    if (r.status === 'PENDING' || r.status === 'APPROVED')
      for (const date of daysBetween(String(r.start_date), String(r.end_date)))
        asked.set(date, r.status);

  // ---------- What the choice costs ----------
  const days = chosen ? daysBetween(chosen.start, chosen.end) : [];
  const counted = chosen ? countLeave(chosen.start, chosen.end, holidays, book) : 0;
  const cost = half ? Math.min(0.5, counted) : counted;
  const acrossYears = Boolean(chosen && chosen.start.slice(0, 4) !== chosen.end.slice(0, 4));
  const clash = days.find((date) => asked.has(date) && countsAsLeave(date, holidays, book));

  const pool = (() => {
    if (type === 'LEARNING') {
      const quarter = quarterOf(chosen?.start || today);
      const used = requests
        .filter(
          (r) =>
            r.leave_type === 'LEARNING' &&
            (r.status === 'PENDING' || r.status === 'APPROVED') &&
            quarterOf(String(r.start_date)) === quarter,
        )
        .reduce((sum, r) => sum + Number(r.days || 0), 0);
      // Learning time is counted by the quarter, not the year.
      const allowed = rulesOn(book, chosen?.start || today).learningPerQuarter;
      return { of: allowed, left: Math.max(0, allowed - used) };
    }
    const rows = otherKey ? (otherYear?.key === otherKey ? otherYear.rows : []) : balances;
    const row = rows.find((b) => b.type === (type === 'SICK' ? 'CASUAL' : type));
    return row && !row.reviewRequired
      ? { of: Number(row.accrued), left: Number(row.remaining) }
      : null;
  })();
  const after = pool ? round(pool.left - cost) : 0;
  const poolName =
    type === 'CASUAL' || type === 'SICK' ? 'casual + sick' : leaveLabel(type).toLowerCase();

  // ---------- Choosing ----------
  const within = (date: string) => date >= today && date <= last;
  const choose = (date: string, extend = false) => {
    if (!within(date)) return;
    const from = extend ? open || (valid ? start : '') : open;
    if (!half && from && (extend ? from !== date : date > from)) {
      const range = inOrder(from, date);
      onChange(range.start, range.end);
      if (!extend) setOpen('');
    } else {
      onChange(date, date);
      setOpen(half ? '' : date);
    }
  };
  const dateAt = (x: number, y: number) =>
    document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-date]')?.dataset.date || '';

  const press = (event: React.PointerEvent) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const date = dateAt(event.clientX, event.clientY);
    if (!within(date)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ from: date, to: date, moved: false });
  };
  const move = (event: React.PointerEvent) => {
    if (!drag) return;
    const under = dateAt(event.clientX, event.clientY);
    if (!under) return;
    const date = under < today ? today : under;
    if (date !== drag.to) setDrag({ ...drag, to: date, moved: true });
  };
  const release = (event: React.PointerEvent) => {
    if (!drag) return;
    lastPointer.current = event.timeStamp;
    setDrag(null);
    setFocused(drag.to);
    if (!drag.moved) return choose(drag.from);
    const range = half ? { start: drag.to, end: drag.to } : inOrder(drag.from, drag.to);
    setOpen('');
    onChange(range.start, range.end);
  };

  // ---------- Keyboard: arrows move, Shift and an arrow stretches, Enter chooses ----------
  const reachable = (date: string) => date.slice(0, 7) === month && within(date);
  const tabStop =
    [focused, chosen?.start || '', today].find((date) => date && reachable(date)) ||
    (`${month}-01` >= today ? `${month}-01` : today);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-date="${tabStop}"]`)?.focus();
  }, [tabStop, month]);

  const showMonth = (next: string) => {
    if (next >= today.slice(0, 7) && next <= last.slice(0, 7)) setMonth(next);
  };
  const keyDown = (event: React.KeyboardEvent) => {
    const from = (event.target as HTMLElement).dataset.date;
    if (!from) return;
    const weekday = new Date(`${from}T12:00:00Z`).getUTCDay();
    const monthBy = (count: number) => {
      const next = addMonths(from.slice(0, 7), count);
      const same = `${next}-${from.slice(8)}`;
      return monthWeeks(next).flat().includes(same)
        ? same
        : addDays(`${addMonths(next, 1)}-01`, -1);
    };
    const target = {
      ArrowLeft: () => addDays(from, -1),
      ArrowRight: () => addDays(from, 1),
      ArrowUp: () => addDays(from, -7),
      ArrowDown: () => addDays(from, 7),
      Home: () => addDays(from, -weekday),
      End: () => addDays(from, 6 - weekday),
      PageUp: () => monthBy(-1),
      PageDown: () => monthBy(1),
    }[event.key]?.();
    if (!target) return;
    event.preventDefault();
    const next = target < today ? today : target > last ? last : target;
    if (event.shiftKey && event.key.startsWith('Arrow') && !half) {
      // Stretches from the day the choice began on, whichever way it goes.
      const anchor = open || from;
      const range = inOrder(anchor, next);
      setOpen(anchor);
      onChange(range.start, range.end);
    }
    moveFocus.current = next !== from;
    setFocused(next);
    setMonth(next.slice(0, 7));
  };

  // ---------- Drawing ----------
  const painted = (date: string | null | undefined) =>
    Boolean(
      date &&
      chosen &&
      date >= chosen.start &&
      date <= chosen.end &&
      countsAsLeave(date, holidays, book),
    );
  const label = (date: string) => {
    const holiday = holidays.get(date);
    return [
      formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' }),
      holiday && `${holiday.name}, ${holiday.kind === 'FIXED' ? 'holiday' : 'floating holiday'}`,
      asked.has(date) && 'leave already asked for',
    ]
      .filter(Boolean)
      .join(', ');
  };
  const notes = [
    ...[...holidays.values()]
      .filter((h) => h.date.startsWith(month) && h.date >= today)
      .map((h) => ({
        date: h.date,
        text: h.kind === 'FIXED' ? h.name : `${h.name}, a floating holiday`,
        asked: false,
      })),
    ...requests
      .filter(
        (r) =>
          (r.status === 'PENDING' || r.status === 'APPROVED') &&
          String(r.start_date).slice(0, 7) <= month &&
          String(r.end_date).slice(0, 7) >= month,
      )
      .map((r) => ({
        date: String(r.start_date),
        text: `${dayRange(String(r.start_date), String(r.end_date))}, ${r.status === 'APPROVED' ? 'leave approved' : 'leave waiting for approval'}`,
        asked: true,
      })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const skipped = holidaysReady ? skippedLine(days, holidays, book) : '';
  const problem = !chosen
    ? ''
    : acrossYears
      ? 'Send a separate request for each calendar year.'
      : clash
        ? `You already asked for leave on ${dayRange(clash)}.`
        : holidaysReady && counted === 0
          ? 'You are already off then. Choose a working day.'
          : holidaysReady && pool && cost > pool.left
            ? `That is ${dayCount(round(cost - pool.left))} more than you have left.`
            : '';
  const summary =
    chosen && holidaysReady
      ? `${dayRange(chosen.start, chosen.end)}. ${dayCount(cost)} of leave. ${skipped} ${problem}`
      : '';
  const count =
    valid && holidaysReady
      ? `${dayCount(cost)}${pool ? `, ${dayCount(Math.max(0, after))} left afterwards` : ''}`
      : '';
  useEffect(() => onCount?.(count), [count, onCount]);

  return (
    <div className={styles.picker} role="group" aria-label="Choose your days">
      <div className={styles.calendar}>
        <div className={styles.head}>
          <button
            type="button"
            className="icon-button"
            aria-label="Earlier month"
            disabled={month <= today.slice(0, 7)}
            onClick={() => showMonth(addMonths(month, -1))}
          >
            <ChevronLeft size={18} />
          </button>
          <b aria-live="polite">{monthName(month)}</b>
          <button
            type="button"
            className="icon-button"
            aria-label="Later month"
            disabled={month >= last.slice(0, 7)}
            onClick={() => showMonth(addMonths(month, 1))}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <div className={styles.weekdays} aria-hidden="true">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <div
          ref={grid}
          className={styles.grid}
          onPointerDown={press}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={() => setDrag(null)}
          onKeyDown={keyDown}
        >
          {monthWeeks(month).map((week, w) => (
            <div key={w} className={styles.week}>
              {week.map((date, i) =>
                date ? (
                  <button
                    key={date}
                    type="button"
                    data-date={date}
                    disabled={!within(date)}
                    tabIndex={date === tabStop ? 0 : -1}
                    aria-pressed={Boolean(chosen && date >= chosen.start && date <= chosen.end)}
                    aria-current={date === today ? 'date' : undefined}
                    aria-label={label(date)}
                    className={[
                      styles.day,
                      countsAsLeave(date, holidays, book) ? '' : styles.off,
                      painted(date) ? styles.painted : '',
                      painted(date) && !painted(week[i - 1]) ? styles.first : '',
                      painted(date) && !painted(week[i + 1]) ? styles.last : '',
                      chosen && date >= chosen.start && date <= chosen.end && !painted(date)
                        ? styles.skipped
                        : '',
                      drag && drag.to < drag.from ? styles.backwards : '',
                      asked.has(date) ? styles.asked : '',
                      holidays.has(date) ? styles.holiday : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onFocus={() => setFocused(date)}
                    onClick={(event) => {
                      // A press already chose the day; this is for the keyboard and screen readers.
                      if (event.timeStamp - lastPointer.current > 400 || !lastPointer.current)
                        choose(date);
                    }}
                  >
                    <span>{Number(date.slice(8))}</span>
                  </button>
                ) : (
                  <span key={i} />
                ),
              )}
            </div>
          ))}
        </div>
        {notes.length > 0 && (
          <ul className={styles.notes}>
            {notes.map((note) => (
              <li key={note.text + note.date} className={note.asked ? styles.askedNote : undefined}>
                {!note.asked && <b>{Number(note.date.slice(8))}</b>} {note.text}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={styles.side}>
        {pool && (
          <div className={styles.left}>
            <Gauge value={Math.max(0, after)} of={pool.of}>
              <Rolling value={Math.max(0, after)} />
            </Gauge>
            <span>
              {poolName} left{cost > 0 ? ' after this' : type === 'LEARNING' ? ' this quarter' : ''}
            </span>
          </div>
        )}
        <div className={styles.words}>
          {!chosen ? (
            <p>
              {half
                ? 'Choose the day.'
                : 'Drag across the days you want, or choose the first and then the last.'}
            </p>
          ) : (
            <>
              {holidaysReady && (
                <b>
                  <Rolling value={cost} /> {cost === 1 ? 'day' : 'days'}
                </b>
              )}
              <p>{dayRange(chosen.start, chosen.end)}</p>
              {skipped && <p>{skipped}</p>}
            </>
          )}
          {holidaysFailed && (
            <p>
              The holidays did not load, so the days are not counted here.{' '}
              <button type="button" className="text-link" onClick={() => setCalendars({})}>
                Try again
              </button>
            </p>
          )}
          {problem && (
            <p className={styles.problem}>
              <CircleAlert size={15} aria-hidden="true" /> {problem}
            </p>
          )}
        </div>
        <span className="sr-only" role="status">
          {drag ? '' : summary}
        </span>
      </div>
    </div>
  );
}
