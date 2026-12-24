'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  CircleAlert,
  Clock3,
  Filter,
  Fingerprint,
  House,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { get, formatDate, formatTime, initials } from '@/lib/api';
import { today } from '@/lib/app-context';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState } from '@/components/ui/EmptyState';
import { LateDecisionModal } from '@/components/hr/LateDecisionModal';
import { dayShare, isRemoteDay, lateDecisionLabels } from '@/lib/attendance-day';
import { StatusPill } from '@/components/ui/StatusPill';
import styles from './admin-attendance.module.css';

// Job title for the line under the name; falls back to the account type when none is set.
const designation = (r: any) => r.position || (r.user_type === 'INTERN' ? 'Intern' : 'Employee');

export default function AdminAttendanceClient() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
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

  const load = async () => {
    const requestId = ++attendanceAdminRequest.current;
    if (from > to) {
      setError('The start date must be on or before the end date.');
      setLoading(false);
      return;
    }
    if (!attendanceAdminLoaded.current) setLoading(true);
    setError('');
    try {
      const data = await get('/admin/attendance?from=' + from + '&to=' + to);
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

  useEffect(() => {
    void load();
    return () => {
      attendanceAdminRequest.current += 1;
    };
  }, []);

  const filteredRows = rows.filter(
    (r) =>
      ((r.full_name || '') + ' ' + (r.employee_code || ''))
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (statusFilter === 'ALL' ||
        (statusFilter === 'PRESENT' && ['ON_TIME', 'LATE_ENTRY'].includes(r.status)) ||
        (statusFilter === 'LATE' && r.status === 'LATE_ENTRY') ||
        (statusFilter === 'ABSENT' && r.status === 'ABSENT') ||
        (statusFilter === 'LEAVE' && r.status === 'ON_LEAVE') ||
        (statusFilter === 'WFH' && isRemoteDay(r))),
  );
  const present = rows.reduce((sum, r) => sum + dayShare(r).present, 0);
  const late = rows.filter((r) => r.status === 'LATE_ENTRY').length;
  const absent = rows.reduce((sum, r) => sum + dayShare(r).absent, 0);
  const remote = rows.filter(isRemoteDay).length;

  return (
    <div className={styles.attendancePage}>
      <PageTitle
        eyebrow="ATTENDANCE, WITH CONTEXT"
        title="Attendance"
        description="Review the working day without losing the human context behind the record."
        action={
          <Button variant="soft" icon={RefreshCw} onClick={() => void load()} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh records'}
          </Button>
        }
      />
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
      <div className={`${styles.summary} admin-attendance-summary`}>
        <div>
          <span className="admin-attendance-summary-icon green">
            <Fingerprint size={17} />
          </span>
          <b>{loading ? '—' : present}</b>
          <small>Present</small>
        </div>
        <div>
          <span className="admin-attendance-summary-icon rose">
            <Clock3 size={17} />
          </span>
          <b>{loading ? '—' : late}</b>
          <small>Late</small>
        </div>
        <div>
          <span className="admin-attendance-summary-icon gold">
            <CalendarDays size={17} />
          </span>
          <b>{loading ? '—' : absent}</b>
          <small>Absent</small>
        </div>
        <div>
          <span className="admin-attendance-summary-icon blue">
            <House size={17} />
          </span>
          <b>{loading ? '—' : remote}</b>
          <small>Remote</small>
        </div>
      </div>
      <Card className={`${styles.card} admin-attendance-card`}>
        <div className="filter-toolbar admin-attendance-toolbar">
          <div className="filter-date">
            <CalendarDays size={16} />
            <label>
              <span>FROM</span>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <ArrowRight size={14} />
            <label>
              <span>TO</span>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          <div className="admin-attendance-filters">
            <div className="search-box">
              <Search size={15} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search people"
                aria-label="Search people"
              />
            </div>
            <div className="select-wrap select-small">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter attendance by status"
              >
                <option value="ALL">All status</option>
                <option value="PRESENT">Present</option>
                <option value="LATE">Late</option>
                <option value="ABSENT">Absent</option>
                <option value="WFH">Remote</option>
                <option value="LEAVE">On leave</option>
              </select>
              <ChevronDown size={14} />
            </div>
            <Button size="small" onClick={load} icon={Filter}>
              Apply
            </Button>
          </div>
        </div>
        <div className="table-scroll">
          <table aria-label="Workforce attendance management records">
            <thead>
              <tr>
                <th scope="col" className={styles.num}>
                  #
                </th>
                <th scope="col" className={styles.code}>
                  ID
                </th>
                <th scope="col">PERSON</th>
                <th scope="col">DATE</th>
                <th scope="col">CHECK IN</th>
                <th scope="col">CHECK OUT</th>
                <th scope="col">VERIFY</th>
                <th scope="col">LOCATION CHECK</th>
                <th scope="col">STATUS</th>
                <th scope="col">EXITS</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={10} className="table-message">
                    <Spinner />
                  </td>
                </tr>
              ) : filteredRows.length ? (
                filteredRows.map((r, index) => (
                  <tr key={r.id} className="table-row-click" onClick={() => selectRecord(r)}>
                    <td className={styles.num}>{index + 1}</td>
                    <td className={styles.code}>{r.employee_code}</td>
                    <td>
                      <div className="person-cell">
                        <span className="avatar avatar-table">{initials(r.full_name)}</span>
                        <span>
                          <b>{r.full_name}</b>
                          <small>{designation(r)}</small>
                        </span>
                      </div>
                    </td>
                    <td>{formatDate(r.attendance_date, { day: 'numeric', month: 'short' })}</td>
                    <td>{formatTime(r.check_in_at)}</td>
                    <td>{formatTime(r.check_out_at)}</td>
                    <td>
                      <span className="verify-tag">
                        <i />
                        {r.check_in_method || '—'}
                      </span>
                    </td>
                    <td>
                      {r.check_in_distance_m == null ? (
                        '—'
                      ) : (
                        <span className="location-audit">
                          <MapPin size={13} />
                          {Math.round(r.check_in_distance_m)} m
                          <small>±{Math.round(r.check_in_accuracy_m || 0)} m</small>
                        </span>
                      )}
                    </td>
                    <td>
                      <div className={styles.statusCell}>
                        <StatusPill value={r.status} />
                        {/* MySQL sends 0/1; `0 && …` would print a stray "0". */}
                        {Boolean(r.correction_pending) && (
                          <span className="correction-mark">Correction</span>
                        )}
                        {r.late_review && (
                          <span className="correction-mark">
                            {lateDecisionLabels[r.late_review]}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>{r.exit_count || 0}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={10}>
                    <div className="table-message">No attendance records match these filters.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="admin-attendance-foot">
          <span>
            <ShieldCheck size={14} /> GPS coordinates are stored only when the employee checks in or
            out.
          </span>
          <span>{filteredRows.length} visible records</span>
        </div>
      </Card>
      <div className="mobile-admin-attendance-list">
        {loading ? (
          <Card className="mobile-request-empty">
            <Spinner />
          </Card>
        ) : filteredRows.length ? (
          filteredRows.map((r) => (
            <button
              type="button"
              key={'mobile-' + r.id}
              className="mobile-admin-attendance-card"
              onClick={() => selectRecord(r)}
            >
              <div className="mobile-admin-attendance-top">
                <div className="person-cell">
                  <span className="avatar avatar-table">{initials(r.full_name)}</span>
                  <span>
                    <b>{r.full_name}</b>
                    <small>
                      {r.employee_code} · {designation(r)}
                    </small>
                  </span>
                </div>
                <StatusPill value={r.status} />
              </div>
              {Boolean(r.correction_pending) && <span className="correction-mark">Correction</span>}
              {r.late_review && (
                <span className="correction-mark">{lateDecisionLabels[r.late_review]}</span>
              )}
              <div className="mobile-admin-attendance-grid">
                <span>
                  <small>DATE</small>
                  <b>{formatDate(r.attendance_date, { day: 'numeric', month: 'short' })}</b>
                </span>
                <span>
                  <small>IN</small>
                  <b>{formatTime(r.check_in_at)}</b>
                </span>
                <span>
                  <small>OUT</small>
                  <b>{formatTime(r.check_out_at)}</b>
                </span>
                <span>
                  <small>VERIFY</small>
                  <b>{r.check_in_method || '—'}</b>
                </span>
              </div>
              <div className="mobile-admin-attendance-foot">
                {r.check_in_distance_m != null ? (
                  <span>
                    <MapPin size={13} />
                    {Math.round(r.check_in_distance_m)} m from HQ
                  </span>
                ) : (
                  <span>
                    <ShieldCheck size={13} />
                    No location record
                  </span>
                )}
                {r.exit_count > 0 && (
                  <span>
                    {r.exit_count} exit{r.exit_count === 1 ? '' : 's'}
                  </span>
                )}
                <ArrowRight size={14} />
              </div>
            </button>
          ))
        ) : (
          <EmptyState
            icon={Fingerprint}
            title="No attendance records match."
            body="Try a different date, person or status filter."
          />
        )}
      </div>
      <div className="attendance-audit-note">
        <div className="audit-note-icon">
          <Fingerprint size={18} />
        </div>
        <div>
          <b>What the location record means</b>
          <p>
            For a GPS check-in, the system stores a one-time latitude/longitude, reported accuracy
            and distance from the office so the attendance decision can be reviewed. WFH check-ins
            do not create office location records.
          </p>
        </div>
      </div>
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

function AdminAttendanceDrawer({
  row,
  close,
  onDecide,
}: {
  row: any;
  close: () => void;
  onDecide: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <aside
        className={`${styles.drawer} person-drawer admin-attendance-drawer`}
        role="dialog"
        aria-modal="true"
        aria-label="Attendance record details"
      >
        <div className="drawer-cover">
          <button className="icon-button drawer-close" onClick={close} aria-label="Close">
            <X size={18} />
          </button>
          <div className="drawer-attendance-mark">
            <Fingerprint size={24} />
          </div>
        </div>
        <div className="drawer-body">
          <div className="drawer-heading">
            <div>
              <span className="eyebrow">ATTENDANCE RECORD</span>
              <h2>{row.full_name}</h2>
              <p>
                {row.employee_code} ·{' '}
                {formatDate(row.attendance_date, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </p>
            </div>
            <StatusPill value={row.status} />
          </div>
          <div className="drawer-section">
            <span className="eyebrow">DAY DETAIL</span>
            <div className="drawer-facts">
              <div>
                <small>Check-in</small>
                <b>{formatTime(row.check_in_at)}</b>
              </div>
              <div>
                <small>Check-out</small>
                <b>{formatTime(row.check_out_at)}</b>
              </div>
              <div>
                <small>Verification</small>
                <b>{row.check_in_method || '—'}</b>
              </div>
              <div>
                <small>Location</small>
                <b>
                  {row.check_in_distance_m == null
                    ? 'Not recorded'
                    : Math.round(row.check_in_distance_m) + ' m from HQ'}
                </b>
              </div>
              <div>
                <small>GPS accuracy</small>
                <b>
                  {row.check_in_accuracy_m == null
                    ? '—'
                    : Math.round(row.check_in_accuracy_m) + ' m'}
                </b>
              </div>
              <div>
                <small>Exit records</small>
                <b>{row.exit_count || 0}</b>
              </div>
            </div>
          </div>
          {row.late_review && (
            <div className="drawer-section">
              <span className="eyebrow">LATE ARRIVAL</span>
              <p>
                <b>{lateDecisionLabels[row.late_review]}</b>
              </p>
              <p>Reason: {row.late_reason || 'None given yet.'}</p>
              {row.late_review_note && <p>Note: {row.late_review_note}</p>}
              <Button size="small" variant="soft" onClick={onDecide}>
                {row.late_review === 'PENDING' ? 'Decide' : 'Change decision'}
              </Button>
            </div>
          )}
          <div className="drawer-section">
            <span className="eyebrow">REVIEW STATE</span>
            <div className="attendance-review-state">
              <span className={row.correction_pending ? 'review-attention' : 'review-ok'}>
                <i />
                {row.correction_pending ? 'Correction pending' : 'No correction pending'}
              </span>
              <small>
                Technical verification details remain available to administrators for audit review.
              </small>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
