'use client';

import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown, CircleAlert, Filter, RefreshCw, Search } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { get, formatDate, formatTime, initials } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { Drawer } from '@/components/ui/Drawer';
import { LateDecisionModal } from '@/components/hr/LateDecisionModal';
import { dayShare, isRemoteDay, lateDecisionLabels } from '@/lib/attendance-day';
import { methodLabel } from '@/lib/words';
import { StatusPill } from '@/components/ui/StatusPill';
import { DateBar } from '@/components/ui/DateBar';
import { useIsPhone } from '@/lib/phone';
import styles from './admin-attendance.module.css';

// Job title for the line under the name; falls back to the account type when none is set.
const designation = (r: any) => r.position || (r.user_type === 'INTERN' ? 'Intern' : 'Employee');

/** The status filters, in words, and which days each one keeps. */
const FILTERS: [string, string, (r: any) => boolean][] = [
  ['ALL', 'Everyone', () => true],
  ['PRESENT', 'Present', (r) => ['ON_TIME', 'LATE_ENTRY'].includes(r.status)],
  ['LATE', 'Late', (r) => r.status === 'LATE_ENTRY'],
  // Not here, whether or not it is late enough to call it absent.
  ['NOT_IN', 'Not in', (r) => !r.check_in_at && r.status !== 'ON_LEAVE'],
  ['ABSENT', 'Absent', (r) => r.status === 'ABSENT'],
  ['WFH', 'Remote', isRemoteDay],
  ['LEAVE', 'On leave', (r) => r.status === 'ON_LEAVE'],
];

export default function AdminAttendanceClient() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { today } = useApp();
  const [from, setFromState] = useState(() => searchParams?.get('from') || today);
  const [to, setToState] = useState(() => searchParams?.get('to') || today);
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearchState] = useState(() => searchParams?.get('search') || '');
  const [statusFilter, setStatusFilterState] = useState(() => searchParams?.get('status') || 'ALL');
  const [selected, setSelected] = useState<any>(null);
  const [deciding, setDeciding] = useState(false);
  const attendanceAdminRequest = useRef(0);
  const attendanceAdminLoaded = useRef(false);
  const recordParam = searchParams?.get('record');
  const isPhone = useIsPhone();

  const updateSearchParams = (updater: (n: URLSearchParams) => void, replace = true) => {
    const n = new URLSearchParams(searchParams?.toString() || '');
    updater(n);
    const qs = n.toString();
    const url = qs ? `${pathname}?${qs}` : pathname;
    if (replace) router.replace(url, { scroll: false });
    else router.push(url, { scroll: false });
  };

  const setFrom = (v: string) => {
    setFromState(v);
    updateSearchParams((n) => {
      n.set('from', v);
    }, true);
  };

  const setTo = (v: string) => {
    setToState(v);
    updateSearchParams((n) => {
      n.set('to', v);
    }, true);
  };

  const showDates = (first: string, last: string) => {
    setFromState(first);
    setToState(last);
    updateSearchParams((n) => {
      n.set('from', first);
      n.set('to', last);
    }, true);
    void load(first, last);
  };

  const setSearch = (v: string) => {
    setSearchState(v);
    updateSearchParams((n) => {
      if (!v) n.delete('search');
      else n.set('search', v);
    }, true);
  };

  const setStatusFilter = (v: string) => {
    setStatusFilterState(v);
    updateSearchParams((n) => {
      if (v === 'ALL') n.delete('status');
      else n.set('status', v);
    }, true);
  };

  const selectRecord = (r: any) => {
    setSelected(r);
    updateSearchParams((n) => {
      if (r) n.set('record', r.id);
      else n.delete('record');
    }, false);
  };

  useEffect(() => {
    if (recordParam && rows.length > 0) {
      const found = rows.find((r: any) => r.id === recordParam);
      if (found) setSelected(found);
    } else if (!recordParam && selected) {
      setSelected(null);
    }
  }, [recordParam, rows]);

  const load = async (first = from, last = to) => {
    const requestId = ++attendanceAdminRequest.current;
    if (first > last) {
      setError('The start date must be on or before the end date.');
      setLoading(false);
      return;
    }
    if (!attendanceAdminLoaded.current) setLoading(true);
    setError('');
    try {
      const data = await get('/admin/attendance?from=' + first + '&to=' + last);
      if (requestId !== attendanceAdminRequest.current) return;
      setRows(Array.isArray(data.records) ? data.records : []);
      attendanceAdminLoaded.current = true;
    } catch (e: any) {
      if (requestId === attendanceAdminRequest.current)
        setError(e.message || 'Attendance records could not be refreshed.');
    } finally {
      if (requestId === attendanceAdminRequest.current) setLoading(false);
    }
  };

  // Left open on today's list past midnight, the page moves on to the new day.
  const lastToday = useRef(today);
  useEffect(() => {
    if (from === lastToday.current && to === lastToday.current && today !== from) {
      setFromState(today);
      setToState(today);
      void load(today, today);
    }
    lastToday.current = today;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today]);

  useEffect(() => {
    void load();
    return () => {
      attendanceAdminRequest.current += 1;
    };
  }, []);

  const keeps = FILTERS.find(([key]) => key === statusFilter)?.[2] ?? (() => false);
  const filteredRows = rows.filter(
    (r) =>
      ((r.full_name || '') + ' ' + (r.employee_code || ''))
        .toLowerCase()
        .includes(search.toLowerCase()) && keeps(r),
  );
  const oneDay = from === to;
  const present = rows.reduce((sum, r) => sum + dayShare(r).present, 0);
  const late = rows.filter((r) => r.status === 'LATE_ENTRY').length;
  const absent = rows.reduce((sum, r) => sum + dayShare(r).absent, 0);
  const remote = rows.filter(isRemoteDay).length;

  return (
    <div className={styles.attendancePage}>
      <PageTitle
        title={isPhone ? 'Days' : 'Attendance'}
        action={
          !isPhone && (
            <Button variant="soft" icon={RefreshCw} onClick={() => void load()} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </Button>
          )
        }
      />
      {isPhone && (
        <>
          <DateBar from={from} to={to} today={today} step="day" onShow={showDates} />
          <div className="fx-chips" role="group" aria-label="Filter attendance by status">
            {FILTERS.map(([key, label, keep]) => {
              const count = rows.filter(keep).length;
              // "Not in" and "Absent" are the same people once the cutoff has passed.
              const repeats = key === 'NOT_IN' && count === rows.filter(FILTERS[4][2]).length;
              return (
                (key === 'ALL' || key === statusFilter || (count > 0 && !repeats)) && (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={statusFilter === key}
                    onClick={() => setStatusFilter(key)}
                  >
                    {label} {!loading && <small>{count}</small>}
                  </button>
                )
              );
            })}
          </div>
        </>
      )}
      {error && (
        <div className="admin-page-error" role="alert">
          <CircleAlert size={16} />
          <span>{error}</span>
          <button
            type="button"
            className="button button-soft button-small"
            onClick={() => void load()}
            disabled={loading}
          >
            Retry records
          </button>
        </div>
      )}
      <div
        className="fx-cluster"
        role="group"
        aria-label="Totals for these dates"
        hidden={isPhone && oneDay}
      >
        {(
          [
            ['Present', present, 'var(--status-green)'],
            ['Late', late, 'var(--status-yellow)'],
            ['Absent', absent, 'var(--status-red)'],
            ['Remote', remote, 'var(--sem-info-fg)'],
          ] as const
        ).map(([label, value, tone]) => (
          <div className="fx-reading" key={label}>
            <span>
              <i style={{ '--tone': tone } as React.CSSProperties} aria-hidden="true" />
              {label}
            </span>
            <b>{loading ? '—' : value}</b>
          </div>
        ))}
      </div>
      <Card className={`${styles.card} admin-attendance-card`}>
        <div
          className="fx-toolbar"
          hidden={isPhone && !search && new Set(rows.map((r) => r.employee_id)).size <= 8}
        >
          <div className="search-box">
            <Search size={16} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search people"
              aria-label="Search people"
            />
          </div>
          <div className="select-wrap" hidden={isPhone}>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter attendance by status"
            >
              {FILTERS.map(([key, label]) => (
                <option key={key} value={key}>
                  {key === 'ALL' ? 'Any status' : label}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </div>
          <div className="fx-toolbar-end fx-dates" hidden={isPhone}>
            <label>
              From
              <input
                className="input"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              To
              <input
                className="input"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            <Button variant="soft" onClick={() => void load()}>
              Show dates
            </Button>
          </div>
        </div>
        <div className="table-scroll">
          <table aria-label="Workforce attendance management records">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Date</th>
                <th scope="col">Check in</th>
                <th scope="col">Check out</th>
                <th scope="col">Checked by</th>
                <th scope="col">Exits</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="table-message">
                    <Spinner />
                  </td>
                </tr>
              ) : filteredRows.length ? (
                filteredRows.map((r) => (
                  <tr key={r.id} onClick={() => selectRecord(r)}>
                    <td>
                      <div className="person-cell">
                        <span className="avatar">{initials(r.full_name)}</span>
                        <span>
                          <button type="button" className="fx-row-open">
                            {r.full_name}
                          </button>
                          <small>
                            {r.employee_code}, {designation(r)}
                          </small>
                        </span>
                      </div>
                    </td>
                    <td className="fx-date">
                      {formatDate(r.attendance_date, { day: 'numeric', month: 'short' })}
                    </td>
                    <td>{formatTime(r.check_in_at)}</td>
                    <td>{formatTime(r.check_out_at)}</td>
                    <td>
                      {methodLabel(r.check_in_method)}
                      {r.check_in_distance_m != null && (
                        <small className="table-subline">
                          {Math.round(r.check_in_distance_m)} m from the office
                        </small>
                      )}
                    </td>
                    <td>{r.exit_count || '—'}</td>
                    <td>
                      <StatusPill value={r.status} />
                      <DayNotes row={r} />
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7}>
                    <div className="table-message">No attendance records match these filters.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="fx-rows">
          {loading ? (
            <div className="loading-panel">
              <Spinner />
            </div>
          ) : filteredRows.length ? (
            filteredRows.map((r) => (
              <button
                type="button"
                key={'mobile-' + r.id}
                className="fx-row"
                onClick={() => selectRecord(r)}
              >
                <b>{r.full_name}</b>
                <StatusPill value={r.status} />
                <p>
                  {[
                    !oneDay && formatDate(r.attendance_date, { day: 'numeric', month: 'short' }),
                    r.check_in_at &&
                      `${formatTime(r.check_in_at)} to ${r.check_out_at ? formatTime(r.check_out_at) : r.attendance_date === today ? 'now' : 'no check-out'}`,
                  ]
                    .filter(Boolean)
                    .join(', ') || designation(r)}
                  <DayNotes row={r} />
                </p>
              </button>
            ))
          ) : (
            <p className="table-message">No attendance records match these filters.</p>
          )}
        </div>
        {!loading && (
          <p className="fx-foot">
            <span>
              Location is stored only at the moment someone checks in or out. Remote check-ins store
              no location.
            </span>
            <span>
              {filteredRows.length} {filteredRows.length === 1 ? 'record' : 'records'}
            </span>
          </p>
        )}
      </Card>
      {selected && !deciding && (
        <AdminAttendanceDrawer
          row={selected}
          close={() => selectRecord(null)}
          onDecide={() => setDeciding(true)}
        />
      )}
      {selected && deciding && (
        <LateDecisionModal
          day={{
            id: selected.id,
            name: selected.full_name,
            date: selected.attendance_date,
            checkInAt: selected.check_in_at,
            reason: selected.late_reason,
            current: selected.late_review,
            note: selected.late_review_note,
          }}
          close={() => setDeciding(false)}
          onDone={() => {
            setDeciding(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

/** Anything still open on a day, under its status. MySQL sends 0/1, so test it as a boolean. */
function DayNotes({ row }: { row: any }) {
  if (!row.correction_pending && !row.late_review) return null;
  return (
    <small className="table-subline">
      {[
        row.correction_pending ? 'Correction waiting' : '',
        row.late_review ? lateDecisionLabels[row.late_review] : '',
      ]
        .filter(Boolean)
        .join(', ')}
    </small>
  );
}

function AdminAttendanceDrawer({
  row,
  close,
  onDecide,
}: {
  row: any;
  close: () => void;
  onDecide: () => void;
}) {
  return (
    <Drawer
      isOpen
      onClose={close}
      title={row.full_name}
      subtitle={`${row.employee_code}, ${formatDate(row.attendance_date, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })}`}
      badge={<StatusPill value={row.status} />}
      width="min(100vw, 480px)"
    >
      <dl className="fx-facts">
        <div>
          <dt>Check-in</dt>
          <dd>{formatTime(row.check_in_at)}</dd>
        </div>
        <div>
          <dt>Check-out</dt>
          <dd>{formatTime(row.check_out_at)}</dd>
        </div>
        <div>
          <dt>Checked by</dt>
          <dd>{methodLabel(row.check_in_method)}</dd>
        </div>
        <div>
          <dt>Distance from office</dt>
          <dd>
            {row.check_in_distance_m == null
              ? 'Not recorded'
              : `${Math.round(row.check_in_distance_m)} m, accurate to ${Math.round(row.check_in_accuracy_m || 0)} m`}
          </dd>
        </div>
        <div>
          <dt>Times left the office</dt>
          <dd>{row.exit_count || 0}</dd>
        </div>
        <div>
          <dt>Correction</dt>
          <dd>{row.correction_pending ? 'Waiting for a decision' : 'None'}</dd>
        </div>
      </dl>
      {row.late_review && (
        <section className={styles.late}>
          <h3>Late arrival: {lateDecisionLabels[row.late_review]}</h3>
          <p>Reason: {row.late_reason || 'None given yet.'}</p>
          {row.late_review_note && <p>Note: {row.late_review_note}</p>}
          <Button size="small" variant="soft" onClick={onDecide}>
            {row.late_review === 'PENDING' ? 'Decide' : 'Change decision'}
          </Button>
        </section>
      )}
    </Drawer>
  );
}
