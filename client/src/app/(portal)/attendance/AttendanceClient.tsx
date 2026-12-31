'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  LogIn,
  LogOut,
  RefreshCw,
  Send,
  Timer,
  X,
} from 'lucide-react';
import { TIME_ZONE, instantAt } from '@/lib/zone';
import { get, post, formatDate, formatTime, toInstant } from '@/lib/api';
import { addDays } from '@/lib/leave-days';
import { rulesOn, timeSpan } from '@/lib/rules';
import { useApp } from '@/lib/app-context';
import { dayShare, isRemoteDay, lateArrivalNotice, lateDecisionLabels } from '@/lib/attendance-day';
import { useVisibleRefresh } from '@/lib/use-visible-refresh';
import { locationFailureMessage } from '@/lib/location';
import { dayBefore, openNightShift, spanLabel, useNow } from '@/lib/day-time';
import { withMotion } from '@/lib/motion';
import { buzz, useAsk, useIsPhone } from '@/lib/phone';
import { DayLine } from '@/components/ui/DayLine';
import { RecordedMark } from '@/components/ui/RecordedMark';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { InlineError } from '@/components/ui/InlineError';
import { Modal } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/StatusPill';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { MonthCheck } from './MonthCheck';
import styles from './attendance.module.css';

export default function AttendanceClient() {
  const { user, notify, refresh, today, rules } = useApp();
  const phone = useIsPhone();
  // The first year loaded; going back past it in the calendar loads more.
  const [fromYear, setFromYear] = useState(() => dayBefore(today).slice(0, 4));
  const [rows, setRows] = useState<any[]>([]);
  const [todayHoliday, setTodayHoliday] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attendanceAvailable, setAttendanceAvailable] = useState(false);
  const attendanceRequest = useRef(0);
  const attendanceLoaded = useRef(false);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [correctionDate, setCorrectionDate] = useState(today);
  const [corrections, setCorrections] = useState(0);
  const [flexOpen, setFlexOpen] = useState(false);
  const [explaining, setExplaining] = useState<any>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionStage, setActionStage] = useState('');
  // True only after the server has saved the action.
  const [recorded, setRecorded] = useState(false);
  const now = useNow();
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

  const correct = (date: string) => {
    setCorrectionDate(date);
    setCorrectionOpen(true);
  };
  useAsk((what) => {
    if (what === 'correction') correct(today);
    if (what === 'flex') setFlexOpen(true);
  });

  const load = async (saved?: 'check-in' | 'check-out') => {
    const requestId = ++attendanceRequest.current;
    if (!attendanceLoaded.current) setLoading(true);
    setError('');
    // The server answers for one year at a time.
    const loadYears = async () => {
      const lastYear = Number(today.slice(0, 4));
      const years = Array.from(
        { length: lastYear - Number(fromYear) + 1 },
        (_, i) => Number(fromYear) + i,
      );
      const parts = await Promise.all(
        years.map((y) =>
          get(`/attendance?from=${y}-01-01&to=${y === lastYear ? today : `${y}-12-31`}`),
        ),
      );
      return { records: parts.flatMap((part) => part.records || []) };
    };
    const requests = [loadYears(), get(`/calendar?year=${today.slice(0, 4)}`)];
    if (user?.worksAs) requests.push(get('/wfh'));
    const results = await Promise.allSettled(requests);
    if (requestId !== attendanceRequest.current) return;
    const [attendance, calendar, wfh] = results;
    const unavailable: string[] = [];
    if (attendance.status === 'fulfilled') {
      const records = attendance.value.records || [];
      const show = () => {
        setRows(records);
        setAttendanceAvailable(true);
      };
      if (saved)
        withMotion(saved, () => {
          show();
          setRecorded(true);
        });
      else show();
    } else {
      if (saved) setRecorded(true);
      unavailable.push('attendance history');
    }
    if (calendar.status === 'fulfilled')
      setTodayHoliday(
        (calendar.value.holidays || []).find((h: any) => h.date === today && h.kind === 'FIXED') ||
          null,
      );
    else unavailable.push('holiday calendar');
    if (user?.worksAs) {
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

  // This loads the whole year, and little but this person's own actions (which reload it) changes it.
  useVisibleRefresh(() => void load(), 15 * 60_000, {
    returnAfterMs: 5 * 60_000,
    restartKey: `${user?.worksAs}:${today}:${fromYear}`,
  });
  useEffect(
    () => () => {
      attendanceRequest.current += 1;
    },
    [user?.worksAs],
  );

  const current = rows.find((r) => r.attendance_date === today);
  const nightShift = openNightShift(rows, today, now);
  const { workStart, lateFrom } = rules.today;
  const arrival =
    workStart === lateFrom
      ? `at ${timeSpan(workStart, lateFrom)}`
      : `between ${timeSpan(workStart, lateFrom, ' and ')}`;
  const remoteCheckInAvailable =
    Boolean(user?.worksAs) &&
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
    setRecorded(false);
    setActionError('');
    let method =
      type === 'check-out' && (nightShift || current)?.check_in_method === 'WFH'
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
      buzz();
      await load(type);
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

  const statusLabel = nightShift
    ? 'Yesterday’s shift is open'
    : todayHoliday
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
  const tone =
    statusLabel === 'In progress'
      ? 'status-success'
      : nightShift || statusLabel === 'Not checked in'
        ? 'status-warning'
        : '';

  const monthCheck = user?.worksAs && <MonthCheck key={corrections} onCorrect={correct} />;

  return (
    <div className="fx-stack">
      <PageTitle
        eyebrow={new Intl.DateTimeFormat('en-IN', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        }).format(new Date(today + 'T12:00:00'))}
        title="Attendance"
        action={
          // On a phone staff have both behind the Request tab, and a correction is also on each day below.
          phone && user?.role !== 'ADMIN' && user?.role !== 'SUPER_ADMIN' ? undefined : (
            <div className={styles.titleActions}>
              <button className="button button-soft" type="button" onClick={() => correct(today)}>
                Request correction
              </button>
              <button
                className="button button-soft"
                type="button"
                onClick={() => setFlexOpen(true)}
              >
                <Timer size={16} /> Flex start
              </button>
            </div>
          )
        }
      />
      {error && <InlineError>{error}</InlineError>}
      <section className={`${styles.today} fx-hero attendance-overview-card`}>
        <div className={styles.todayCopy}>
          <span className={`status ${tone}`}>
            <i className="status-dot" aria-hidden="true" /> {statusLabel}
          </span>
          <h2 className={styles.todayTitle}>
            {recorded && <RecordedMark />}
            {nightShift
              ? `Checked in at ${formatTime(nightShift.check_in_at)} yesterday`
              : todayHoliday
                ? todayHoliday.name
                : statusLabel === 'Complete'
                  ? `In at ${formatTime(current.check_in_at)}, out at ${formatTime(current.check_out_at)}`
                  : statusLabel === 'In progress'
                    ? `Checked in at ${formatTime(current.check_in_at)}`
                    : 'Not checked in yet'}
          </h2>
          <p>
            {statusLabel === 'Complete' && current.worked_minutes != null && (
              <>
                <b data-day="total">{spanLabel(current.worked_minutes)}</b> worked.{' '}
              </>
            )}
            {nightShift
              ? 'Check out when you finish.'
              : todayHoliday
                ? 'Company holiday. No attendance expected.'
                : statusLabel === 'In progress'
                  ? 'Check out when you finish.'
                  : statusLabel === 'Complete'
                    ? 'Your day is recorded.'
                    : remoteCheckInAvailable
                      ? 'WFH is enabled, so you can check in remotely.'
                      : `Report ${arrival}. Location is checked once, only when you tap.`}
          </p>
          {current?.late_review === 'PENDING' && (
            <LateReview row={current} intro={lateArrivalNotice} onExplain={setExplaining} />
          )}
          {actionStage && (
            <small className={styles.stage} role="status" aria-live="polite">
              {actionStage}
            </small>
          )}
          {actionError && (
            <div className={`${styles.actionError} inline-alert alert-error`} role="alert">
              <CircleAlert size={16} />
              <span>{actionError}</span>
              <button
                type="button"
                className="icon-button"
                onClick={() => setActionError('')}
                aria-label="Dismiss"
              >
                <X size={14} />
              </button>
            </div>
          )}
        </div>
        <div className={styles.todayActions}>
          {nightShift ? (
            <Button loading={actionBusy} icon={LogOut} onClick={() => punch('check-out')}>
              Check out of yesterday’s shift
            </Button>
          ) : todayHoliday ? (
            <Link className="button button-soft" href="/calendar">
              View calendar
            </Link>
          ) : !attendanceAvailable ? (
            <Button loading={loading} icon={RefreshCw} onClick={() => void load()}>
              Retry attendance
            </Button>
          ) : statusLabel === 'In progress' ? (
            <Button loading={actionBusy} icon={LogOut} onClick={() => punch('check-out')}>
              Check out
            </Button>
          ) : statusLabel === 'Complete' ? (
            <span className={styles.done}>
              <Check size={16} /> Done for today
            </span>
          ) : (
            <Button
              data-day="button"
              loading={actionBusy}
              icon={LogIn}
              onClick={() => punch('check-in')}
            >
              {remoteCheckInAvailable ? 'Check in remotely' : 'Check in'}
            </Button>
          )}
          {nightShift && !todayHoliday && (
            <button
              type="button"
              className="text-link"
              onClick={() => void punch('check-in')}
              disabled={actionBusy}
            >
              Check in for today instead
            </button>
          )}
          {!nightShift && !todayHoliday && !current?.check_in_at && remoteCheckInAvailable && (
            <button
              type="button"
              className="text-link"
              onClick={() => void punch('check-in', 'OFFICE')}
              disabled={actionBusy}
            >
              At the office? Check in with office verification
            </button>
          )}
        </div>
        {!nightShift && !todayHoliday && attendanceAvailable && (
          <div className={styles.dayLine}>
            <DayLine row={current} now={now} />
          </div>
        )}
      </section>
      {!phone && monthCheck}
      <AttendanceHistoryExplorer
        rows={rows}
        loading={loading}
        onExplain={setExplaining}
        onCorrect={phone ? correct : undefined}
        onYear={(year) => setFromYear((first) => (year < first ? year : first))}
      />
      {phone && monthCheck}
      {correctionOpen && (
        <CorrectionModal
          initialDate={correctionDate}
          rows={rows}
          close={() => setCorrectionOpen(false)}
          onDone={() => {
            setCorrectionOpen(false);
            setCorrections((n) => n + 1);
            notify('Your correction request was sent for review.');
            load();
          }}
        />
      )}
      {explaining && (
        <LateReasonModal
          row={explaining}
          close={() => setExplaining(null)}
          onDone={() => {
            setExplaining(null);
            notify('Your reason was sent to HR.');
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
    </div>
  );
}

/** A late arrival HR has to decide about: where it stands, and a way to explain it until they do. */
function LateReview({
  row,
  intro,
  onExplain,
}: {
  row: any;
  intro?: string;
  onExplain?: (row: any) => void;
}) {
  return (
    <div className={styles.lateReview}>
      {intro ? (
        <span>{intro}</span>
      ) : (
        <span>
          <b>HR decision:</b> {lateDecisionLabels[row.late_review]}
        </span>
      )}
      {row.late_reason && <span>Your reason: {row.late_reason}</span>}
      {row.late_review_note && <span>Note from HR: {row.late_review_note}</span>}
      {row.late_review === 'PENDING' && onExplain && (
        <button
          type="button"
          className="button button-soft button-small"
          onClick={() => onExplain(row)}
        >
          {row.late_reason ? 'Change your reason' : 'Add a reason'}
        </button>
      )}
    </div>
  );
}

function LateReasonModal({
  row,
  close,
  onDone,
}: {
  row: any;
  close: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState(row.late_reason || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post(`/attendance/${row.id}/late-reason`, { reason });
      onDone();
    } catch (x: any) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Why were you late?"
      subtitle={`You checked in at ${formatTime(row.check_in_at)}. HR sees this when they decide.`}
      close={close}
    >
      <ValidatedForm className="form-stack" onSubmit={submit}>
        {error && <InlineError>{error}</InlineError>}
        <label className="form-field">
          <span>Reason</span>
          <textarea
            aria-label="Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="For example: I was at a client visit in the morning."
            minLength={3}
            maxLength={1000}
            required
          />
        </label>
        <div className="form-modal-actions">
          <Button variant="soft" type="button" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} icon={Send}>
            Send to HR
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}

function AttendanceHistoryExplorer({
  rows,
  loading,
  onExplain,
  onCorrect,
  onYear,
}: {
  rows: any[];
  loading: boolean;
  onExplain: (row: any) => void;
  onCorrect?: (date: string) => void;
  onYear: (year: string) => void;
}) {
  const { today } = useApp();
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
  useEffect(() => {
    onYear(String(year));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);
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
    const share = dayShare(r);
    counts.present += share.present;
    counts.absent += share.absent;
    // A remote day is also a present one, once checked in.
    if (isRemoteDay(r)) counts.wfh++;
    if (r.status === 'ON_LEAVE') counts.leave++;
  });
  const selectedRow = byDate.get(selected);
  const selectedDate = new Date(selected + 'T12:00:00');
  const move = (delta: number) => {
    const next = new Date(year, monthNo + delta, 1);
    setMonth(next);
    setSelected(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`);
  };
  const dayTone = (row: any) =>
    ({
      ON_TIME: styles.toneDone,
      LATE_ENTRY: styles.toneLate,
      ABSENT: styles.toneAbsent,
      WFH: styles.toneRemote,
      ON_LEAVE: styles.toneLeave,
    })[String(row?.status)] || '';
  const legend = [
    { key: 'present', label: 'Present', tone: styles.toneDone, count: counts.present },
    { key: 'absent', label: 'Absent', tone: styles.toneAbsent, count: counts.absent },
    { key: 'wfh', label: 'Remote', tone: styles.toneRemote, count: counts.wfh },
    { key: 'leave', label: 'Leave', tone: styles.toneLeave, count: counts.leave },
  ];
  return (
    <Card className={styles.history}>
      <div className={styles.historyHead}>
        <h2>
          {new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(month)}
        </h2>
        <div className={styles.monthNav}>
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
      <div className={styles.month}>
        <div className={styles.calendar}>
          <div className={styles.weekdays} aria-hidden="true">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className={styles.days}>
            {loading ? (
              <div className={styles.loading}>
                <Spinner />
              </div>
            ) : (
              cells.map((cell, i) =>
                cell ? (
                  <button
                    key={cell.date}
                    type="button"
                    className={`${styles.day} ${dayTone(cell.row)}${cell.date === today ? ` ${styles.isToday}` : ''}`}
                    aria-pressed={cell.date === selected}
                    aria-label={`${formatDate(cell.date, { day: 'numeric', month: 'long' })}, ${cell.row?.status ? StatusPillLabel(cell.row.status) : 'no record'}`}
                    onClick={() => setSelected(cell.date)}
                    title={
                      cell.row?.status ? StatusPillLabel(cell.row.status) : 'No attendance record'
                    }
                  >
                    <span>{cell.day}</span>
                    <i />
                  </button>
                ) : (
                  <span key={'empty-' + i} />
                ),
              )
            )}
          </div>
          <div className={styles.legend}>
            {legend.map((item) => (
              <span key={item.key}>
                <i className={item.tone} />
                {item.label} <b>{item.count}</b>
              </span>
            ))}
          </div>
        </div>
        <div className={styles.detail}>
          <h3>
            {new Intl.DateTimeFormat('en-IN', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            }).format(selectedDate)}
          </h3>
          {selectedRow ? (
            <>
              <StatusPill value={selectedRow.status} />
              {selectedRow.late_review && (
                // The card at the top of the page already asks about today.
                <LateReview
                  row={selectedRow}
                  onExplain={selected === today ? undefined : onExplain}
                />
              )}
              {selectedRow.check_in_at && selected !== today && (
                <div className={styles.dayLine}>
                  <DayLine row={selectedRow} />
                </div>
              )}
              <dl className="fx-facts">
                <div>
                  <dt>Day type</dt>
                  <dd>
                    {selectedRow.check_in_method === 'WFH' || selectedRow.status === 'WFH'
                      ? 'Remote'
                      : 'Office'}
                  </dd>
                </div>
                <div>
                  <dt>Check-in</dt>
                  <dd>{selectedRow.check_in_at ? formatTime(selectedRow.check_in_at) : '—'}</dd>
                </div>
                <div>
                  <dt>Check-out</dt>
                  <dd>
                    {selectedRow.check_out_at
                      ? formatTime(selectedRow.check_out_at)
                      : selectedRow.check_in_at
                        ? 'In progress'
                        : '—'}
                  </dd>
                </div>
                {selectedRow.worked_minutes != null && (
                  <div>
                    <dt>Worked, after lunch</dt>
                    <dd>{spanLabel(selectedRow.worked_minutes)}</dd>
                  </div>
                )}
              </dl>
            </>
          ) : (
            <p className={styles.none}>Nothing was recorded on this day.</p>
          )}
          {onCorrect && selected <= today && (
            <button
              type="button"
              className={`${styles.correct} button button-soft`}
              onClick={() => onCorrect(selected)}
            >
              Request correction
            </button>
          )}
        </div>
      </div>
    </Card>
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

function CorrectionModal({
  initialDate,
  rows,
  close,
  onDone,
}: {
  initialDate: string;
  rows: any[];
  close: () => void;
  onDone: () => void;
}) {
  const { today } = useApp();
  const phone = useIsPhone();
  const [date, setDate] = useState(initialDate);
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A phone asks only for the time. An end earlier than the start is on the next morning.
  const recordedIn = rows.find((r) => r.attendance_date === date)?.check_in_at;
  const began =
    checkIn ||
    (recordedIn
      ? toInstant(recordedIn)!.toLocaleTimeString('en-GB', {
          timeZone: TIME_ZONE,
          hour: '2-digit',
          minute: '2-digit',
        })
      : '');
  const nextDay = Boolean(phone && checkOut && began && checkOut < began);
  // On a computer the field holds the date as well, such as 2026-12-31T18:05.
  const at = (value: string, day: string) => {
    if (!value) return undefined;
    const [on, time] = phone ? [day, value] : value.split('T');
    return instantAt(on, time).toISOString();
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phone && !checkIn && !checkOut) {
      setError('Enter the correct check-in, the correct check-out, or both.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await post('/attendance/corrections', {
        date,
        requestedCheckIn: at(checkIn, date),
        requestedCheckOut: at(checkOut, nextDay ? addDays(date, 1) : date),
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
            <span>Correct check-in {!phone && <small>(optional)</small>}</span>
            <input
              type={phone ? 'time' : 'datetime-local'}
              value={checkIn}
              min={phone ? undefined : `${date}T00:00`}
              max={phone ? undefined : `${date}T23:59`}
              onChange={(e) => setCheckIn(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Correct check-out {!phone && <small>(optional)</small>}</span>
            <input
              type={phone ? 'time' : 'datetime-local'}
              value={checkOut}
              min={phone ? undefined : checkIn || `${date}T00:00`}
              onChange={(e) => setCheckOut(e.target.value)}
            />
            {nextDay && <small>The next morning</small>}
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
  const { today, rules } = useApp();
  const [date, setDate] = useState(today);
  const { workStart, flexLatest } = rulesOn(rules.book, date || today);
  // An hour later than usual, or as late as the rules allow.
  const [startTime, setStart] = useState(() => {
    const later = `${String(Number(workStart.slice(0, 2)) + 1).padStart(2, '0')}${workStart.slice(2)}`;
    return later < flexLatest ? later : flexLatest;
  });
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
      subtitle={`The policy allows ${timeSpan(workStart, flexLatest)} with manager approval.`}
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
            min={workStart}
            max={flexLatest}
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
