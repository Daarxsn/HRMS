'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleHelp,
  Clock3,
  Fingerprint,
  House,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  Send,
  ShieldCheck,
  Timer,
  X,
} from 'lucide-react';
import { get, post, formatTime } from '@/lib/api';
import { useApp, today } from '@/lib/app-context';
import { locationFailureMessage } from '@/lib/location';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { InlineError } from '@/components/ui/InlineError';
import { Modal } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/StatusPill';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './attendance.module.css';

export default function AttendanceClient() {
  const { user, notify, refresh } = useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [todayHoliday, setTodayHoliday] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attendanceAvailable, setAttendanceAvailable] = useState(false);
  const attendanceRequest = useRef(0);
  const attendanceLoaded = useRef(false);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [flexOpen, setFlexOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionStage, setActionStage] = useState('');
  const [wfhData, setWfhData] = useState<{
    enabled: boolean;
    approvedToday: boolean;
    today: string;
    requests: any[];
  }>({
    enabled: false,
    approvedToday: false,
    today: '',
    requests: [],
  });

  const load = async () => {
    const requestId = ++attendanceRequest.current;
    if (!attendanceLoaded.current) setLoading(true);
    setError('');
    const requests = [
      get(`/attendance?from=${today.slice(0, 4)}-01-01&to=${today}`),
      get(`/calendar?year=${today.slice(0, 4)}`),
    ];
    if (user?.role !== 'ADMIN') requests.push(get('/wfh'));
    const results = await Promise.allSettled(requests);
    if (requestId !== attendanceRequest.current) return;
    const [attendance, calendar, wfh] = results;
    const unavailable: string[] = [];
    if (attendance.status === 'fulfilled') {
      setRows(attendance.value.records || []);
      setAttendanceAvailable(true);
    } else unavailable.push('attendance history');
    if (calendar.status === 'fulfilled')
      setTodayHoliday(
        (calendar.value.holidays || []).find((h: any) => h.date === today && h.kind === 'FIXED') ||
          null,
      );
    else unavailable.push('holiday calendar');
    if (user?.role !== 'ADMIN') {
      if (wfh?.status === 'fulfilled')
        setWfhData({
          enabled: Boolean(wfh.value.enabled),
          approvedToday: wfh.value.approvedToday === true,
          today: String(wfh.value.today || today).slice(0, 10),
          requests: wfh.value.requests || [],
        });
      else unavailable.push('WFH eligibility');
    }
    setError(
      unavailable.length
        ? `Could not refresh ${unavailable.join(' and ')}. Existing records are retained; retry when the connection is available.`
        : '',
    );
    attendanceLoaded.current = true;
    setLoading(false);
  };

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    refreshWhenVisible();
    const interval = window.setInterval(refreshWhenVisible, 30000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      attendanceRequest.current += 1;
    };
  }, [user?.role]);

  const current = rows.find((r) => r.attendance_date === today);
  const remoteCheckInAvailable =
    user?.role !== 'ADMIN' &&
    (wfhData.enabled ||
      wfhData.approvedToday === true ||
      wfhData.requests.some(
        (r) =>
          String(r.request_date || '').slice(0, 10) ===
            String(wfhData.today || today).slice(0, 10) &&
          String(r.status || '').toUpperCase() === 'APPROVED',
      ));

  const requestLocation = () =>
    new Promise<Record<string, number>>((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Location is not available in this browser.'));
        return;
      }
      let best: { latitude: number; longitude: number; accuracy: number } | null = null;
      let settled = false;
      let watchId: number | null = null;
      let timeoutId: number | null = null;
      const finish = (
        err: Error | null,
        value?: { latitude: number; longitude: number; accuracy: number },
      ) => {
        if (settled) return;
        settled = true;
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        if (timeoutId !== null) window.clearTimeout(timeoutId);
        if (err) reject(err);
        else resolve(value!);
      };
      const onPosition = ({ coords }: GeolocationPosition) => {
        const candidate = {
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
        };
        if (!best || candidate.accuracy < best.accuracy) best = candidate;
        if (candidate.accuracy <= 100) finish(null, candidate);
      };
      const onError = (geoError: GeolocationPositionError) => {
        if (settled) return;
        if (geoError.code === 1) {
          finish(new Error(locationFailureMessage(geoError, 'office attendance')));
          return;
        }
        if (best && best.accuracy <= 100) {
          finish(null, best);
          return;
        }
        if (geoError.code === 2 || geoError.code === 3) {
          finish(
            new Error(
              best
                ? 'Your browser could not get a precise enough location. Falling back to office Wi-Fi verification.'
                : locationFailureMessage(geoError, 'office attendance'),
            ),
          );
        }
      };
      watchId = navigator.geolocation.watchPosition(onPosition, onError, {
        enableHighAccuracy: true,
        timeout: 5000,
        maximumAge: 0,
      });
      timeoutId = window.setTimeout(
        () =>
          best
            ? best.accuracy <= 100
              ? finish(null, best)
              : finish(
                  new Error(
                    'Your browser could not get a precise enough location. Falling back to office Wi-Fi verification.',
                  ),
                )
            : finish(new Error(locationFailureMessage({ code: 3 }, 'office attendance'))),
        5000,
      );
    });

  const punch = async (type: 'check-in' | 'check-out', workLocation?: string) => {
    setActionBusy(true);
    setActionError('');
    let method =
      type === 'check-out' && current?.check_in_method === 'WFH'
        ? 'WFH'
        : type === 'check-in' && remoteCheckInAvailable && workLocation !== 'OFFICE'
          ? 'WFH'
          : 'GPS';
    setActionStage(
      method === 'WFH' ? 'Using enabled WFH access…' : 'Requesting high-accuracy location…',
    );
    try {
      let geo: Record<string, number> = {};
      if (method === 'GPS') {
        try {
          geo = await requestLocation();
        } catch {
          method = type === 'check-out' ? 'OFF_PREMISES' : 'WIFI';
          setActionStage(
            type === 'check-out'
              ? 'GPS unavailable; saving off-premises check-out…'
              : 'GPS unavailable or inaccurate; checking the approved office Wi-Fi…',
          );
        }
      }
      if (method === 'WIFI') setActionStage('Verifying the approved office network…');
      setActionStage('Saving attendance and audit record…');
      const result = await post(`/attendance/${type}`, {
        method,
        ...(type === 'check-in' && workLocation === 'OFFICE' ? { workLocation: 'OFFICE' } : {}),
        ...geo,
      });
      await load();
      const successMessage =
        method === 'WIFI'
          ? 'Attendance recorded using approved office Wi-Fi.'
          : type === 'check-in'
            ? method === 'WFH'
              ? 'Remote check-in recorded.'
              : 'Check-in recorded.'
            : method === 'WFH'
              ? 'Remote check-out recorded.'
              : 'Check-out recorded.';
      notify(
        result?.warning?.code === 'PRIOR_OPEN_SHIFT_REQUIRES_REVIEW'
          ? successMessage +
              (result.warning.hrNotified
                ? ' HR has been alerted to review earlier attendance records.'
                : ' HR review is required for earlier attendance records; the notice could not be sent.')
          : successMessage,
      );
    } catch (e: any) {
      setActionError(e.message);
    } finally {
      setActionBusy(false);
      setActionStage('');
    }
  };

  const statusLabel = todayHoliday
    ? 'Holiday'
    : !attendanceAvailable
      ? loading
        ? 'Loading'
        : 'Unavailable'
      : current?.check_in_at
        ? current.check_out_at
          ? 'Complete'
          : 'In progress'
        : 'Not checked in';
  const presentRows = rows.filter(
    (r) => ['ON_TIME', 'LATE_ENTRY'].includes(r.status) || r.check_in_at,
  );
  const lateRows = rows.filter((r) => r.status === 'LATE_ENTRY');
  const absentRows = rows.filter((r) => r.status === 'ABSENT');
  const leaveRows = rows.filter((r) => r.status === 'ON_LEAVE');
  const considered = Math.max(1, presentRows.length + absentRows.length);
  const healthPercent = Math.round((presentRows.length / considered) * 100);

  return (
    <>
      <PageTitle
        eyebrow="YOUR TIME, YOUR RECORD"
        title="Attendance"
        description="A clear history of your attendance without exposing worked-hour details."
        action={
          <button
            className="button button-soft"
            type="button"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={16} />
            {loading ? ' Refreshing…' : ' Refresh'}
          </button>
        }
      />
      {error && <InlineError>{error}</InlineError>}
      <Card
        className={`${styles.attendanceOverviewCard} attendance-overview-card attendance-redesign`}
      >
        <div className="attendance-overview-main">
          <div className="attendance-overview-kicker">
            <span className="eyebrow">TODAY · {today}</span>
            <span className="attendance-live-badge">
              <i className="pulse-dot" /> LIVE
            </span>
          </div>
          <h2>
            {todayHoliday
              ? todayHoliday.name
              : statusLabel === 'Complete'
                ? 'Attendance recorded.'
                : statusLabel === 'In progress'
                  ? 'You checked in at ' + formatTime(current.check_in_at) + '.'
                  : 'Ready when you are.'}
          </h2>
          <p>
            {todayHoliday
              ? 'No attendance action is expected today.'
              : statusLabel === 'Complete'
                ? 'Your attendance entry is complete for today.'
                : statusLabel === 'In progress'
                  ? 'Your workday is underway. Check out when you finish.'
                  : remoteCheckInAvailable
                    ? 'WFH access is enabled. Check in remotely without GPS, office Wi-Fi, or office geofencing.'
                    : 'Check in when you arrive. Your office location is verified only when you press the attendance action.'}
          </p>
          {actionStage && (
            <small className="attendance-progress" role="status" aria-live="polite">
              {actionStage}
            </small>
          )}
          {actionError && (
            <div className="attendance-action-error" role="alert">
              <CircleAlert size={15} />
              <span>{actionError}</span>
              <button type="button" onClick={() => setActionError('')} aria-label="Dismiss">
                <X size={14} />
              </button>
            </div>
          )}
          <div className="attendance-overview-meta">
            <span>
              <Clock3 size={15} /> 9:00–9:30 AM report window
            </span>
            <span>
              <ShieldCheck size={15} /> One-time verification
            </span>
            <span>
              {remoteCheckInAvailable ? <House size={15} /> : <MapPin size={15} />}{' '}
              {remoteCheckInAvailable ? 'Remote check-in enabled' : 'Pune HQ'}
            </span>
          </div>
        </div>
        <div className="attendance-overview-state">
          <div
            className={
              'attendance-state-ring attendance-state-' +
              statusLabel.toLowerCase().replaceAll(' ', '-')
            }
          >
            {statusLabel === 'Complete' ? (
              <Check size={28} />
            ) : statusLabel === 'In progress' ? (
              <Clock3 size={28} />
            ) : todayHoliday ? (
              <CalendarDays size={28} />
            ) : (
              <Fingerprint size={28} />
            )}
          </div>
          <b>{statusLabel}</b>
          {todayHoliday ? (
            <Link className="button button-soft button-small" href="/calendar">
              View calendar
            </Link>
          ) : !attendanceAvailable ? (
            <Button size="small" loading={loading} icon={RefreshCw} onClick={() => void load()}>
              Retry attendance
            </Button>
          ) : statusLabel === 'In progress' ? (
            <Button
              size="small"
              loading={actionBusy}
              icon={LogOut}
              onClick={() => punch('check-out')}
            >
              Check out
            </Button>
          ) : statusLabel === 'Complete' ? (
            <Link className="button button-soft button-small" href="/">
              Overview
            </Link>
          ) : (
            <Button
              size="small"
              loading={actionBusy}
              icon={LogIn}
              onClick={() => punch('check-in')}
            >
              {remoteCheckInAvailable ? 'Check in remotely' : 'Check in'}
            </Button>
          )}
          {!todayHoliday && !current?.check_in_at && remoteCheckInAvailable && (
            <button
              type="button"
              className="text-link attendance-office-alternative"
              onClick={() => void punch('check-in', 'OFFICE')}
              disabled={actionBusy}
            >
              At the office? Check in with office verification
            </button>
          )}
          <small className="attendance-last-updated">Auto-refreshes every 30 sec</small>
        </div>
      </Card>
      <Card className={`${styles.attendanceHealthCard} attendance-health-card`}>
        <div className="attendance-health-head">
          <div>
            <span className="eyebrow">ATTENDANCE PATTERN</span>
            <h2>Your year at a glance</h2>
            <p>A calm summary of the days recorded so far.</p>
          </div>
          <div className="attendance-health-score">
            <b>{loading ? '—' : healthPercent}%</b>
            <small>present pattern</small>
          </div>
        </div>
        <div className="attendance-health-metrics">
          <div>
            <span className="health-bar green" />
            <b>{loading ? '—' : presentRows.length}</b>
            <small>Present</small>
          </div>
          <div>
            <span className="health-bar red" />
            <b>{loading ? '—' : lateRows.length}</b>
            <small>Late</small>
          </div>
          <div>
            <span className="health-bar gold" />
            <b>{loading ? '—' : leaveRows.length}</b>
            <small>Leave</small>
          </div>
          <div>
            <span className="health-bar gray" />
            <b>{loading ? '—' : absentRows.length}</b>
            <small>Absent</small>
          </div>
        </div>
      </Card>
      <AttendanceHistoryExplorer rows={rows} loading={loading} />
      <div className={`${styles.attendanceSupportGrid} attendance-support-grid`}>
        <Card className="help-card">
          <div className="help-top">
            <span>
              <CircleHelp size={17} />
            </span>
            <h3>Need to correct a day?</h3>
          </div>
          <p>
            Forgot to check in, check out, or had a location issue? Ask an administrator to review
            the day.
          </p>
          <button className="text-link" onClick={() => setCorrectionOpen(true)}>
            Request correction <ArrowRight size={14} />
          </button>
        </Card>
        <Card className="help-card flex-help">
          <div className="help-top">
            <span>
              <Timer size={17} />
            </span>
            <h3>Need a flex start?</h3>
          </div>
          <p>Request an adjusted start between 9:00 and 10:30 AM for administrator approval.</p>
          <button className="text-link" onClick={() => setFlexOpen(true)}>
            Request flex start <ArrowRight size={14} />
          </button>
        </Card>
      </div>
      {correctionOpen && (
        <CorrectionModal
          close={() => setCorrectionOpen(false)}
          onDone={() => {
            setCorrectionOpen(false);
            notify('Your correction request was sent for review.');
            load();
          }}
        />
      )}
      {flexOpen && (
        <FlexModal
          close={() => setFlexOpen(false)}
          onDone={() => {
            setFlexOpen(false);
            notify('Your flex-start request was sent to the administrator.');
            refresh();
          }}
        />
      )}
    </>
  );
}

function AttendanceHistoryExplorer({ rows, loading }: { rows: any[]; loading: boolean }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const dateParam = searchParams.get('date');
  const initialDate = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : today;
  const [month, setMonth] = useState(
    () => new Date(Number(initialDate.slice(0, 4)), Number(initialDate.slice(5, 7)) - 1, 1),
  );
  const [selected, setSelectedState] = useState(initialDate);
  const setSelected = (d: string) => {
    setSelectedState(d);
    const n = new URLSearchParams(searchParams?.toString() || '');
    if (d === today) n.delete('date');
    else n.set('date', d);
    const query = n.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  const year = month.getFullYear();
  const monthNo = month.getMonth();
  const prefix = `${year}-${String(monthNo + 1).padStart(2, '0')}`;
  const monthRows = rows.filter((r) => String(r.attendance_date).startsWith(prefix));
  const byDate = new Map(monthRows.map((r) => [r.attendance_date, r]));
  const days = new Date(year, monthNo + 1, 0).getDate();
  const first = new Date(year, monthNo, 1).getDay();
  const cells = Array.from({ length: Math.ceil((first + days) / 7) * 7 }, (_, i) => {
    const d = i - first + 1;
    if (d < 1 || d > days) return null;
    const date = `${year}-${String(monthNo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return { date, day: d, row: byDate.get(date) };
  });
  const counts = { present: 0, absent: 0, wfh: 0, leave: 0 };
  monthRows.forEach((r) => {
    if (['ON_TIME', 'LATE_ENTRY'].includes(r.status)) counts.present++;
    else if (r.status === 'ABSENT') counts.absent++;
    else if (r.status === 'WFH' || r.check_in_method === 'WFH') counts.wfh++;
    else if (r.status === 'ON_LEAVE') counts.leave++;
  });
  const selectedRow = byDate.get(selected);
  const selectedDate = new Date(selected + 'T12:00:00');
  const move = (delta: number) => {
    setMonth(new Date(year, monthNo + delta, 1));
    setSelected(new Date(year, monthNo + delta, 1).toISOString().slice(0, 10));
  };
  const statusClass = (row: any) =>
    row?.status ? String(row.status).toLowerCase().replaceAll('_', '-') : 'empty';
  return (
    <section className={`${styles.attendanceHistoryExplorer} attendance-history-explorer`}>
      <div className="section-head attendance-section-head">
        <div>
          <h2>Attendance history</h2>
          <p>Choose a month, scan the pattern, and open a day for details.</p>
        </div>
        <div className="history-year">
          <CalendarDays size={15} />
          {year}
        </div>
      </div>
      <Card className="attendance-history-card">
        <div className="history-toolbar">
          <div>
            <span className="eyebrow">MONTHLY VIEW</span>
            <h3>
              {new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(month)}
            </h3>
          </div>
          <div className="history-month-nav">
            <button className="icon-button" onClick={() => move(-1)} aria-label="Previous month">
              <ChevronLeft size={18} />
            </button>
            <button
              className="button button-soft button-small"
              onClick={() => {
                setMonth(new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, 1));
                setSelected(today);
              }}
            >
              This month
            </button>
            <button className="icon-button" onClick={() => move(1)} aria-label="Next month">
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
        <div className="history-summary">
          <div>
            <span className="history-stat-dot dot-present" />
            <small>Present</small>
            <b>{counts.present}</b>
          </div>
          <div>
            <span className="history-stat-dot dot-absent" />
            <small>Absent</small>
            <b>{counts.absent}</b>
          </div>
          <div>
            <span className="history-stat-dot dot-wfh" />
            <small>Remote</small>
            <b>{counts.wfh}</b>
          </div>
          <div>
            <span className="history-stat-dot dot-leave" />
            <small>Leave</small>
            <b>{counts.leave}</b>
          </div>
        </div>
        <div className="history-workspace">
          <div className="history-calendar">
            <div className="history-weekdays">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                <span key={i}>{d}</span>
              ))}
            </div>
            <div className="history-days">
              {loading ? (
                <div className="history-loading">
                  <Spinner />
                </div>
              ) : (
                cells.map((cell, i) =>
                  cell ? (
                    <button
                      key={cell.date}
                      type="button"
                      className={`history-day history-${statusClass(cell.row)}${cell.date === selected ? ' history-selected' : ''}${cell.date === today ? ' history-today' : ''}`}
                      onClick={() => setSelected(cell.date)}
                      title={
                        cell.row?.status ? StatusPillLabel(cell.row.status) : 'No attendance record'
                      }
                    >
                      <span>{cell.day}</span>
                      <i />
                    </button>
                  ) : (
                    <span key={'empty-' + i} className="history-day history-blank" />
                  ),
                )
              )}
            </div>
            <div className="history-legend">
              <span>
                <i className="dot-present" />
                <small>Present</small>
              </span>
              <span>
                <i className="dot-absent" />
                <small>Absent</small>
              </span>
              <span>
                <i className="dot-wfh" />
                <small>Remote</small>
              </span>
              <span>
                <i className="dot-leave" />
                <small>Leave</small>
              </span>
            </div>
          </div>
          <div className="history-detail">
            <div className="history-detail-top">
              <span className="eyebrow">SELECTED DAY</span>
              {selected === today && <span className="today-chip">TODAY</span>}
            </div>
            <h4>
              {new Intl.DateTimeFormat('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              }).format(selectedDate)}
            </h4>
            {selectedRow ? (
              <>
                <StatusPill value={selectedRow.status} />
                <div className="history-detail-list">
                  <div>
                    <small>DAY TYPE</small>
                    <b>
                      {selectedRow.check_in_method === 'WFH' || selectedRow.status === 'WFH'
                        ? 'Remote'
                        : 'Office'}
                    </b>
                  </div>
                  <div>
                    <small>CHECK-IN</small>
                    <b>{selectedRow.check_in_at ? formatTime(selectedRow.check_in_at) : '—'}</b>
                  </div>
                  <div>
                    <small>CHECK-OUT</small>
                    <b>
                      {selectedRow.check_out_at
                        ? formatTime(selectedRow.check_out_at)
                        : selectedRow.check_in_at
                          ? 'In progress'
                          : '—'}
                    </b>
                  </div>
                </div>
              </>
            ) : (
              <div className="history-empty">
                <CalendarDays size={18} />
                <b>No attendance entry</b>
                <small>This day has no recorded attendance.</small>
              </div>
            )}
          </div>
        </div>
      </Card>
    </section>
  );
}

function StatusPillLabel(value: string) {
  const labels: Record<string, string> = {
    ON_TIME: 'On time',
    LATE_ENTRY: 'Late entry',
    ABSENT: 'Absent',
    WFH: 'Working remotely',
    ON_LEAVE: 'On leave',
  };
  return labels[value] || value || 'No attendance record';
}

function CorrectionModal({ close, onDone }: { close: () => void; onDone: () => void }) {
  const [date, setDate] = useState(today);
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/attendance/corrections', {
        date,
        requestedCheckIn: checkIn ? new Date(checkIn).toISOString() : undefined,
        requestedCheckOut: checkOut ? new Date(checkOut).toISOString() : undefined,
        reason,
      });
      onDone();
    } catch (x: any) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Request an attendance correction"
      subtitle="A short note helps the administrator review the day."
      close={close}
    >
      <ValidatedForm className="form-stack" onSubmit={submit}>
        {error && <InlineError>{error}</InlineError>}
        <label className="form-field">
          <span>Work date</span>
          <input
            aria-label="Work date"
            type="date"
            value={date}
            max={today}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </label>
        <div className="form-two">
          <label className="form-field">
            <span>
              Correct check-in <small>(optional)</small>
            </span>
            <input
              type="datetime-local"
              value={checkIn}
              onChange={(e) => setCheckIn(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>
              Correct check-out <small>(optional)</small>
            </span>
            <input
              type="datetime-local"
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
            />
          </label>
        </div>
        <label className="form-field">
          <span>What happened?</span>
          <textarea
            aria-label="What happened?"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="For example: I missed the checkout because my phone battery ran out."
            minLength={8}
            maxLength={1000}
            required
          />
        </label>
        <div className="form-modal-actions">
          <Button variant="soft" type="button" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} icon={Send}>
            Send for review
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}

function FlexModal({ close, onDone }: { close: () => void; onDone: () => void }) {
  const [date, setDate] = useState(today);
  const [startTime, setStart] = useState('10:00');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/attendance/flex-requests', { date, startTime, reason });
      onDone();
    } catch (x: any) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Request a flexible start"
      subtitle="The policy allows 9:00–10:30 AM with manager approval."
      close={close}
    >
      <ValidatedForm className="form-stack" onSubmit={submit}>
        {error && <InlineError>{error}</InlineError>}
        <label className="form-field">
          <span>Date</span>
          <input
            aria-label="Date"
            type="date"
            value={date}
            min={today}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </label>
        <label className="form-field">
          <span>Requested start</span>
          <input
            aria-label="Requested start"
            type="time"
            min="09:00"
            max="10:30"
            value={startTime}
            onChange={(e) => setStart(e.target.value)}
            required
          />
        </label>
        <label className="form-field">
          <span>Context for your manager</span>
          <textarea
            aria-label="Context for your manager"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Share any details that would be helpful."
            minLength={8}
            maxLength={1000}
            required
          />
        </label>
        <div className="form-modal-actions">
          <Button variant="soft" type="button" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} icon={Send}>
            Request approval
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}
