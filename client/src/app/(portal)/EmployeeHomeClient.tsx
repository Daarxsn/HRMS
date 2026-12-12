'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarDays,
  Check,
  CircleAlert,
  Clock3,
  Fingerprint,
  GraduationCap,
  House,
  LogIn,
  LogOut,
  MapPin,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { get, post, formatDate, formatTime } from '@/lib/api';
import { useApp, today } from '@/lib/app-context';
import { locationFailureMessage } from '@/lib/location';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card, CardHeading } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import styles from './home.module.css';

function weekDaysFor(date: string) {
  const base = new Date(`${date}T12:00:00Z`);
  const weekday = base.getUTCDay();
  const mondayOffset = weekday === 0 ? 6 : weekday - 1;
  base.setUTCDate(base.getUTCDate() - mondayOffset);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base);
    d.setUTCDate(base.getUTCDate() + i);
    return {
      date: d.toISOString().slice(0, 10),
      label: ['M', 'T', 'W', 'T', 'F', 'S', 'S'][i],
      working: true,
    };
  });
}

export default function EmployeeHomeClient() {
  const { user, notifications, notify } = useApp();
  const [todayRow, setTodayRow] = useState<any>(null);
  const [balance, setBalance] = useState<any[]>([]);
  const [weekRecords, setWeekRecords] = useState<any[]>([]);
  const [holiday, setHoliday] = useState<any>(null);
  const [calendarHolidays, setCalendarHolidays] = useState<any[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<any[]>([]);
  const [wfhData, setWfhData] = useState<{
    enabled: boolean;
    approvedToday: boolean;
    today: string;
    monthlyCap: number;
    requests: any[];
  }>({
    enabled: false,
    approvedToday: false,
    today: '',
    monthlyCap: 4,
    requests: [],
  });
  const [birthdayPass, setBirthdayPass] = useState<any>(null);
  const [time, setTime] = useState(() => new Date());
  const [todayOpen, setTodayOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dashboardRetry, setDashboardRetry] = useState(0);
  const homeRequest = useRef(0);

  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const loadDashboard = async () => {
    const requestId = ++homeRequest.current;
    setLoading(true);
    const results = await Promise.allSettled([
      get(`/attendance?from=${today}&to=${today}`),
      get('/leave/balances'),
      get(`/attendance?from=${today.slice(0, 4)}-01-01&to=${today}`),
      get(`/calendar?year=${today.slice(0, 4)}`),
      get('/leave'),
      get('/wfh'),
      get('/enterprise/birthday-pass'),
    ]);
    if (requestId !== homeRequest.current) return;
    const [attendance, balanceRows, historyRows, calendar, leave, wfh, bpass] = results;
    const unavailable: string[] = [];
    if (attendance.status === 'fulfilled') setTodayRow(attendance.value.records?.[0] || null);
    else unavailable.push('today attendance');
    if (balanceRows.status === 'fulfilled') setBalance(balanceRows.value.balances || []);
    else unavailable.push('leave balances');
    if (historyRows.status === 'fulfilled') {
      setWeekRecords(historyRows.value.records || []);
    } else unavailable.push('attendance history');
    if (calendar.status === 'fulfilled') {
      setHoliday(
        (calendar.value.holidays || []).find(
          (item: any) => item.date === today && item.kind === 'FIXED',
        ) || null,
      );
      setCalendarHolidays(calendar.value.holidays || []);
    } else unavailable.push('holiday calendar');
    if (leave.status === 'fulfilled') setLeaveRequests(leave.value.requests || []);
    else unavailable.push('leave requests');
    if (wfh.status === 'fulfilled')
      setWfhData({
        enabled: Boolean(wfh.value.enabled),
        approvedToday: wfh.value.approvedToday === true,
        today: String(wfh.value.today || today).slice(0, 10),
        monthlyCap: Number(wfh.value.monthlyCap || 4),
        requests: wfh.value.requests || [],
      });
    else unavailable.push('WFH summary');
    if (bpass.status === 'fulfilled' && bpass.value) setBirthdayPass(bpass.value);
    setError(
      unavailable.length
        ? `Some overview details could not be refreshed: ${unavailable.join(', ')}. Retry to try again.`
        : '',
    );
    setLoading(false);
  };

  const claimBirthdayPass = async () => {
    try {
      await post('/enterprise/birthday-pass/claim');
      setBirthdayPass((prev: any) =>
        prev ? { ...prev, pass: { ...(prev.pass || {}), status: 'CLAIMED' } } : null,
      );
      notify('Happy Birthday! Your 2-Hour Early Sign-Off Pass is now active.');
    } catch (err: any) {
      notify(err?.message || 'Could not claim birthday pass.');
    }
  };

  useEffect(() => {
    void loadDashboard();
    return () => {
      homeRequest.current += 1;
    };
  }, [dashboardRetry]);

  const welcome = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Asia/Kolkata',
    }).format(time),
  );
  const greeting = welcome < 12 ? 'Good morning' : welcome < 17 ? 'Good afternoon' : 'Good evening';
  const name = (user?.full_name || '').split(' ')[0];
  const earned = balance.find((b) => b.type === 'EARNED');
  const week = weekDaysFor(today);
  const holidayMap = new Map(calendarHolidays.map((item) => [item.date, item]));
  const weekProgress = week.map((day) => {
    const row = weekRecords.find((record) => record.attendance_date === day.date);
    const holidayItem = holidayMap.get(day.date);
    const holidayName = holidayItem?.name;
    const fixedHoliday = holidayItem?.kind === 'FIXED';
    return {
      ...day,
      row,
      holidayName,
      fixedHoliday,
      working: day.working && !fixedHoliday,
      completed: Boolean(row?.check_in_at && row?.check_out_at),
      isCurrent: day.date === today,
    };
  });
  const completedDays = weekProgress.filter((day) => day.completed).length;
  const shared = balance.find((b) => b.type === 'CASUAL');
  const floating = balance.find((b) => b.type === 'FLOATING');
  const pendingLeave = leaveRequests.filter((item) => item.status === 'PENDING').length;
  const pendingWfh = wfhData.requests.filter((item) => item.status === 'PENDING').length;
  const approvedWfhThisMonth = wfhData.requests.filter(
    (item) =>
      item.status === 'APPROVED' && String(item.request_date).slice(0, 7) === today.slice(0, 7),
  ).length;
  const nextHoliday = calendarHolidays.find((item) => item.date > today);
  const unread = Number(notifications?.unread || 0);
  const latestAnnouncement =
    notifications?.notifications?.find((item: any) => item.kind === 'ANNOUNCEMENT') || null;
  const [punchBusy, setPunchBusy] = useState(false);
  const [punchError, setPunchError] = useState('');
  const [punchStage, setPunchStage] = useState('');
  const remoteCheckInAvailable =
    wfhData.enabled ||
    wfhData.approvedToday === true ||
    wfhData.requests.some(
      (item) =>
        String(item.request_date || '').slice(0, 10) ===
          String(wfhData.today || today).slice(0, 10) &&
        String(item.status || '').toUpperCase() === 'APPROVED',
    );

  const quickLocation = () =>
    new Promise<Record<string, number>>((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Location is not available in this browser.'));
        return;
      }
      let best: { latitude: number; longitude: number; accuracy: number } | null = null;
      let watchId: number | null = null;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      let settled = false;
      const finish = (
        err: Error | null,
        value?: { latitude: number; longitude: number; accuracy: number },
      ) => {
        if (settled) return;
        settled = true;
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        if (timeoutId !== null) globalThis.clearTimeout(timeoutId);
        if (err) reject(err);
        else resolve(value!);
      };
      const handlePosition = ({ coords }: GeolocationPosition) => {
        const candidate = {
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
        };
        if (!best || candidate.accuracy < best.accuracy) best = candidate;
        if (candidate.accuracy <= 100) finish(null, candidate);
      };
      const handleError = (geoError: GeolocationPositionError) => {
        if (settled) return;
        if (geoError.code === 1) {
          finish(new Error(locationFailureMessage(geoError, 'office check-in')));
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
                ? 'Your browser could not get a precise enough location for office check-in. Falling back to office Wi-Fi verification.'
                : locationFailureMessage(geoError, 'office check-in'),
            ),
          );
        }
      };
      watchId = navigator.geolocation.watchPosition(handlePosition, handleError, {
        enableHighAccuracy: true,
        timeout: 5000,
        maximumAge: 0,
      });
      timeoutId = globalThis.setTimeout(() => {
        if (best && best.accuracy <= 100) finish(null, best);
        else if (best)
          finish(
            new Error(
              'Your browser could not get a precise enough location for office check-in. Falling back to office Wi-Fi verification.',
            ),
          );
        else finish(new Error(locationFailureMessage({ code: 3 }, 'office check-in')));
      }, 5000);
    });

  const quickPunch = async (type: 'check-in' | 'check-out', workLocation?: string) => {
    if (punchBusy || holiday) return;
    setPunchBusy(true);
    setPunchError('');
    const method =
      type === 'check-out' && todayRow?.check_in_method === 'WFH'
        ? 'WFH'
        : type === 'check-in' && remoteCheckInAvailable && workLocation !== 'OFFICE'
          ? 'WFH'
          : 'GPS';
    setPunchStage(
      method === 'WFH'
        ? 'Using enabled WFH access…'
        : 'Requesting an accurate location (up to 5 seconds)…',
    );
    try {
      let geo: Record<string, number> = {};
      let verifiedMethod = method;
      if (method === 'GPS') {
        try {
          geo = await quickLocation();
        } catch {
          verifiedMethod = type === 'check-out' ? 'OFF_PREMISES' : 'WIFI';
          setPunchStage(
            type === 'check-out'
              ? 'GPS unavailable; saving off-premises check-out…'
              : 'GPS unavailable or inaccurate; checking the approved office Wi-Fi…',
          );
        }
      }
      if (verifiedMethod === 'WIFI') setPunchStage('Verifying the approved office network…');
      setPunchStage('Saving attendance and audit record…');
      const result = await post(`/attendance/${type}`, {
        method: verifiedMethod,
        ...(type === 'check-in' && workLocation === 'OFFICE' ? { workLocation: 'OFFICE' } : {}),
        ...geo,
      });
      const successMessage =
        type === 'check-in'
          ? verifiedMethod === 'WFH'
            ? 'Remote check-in recorded.'
            : verifiedMethod === 'WIFI'
              ? 'Check-in recorded using approved office Wi-Fi.'
              : 'Check-in recorded.'
          : verifiedMethod === 'WFH'
            ? 'Remote check-out recorded.'
            : verifiedMethod === 'WIFI'
              ? 'Check-out recorded using approved office Wi-Fi.'
              : 'Check-out recorded.';
      notify(
        result?.warning?.code === 'PRIOR_OPEN_SHIFT_REQUIRES_REVIEW'
          ? successMessage +
              (result.warning.hrNotified
                ? ' HR has been alerted to review earlier attendance records.'
                : ' HR review is required for earlier attendance records; the notice could not be sent.')
          : successMessage,
      );
      try {
        const a = await get(`/attendance?from=${today}&to=${today}`);
        setTodayRow(a.records?.[0] || null);
        setWeekRecords((prev) => [
          ...prev.filter((row) => row.attendance_date !== today),
          ...(a.records || []),
        ]);
      } catch {
        setError(
          'Your attendance action was recorded, but the latest status could not be refreshed. Retry the overview to confirm it.',
        );
      }
    } catch (e: any) {
      setPunchError(e.message || 'The attendance action could not be completed.');
    } finally {
      setPunchBusy(false);
      setPunchStage('');
    }
  };

  return (
    <>
      {error && (
        <div className="employee-page-error" role="alert">
          <CircleAlert size={16} />
          <span>{error}</span>
          <button
            type="button"
            className="button button-soft button-small"
            onClick={() => setDashboardRetry((v) => v + 1)}
            disabled={loading}
          >
            <RefreshCw size={14} />
            {loading ? 'Refreshing…' : 'Retry overview'}
          </button>
        </div>
      )}
      <PageTitle
        eyebrow={formatDate(today, {
          weekday: 'long',
          day: '2-digit',
          month: 'long',
          year: 'numeric',
        }).toUpperCase()}
        title={`${greeting}, ${name}.`}
        description="A little overview to help you find your rhythm today."
        action={
          <Link className="button button-soft" href="/calendar">
            <CalendarDays size={17} /> View calendar
          </Link>
        }
      />
      <div
        className={`${styles.mobileQuickActions} employee-mobile-quick-actions`}
        aria-label="Quick actions"
      >
        <Link href="/attendance">
          <Fingerprint size={17} />
          <span>Attendance</span>
        </Link>
        <Link href="/leave">
          <CalendarDays size={17} />
          <span>Leave</span>
        </Link>
        {wfhData.enabled && (
          <Link href="/wfh">
            <House size={17} />
            <span>WFH</span>
          </Link>
        )}
        <Link href="/notifications">
          <Bell size={17} />
          <span>Alerts{unread > 0 ? <i>{unread > 9 ? '9+' : unread}</i> : null}</span>
        </Link>
      </div>
      <section className={`${styles.dayHero} day-hero`}>
        <div className="hero-text">
          <div className="hero-kicker">
            <span className="hero-sun">
              <Sun size={15} />
            </span>{' '}
            {holiday ? 'A DAY SET ASIDE TO PAUSE' : 'YOUR WORKDAY, AT A GLANCE'}
          </div>
          <h2>
            {holiday
              ? 'Enjoy ' + holiday.name + '.'
              : todayRow?.check_in_at
                ? todayRow.check_out_at
                  ? 'Day wrapped up.'
                  : 'You’re in for the day.'
                : 'Ready when you are.'}
          </h2>
          <p>
            {holiday
              ? holiday.name +
                ' is on the company holiday calendar. Attendance isn’t expected today.'
              : todayRow?.check_in_at
                ? 'You checked in at ' +
                  formatTime(todayRow.check_in_at) +
                  '. Your day is yours to focus on.'
                : remoteCheckInAvailable
                  ? 'WFH access is enabled. Check in remotely without GPS, office Wi-Fi, or office geofencing.'
                  : 'Check in when you arrive. Office attendance uses the office geofence or approved office network.'}
          </p>
          <div className="hero-actions">
            {holiday ? (
              <Link className="button button-light" href="/calendar">
                <CalendarDays size={16} /> View holiday calendar <ArrowRight size={16} />
              </Link>
            ) : todayRow?.check_in_at ? (
              <Link className="button button-light" href="/attendance">
                {todayRow.check_out_at ? 'Review today' : 'Check out when you leave'}
                <ArrowRight size={16} />
              </Link>
            ) : (
              <Link className="button button-light" href="/attendance">
                <LogIn size={16} /> {remoteCheckInAvailable ? 'Check in remotely' : 'Check in'}{' '}
                <ArrowRight size={16} />
              </Link>
            )}
            <span className="hero-time">
              {new Intl.DateTimeFormat('en-IN', {
                hour: 'numeric',
                minute: '2-digit',
                timeZone: 'Asia/Kolkata',
              }).format(time)}{' '}
              IST
            </span>
          </div>
        </div>
        <div className="hero-art">
          <div className="hero-date">
            <span>
              {new Intl.DateTimeFormat('en-IN', {
                weekday: 'short',
                timeZone: 'Asia/Kolkata',
              }).format(time)}
            </span>
            <b>
              {new Intl.DateTimeFormat('en-IN', {
                day: '2-digit',
                timeZone: 'Asia/Kolkata',
              }).format(time)}
            </b>
            <small>
              {new Intl.DateTimeFormat('en-IN', {
                month: 'short',
                timeZone: 'Asia/Kolkata',
              }).format(time)}
            </small>
          </div>
        </div>
        <button
          type="button"
          className="hero-pulse-strip hero-pulse-interactive"
          onClick={() => setTodayOpen(true)}
          aria-label="Today's pulse - Open today attendance details"
        >
          <div className="hero-pulse-status">
            <span className="hero-pulse-live">
              <i className="pulse-dot" /> TODAY&apos;S PULSE
            </span>
            <b>
              {todayRow?.check_in_at
                ? todayRow.check_out_at
                  ? 'Day complete'
                  : 'In progress'
                : holiday
                  ? 'Holiday'
                  : 'Ready to begin'}
            </b>
            <small>
              {holiday
                ? 'No attendance is expected today.'
                : todayRow?.check_in_at
                  ? 'Your workday is underway.'
                  : 'Your next step is one tap away.'}
            </small>
          </div>
          <div className="hero-pulse-stat">
            <small>LEAVE</small>
            <b>
              {earned?.remaining ?? '—'} <em>days</em>
            </b>
          </div>
          <div className="hero-pulse-stat">
            <small>WEEK</small>
            <b>
              {completedDays}
              <em> / {week.filter((d) => d.working).length}</em>
            </b>
          </div>
          <div className="hero-pulse-stat">
            <small>NEXT HOLIDAY</small>
            <b>
              {nextHoliday
                ? formatDate(nextHoliday.date, { day: 'numeric', month: 'short' })
                : 'Clear'}
            </b>
          </div>
        </button>
        <div className="hero-bottom">
          <span>
            {remoteCheckInAvailable ? <House size={14} /> : <MapPin size={14} />}{' '}
            {remoteCheckInAvailable
              ? 'WFH access enabled · remote check-in available'
              : 'Falchion Xeniaa · Pune HQ'}
          </span>
          <span>
            Mon–Sat <b>·</b> Report by 9:30 AM
          </span>
        </div>
      </section>
      {todayOpen && (
        <TodayDrawer row={todayRow} holiday={holiday} close={() => setTodayOpen(false)} />
      )}
      {birthdayPass?.isBirthday && (
        <Card className={styles.birthdayCard}>
          <div className={styles.birthdayHeader}>
            <div className={styles.birthdayInfo}>
              <span className={styles.birthdayEmoji}>🎂</span>
              <div>
                <b className={styles.birthdayTitle}>Happy Birthday, {name}! 🎉</b>
                <p className={styles.birthdayCopy}>
                  Because it’s your day, enjoy your <b>2-Hour Early Sign-Off Pass</b> today. No
                  early exit penalty will be recorded upon checking out.
                </p>
              </div>
            </div>
            <div>
              {birthdayPass.pass?.status === 'CLAIMED' ? (
                <span className={styles.birthdayBadge}>
                  <Check size={16} /> Pass Active (2h early exit enabled)
                </span>
              ) : (
                <button className="button button-primary" type="button" onClick={claimBirthdayPass}>
                  Claim 2-Hour Pass
                </button>
              )}
            </div>
          </div>
        </Card>
      )}
      <Card className={`${styles.overviewAttendanceCard} overview-attendance-card`}>
        <div className="overview-attendance-copy">
          <div className="eyebrow">ATTENDANCE</div>
          <h2>
            {holiday
              ? 'Holiday today'
              : todayRow?.check_in_at
                ? todayRow.check_out_at
                  ? 'Today is complete'
                  : 'You are checked in'
                : 'Ready to check in'}
          </h2>
          <p>
            {holiday
              ? 'No attendance action is expected today.'
              : todayRow?.check_in_at
                ? todayRow.check_out_at
                  ? 'Your attendance entry is complete for today.'
                  : `Checked in at ${formatTime(todayRow.check_in_at)}. Check out when you finish.`
                : remoteCheckInAvailable
                  ? 'WFH access is enabled. Start remotely without office location verification.'
                  : 'Report between 9:00 and 9:30 AM. Office check-in verifies your location once.'}
          </p>
          {punchStage && (
            <small className="attendance-progress" role="status" aria-live="polite">
              {punchStage}
            </small>
          )}
          {punchError && (
            <div className="inline-alert alert-error">
              <CircleAlert size={16} />
              {punchError}
              <button type="button" onClick={() => setPunchError('')} aria-label="Dismiss">
                <X size={14} />
              </button>
            </div>
          )}
        </div>
        <div className="overview-attendance-action">
          {holiday ? (
            <Link className="button button-soft" href="/calendar">
              View calendar
            </Link>
          ) : todayRow?.check_in_at && !todayRow?.check_out_at ? (
            <Button loading={punchBusy} icon={LogOut} onClick={() => quickPunch('check-out')}>
              Check out
            </Button>
          ) : todayRow?.check_out_at ? (
            <span className="overview-attendance-done">
              <Check size={16} /> Checked out
            </span>
          ) : (
            <Button loading={punchBusy} icon={LogIn} onClick={() => quickPunch('check-in')}>
              {remoteCheckInAvailable ? 'Check in remotely' : 'Check in'}
            </Button>
          )}
          {!holiday && !todayRow?.check_in_at && remoteCheckInAvailable && (
            <button
              type="button"
              className="text-link"
              onClick={() => quickPunch('check-in', 'OFFICE')}
              disabled={punchBusy}
            >
              At the office? Check in with office verification
            </button>
          )}
          <span className="report-window">Report time · 9:00–9:30 AM</span>
        </div>
      </Card>
      {latestAnnouncement && (
        <Card className={`${styles.announcementBanner} announcement-banner`}>
          <div className="announcement-banner-icon">
            <Megaphone size={18} />
          </div>
          <div className="announcement-banner-copy">
            <span className="eyebrow">FROM FALCHION XENIAA</span>
            <h2>{latestAnnouncement.title}</h2>
            <p>{latestAnnouncement.body}</p>
            <small>
              {formatDate(String(latestAnnouncement.created_at).slice(0, 10), {
                day: 'numeric',
                month: 'short',
              })}{' '}
              · {formatTime(latestAnnouncement.created_at)}
            </small>
          </div>
          <Link className="tiny-arrow" href="/notifications" aria-label="View announcements">
            <ArrowUpRight size={16} />
          </Link>
        </Card>
      )}
      <section className={`${styles.actionCenter} employee-action-center`}>
        <Card className="action-center-card">
          <CardHeading
            title="What needs your attention"
            subtitle={
              pendingLeave ||
              pendingWfh ||
              unread ||
              (!holiday && !todayRow?.check_in_at) ||
              Boolean(todayRow?.check_in_at && !todayRow?.check_out_at)
                ? 'A few useful next steps for today.'
                : 'You’re all caught up.'
            }
          />
          <div className="employee-action-grid">
            <Link
              className={`employee-action-item${!holiday && !todayRow?.check_in_at ? ' action-item-primary' : ''}`}
              href="/attendance"
            >
              <span className="employee-action-icon">
                <Clock3 size={17} />
              </span>
              <span>
                <b>
                  {holiday
                    ? 'Holiday today'
                    : todayRow?.check_in_at
                      ? todayRow.check_out_at
                        ? 'Review today'
                        : 'Check out when you leave'
                      : remoteCheckInAvailable
                        ? 'Check in remotely'
                        : 'Check in when you arrive'}
                </b>
                <small>
                  {holiday
                    ? 'Attendance is not expected.'
                    : todayRow?.check_in_at
                      ? todayRow.check_out_at
                        ? 'Your attendance record is complete.'
                        : 'Check out when you finish.'
                      : remoteCheckInAvailable
                        ? 'WFH access is enabled. No GPS or office Wi-Fi verification is required for remote check-in.'
                        : 'Either the office geofence or approved office network can verify office attendance.'}
                </small>
              </span>
              <ArrowRight size={15} />
            </Link>
            <Link className="employee-action-item" href="/leave">
              <span className="employee-action-icon">
                <CalendarDays size={17} />
              </span>
              <span>
                <b>
                  {pendingLeave
                    ? pendingLeave + ' pending leave request' + (pendingLeave === 1 ? '' : 's')
                    : 'Leave balances ready'}
                </b>
                <small>
                  {shared?.remaining ?? 0} shared casual/sick · {earned?.remaining ?? 0} earned ·{' '}
                  {floating?.remaining ?? 0} floating
                </small>
              </span>
              <ArrowRight size={15} />
            </Link>
            <Link className="employee-action-item" href="/profile">
              <span className="employee-action-icon">
                <GraduationCap size={17} />
              </span>
              <span>
                <b>Learning Budget</b>
                <small>₹24,000/yr allowance · Submit claim</small>
              </span>
              <ArrowRight size={15} />
            </Link>
            {wfhData.enabled && (
              <Link className="employee-action-item" href="/wfh">
                <span className="employee-action-icon">
                  <House size={17} />
                </span>
                <span>
                  <b>
                    {pendingWfh
                      ? pendingWfh + ' pending WFH request' + (pendingWfh === 1 ? '' : 's')
                      : 'WFH access enabled'}
                  </b>
                  <small>
                    {approvedWfhThisMonth + '/' + wfhData.monthlyCap + ' approved this month'}
                  </small>
                </span>
                <ArrowRight size={15} />
              </Link>
            )}
            <Link className="employee-action-item employee-action-button" href="/notifications">
              <span className="employee-action-icon">
                <Bell size={17} />
              </span>
              <span>
                <b>
                  {unread
                    ? unread + ' unread notification' + (unread === 1 ? '' : 's')
                    : 'No unread notifications'}
                </b>
                <small>
                  {unread
                    ? 'Review approvals and updates from your team.'
                    : 'You’re all caught up on updates.'}
                </small>
              </span>
              <ArrowRight size={15} />
            </Link>
          </div>
        </Card>
        <Card className="next-holiday-card">
          <span className="next-holiday-icon">
            <Sun size={18} />
          </span>
          <div>
            <small>NEXT COMPANY HOLIDAY</small>
            <b>
              {nextHoliday
                ? formatDate(nextHoliday.date, { weekday: 'short', day: 'numeric', month: 'long' })
                : 'No upcoming holiday'}
            </b>
            <span>{nextHoliday?.name || 'Your calendar is clear.'}</span>
          </div>
          <Link className="tiny-arrow" href="/calendar" aria-label="View calendar">
            <ArrowRight size={15} />
          </Link>
        </Card>
      </section>
      {!holiday && (
        <div className="mobile-attendance-dock" aria-label="Quick attendance action">
          <div className="mobile-attendance-dock-status">
            <span className="pulse-dot" />
            <span>
              <b>
                {todayRow?.check_in_at
                  ? todayRow.check_out_at
                    ? 'Attendance complete'
                    : 'Currently checked in'
                  : 'Not checked in'}
              </b>
              <small>
                {todayRow?.check_in_at ? formatTime(todayRow.check_in_at) : 'Ready when you arrive'}
              </small>
            </span>
          </div>
          {todayRow?.check_in_at && !todayRow?.check_out_at ? (
            <Button
              size="small"
              onClick={() => quickPunch('check-out')}
              loading={punchBusy}
              icon={LogOut}
            >
              Check out
            </Button>
          ) : todayRow?.check_out_at ? (
            <Link className="mobile-attendance-dock-link" href="/attendance">
              Review
            </Link>
          ) : (
            <Button
              size="small"
              onClick={() => quickPunch('check-in')}
              loading={punchBusy}
              icon={LogIn}
            >
              Check in
            </Button>
          )}
        </div>
      )}
    </>
  );
}

function TodayDrawer({ row, holiday, close }: { row: any; holiday: any; close: () => void }) {
  const status = holiday
    ? 'Holiday'
    : row?.check_in_at
      ? row.check_out_at
        ? 'Complete'
        : 'In progress'
      : 'Not started';
  const dayType = row?.check_in_method === 'WFH' ? 'Remote' : holiday ? 'Holiday' : 'Office';
  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <aside
        className="person-drawer today-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Today attendance details"
      >
        <div className="drawer-cover">
          <button className="icon-button drawer-close" onClick={close} aria-label="Close">
            <X size={18} />
          </button>
          <div className="drawer-attendance-mark">
            <CalendarDays size={23} />
          </div>
        </div>
        <div className="drawer-body">
          <div className="drawer-heading">
            <div>
              <span className="eyebrow">TODAY</span>
              <h2>
                {new Intl.DateTimeFormat('en-IN', { weekday: 'long' }).format(
                  new Date(today + 'T12:00:00'),
                )}
              </h2>
              <p>{formatDate(today, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
            </div>
            <span className="today-status-badge">{status}</span>
          </div>
          <div className="today-drawer-status">
            <span className="pulse-dot" />
            <b>
              {status === 'Complete'
                ? 'Your attendance is complete.'
                : status === 'In progress'
                  ? 'Your workday is underway.'
                  : status === 'Holiday'
                    ? 'No attendance action is expected today.'
                    : 'Your attendance has not started yet.'}
            </b>
          </div>
          <div className="drawer-section">
            <span className="eyebrow">DAY DETAIL</span>
            <div className="drawer-facts">
              <div>
                <small>Day type</small>
                <b>{dayType}</b>
              </div>
              <div>
                <small>Check-in</small>
                <b>{row?.check_in_at ? formatTime(row.check_in_at) : '—'}</b>
              </div>
              <div>
                <small>Check-out</small>
                <b>
                  {row?.check_out_at
                    ? formatTime(row.check_out_at)
                    : row?.check_in_at
                      ? 'In progress'
                      : '—'}
                </b>
              </div>
              <div>
                <small>Verification</small>
                <b>{row?.check_in_method || '—'}</b>
              </div>
              <div>
                <small>Office</small>
                <b>Falchion Xeniaa · Pune HQ</b>
              </div>
              <div>
                <small>Location record</small>
                <b>
                  {row?.check_in_distance_m != null
                    ? Math.round(row.check_in_distance_m) + ' m from HQ'
                    : row?.check_in_method === 'WFH'
                      ? 'Not required'
                      : 'Not recorded'}
                </b>
              </div>
            </div>
          </div>
          <div className="today-drawer-note">
            <ShieldCheck size={16} />
            <span>
              Location is checked only when you choose an attendance action. This view does not run
              background tracking.
            </span>
          </div>
        </div>
      </aside>
    </div>
  );
}
