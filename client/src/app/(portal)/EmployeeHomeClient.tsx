'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Cake,
  ChevronRight,
  Bell,
  CalendarDays,
  Check,
  CircleAlert,
  House,
  LogIn,
  LogOut,
  Megaphone,
  RefreshCw,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { TIME_ZONE } from '@/lib/zone';
import { get, post, formatDate, formatTime, toInstant } from '@/lib/api';
import { lateArrivalNotice } from '@/lib/attendance-day';
import { useApp, getToday } from '@/lib/app-context';
import { locationFailureMessage } from '@/lib/location';
import { Drawer } from '@/components/ui/Drawer';
import { methodLabel } from '@/lib/words';
import { isDayOff, timeSpan, type RuleBook } from '@/lib/rules';
import { dayBefore, openNightShift, spanLabel } from '@/lib/day-time';
import { withMotion } from '@/lib/motion';
import { buzz, useIsPhone } from '@/lib/phone';
import { DayLine } from '@/components/ui/DayLine';
import { Gauge } from '@/components/ui/Gauge';
import { Rolling } from '@/components/ui/Rolling';
import { RecordedMark } from '@/components/ui/RecordedMark';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PhoneDay } from './PhoneDay';
import styles from './home.module.css';

function weekDaysFor(date: string, book: RuleBook) {
  const base = new Date(`${date}T12:00:00Z`);
  const weekday = base.getUTCDay();
  const mondayOffset = weekday === 0 ? 6 : weekday - 1;
  base.setUTCDate(base.getUTCDate() - mondayOffset);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base);
    d.setUTCDate(base.getUTCDate() + i);
    const day = d.toISOString().slice(0, 10);
    return {
      date: day,
      label: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i],
      dayOff: isDayOff(book, day),
    };
  });
}

type WeekDay = {
  date: string;
  row?: any;
  holidayName?: string;
  fixedHoliday: boolean;
  isCurrent: boolean;
};

/** One word and one colour for a day in the week strip. */
function dayState({ date, row, fixedHoliday, isCurrent }: WeekDay): [string, string] {
  if (row?.check_in_at) {
    if (row.status === 'LATE_ENTRY') return ['Late', styles.dotLate];
    if (row.check_out_at) return ['Done', styles.dotDone];
    return isCurrent ? ['In', styles.dotDone] : ['No out', styles.dotLate];
  }
  if (fixedHoliday) return ['Holiday', styles.dotAway];
  if (row?.status === 'ON_LEAVE') return ['Leave', styles.dotAway];
  if (isCurrent) return ['Today', styles.dotNone];
  if (row?.status === 'ABSENT') return ['Absent', styles.dotAbsent];
  return [date < getToday() ? 'None' : '–', styles.dotNone];
}

export default function EmployeeHomeClient() {
  const { user, notifications, loadNotifications, notify, today, rules } = useApp();
  const phone = useIsPhone();
  // Yesterday comes too, for a shift that runs past midnight.
  const [recentRows, setRecentRows] = useState<any[]>([]);
  const todayRow = recentRows.find((row) => row.attendance_date === today) || null;
  const [balance, setBalance] = useState<any[]>([]);
  const [weekRecords, setWeekRecords] = useState<any[]>([]);
  const [holiday, setHoliday] = useState<any>(null);
  const [calendarHolidays, setCalendarHolidays] = useState<any[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<any[]>([]);
  const [covering, setCovering] = useState<any[]>([]);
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
    monthlyCap: rules.today.wfhPerMonth,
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

  // For the latest announcement; the shell only keeps the unread count.
  useEffect(() => {
    void loadNotifications();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDashboard = async () => {
    const requestId = ++homeRequest.current;
    setLoading(true);
    const results = await Promise.allSettled([
      get(`/attendance?from=${dayBefore(today)}&to=${today}`),
      get('/leave/balances'),
      get(`/attendance?from=${weekDaysFor(today, rules.book)[0].date}&to=${today}`),
      get(`/calendar?year=${today.slice(0, 4)}`),
      get('/leave'),
      get('/wfh'),
      get('/enterprise/birthday-pass'),
    ]);
    if (requestId !== homeRequest.current) return;
    const [attendance, balanceRows, historyRows, calendar, leave, wfh, bpass] = results;
    const unavailable: string[] = [];
    if (attendance.status === 'fulfilled') setRecentRows(attendance.value.records || []);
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
      const listed = calendar.value.holidays || [];
      setCalendarHolidays(listed);
      // The last days of December: the next holiday is in the new year.
      if (!listed.some((item: any) => item.date > today))
        void get(`/calendar?year=${Number(today.slice(0, 4)) + 1}`)
          .then((next) => {
            if (requestId === homeRequest.current)
              setCalendarHolidays([...listed, ...(next.holidays || [])]);
          })
          .catch(() => {});
    } else unavailable.push('holiday calendar');
    if (leave.status === 'fulfilled') {
      setLeaveRequests(leave.value.requests || []);
      setCovering(leave.value.covering || []);
    } else unavailable.push('leave requests');
    if (wfh.status === 'fulfilled')
      setWfhData({
        enabled: Boolean(wfh.value.enabled),
        approvedToday: wfh.value.approvedToday === true,
        today: String(wfh.value.today || today).slice(0, 10),
        monthlyCap: Number(wfh.value.monthlyCap),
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashboardRetry, today]);

  const welcome = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: TIME_ZONE,
    }).format(time),
  );
  const greeting = welcome < 12 ? 'Good morning' : welcome < 17 ? 'Good afternoon' : 'Good evening';
  const name = (user?.full_name || '').split(' ')[0];
  const earned = balance.find((b) => b.type === 'EARNED');
  const week = weekDaysFor(today, rules.book);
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
      working: !day.dayOff && !fixedHoliday,
      completed: Boolean(row?.check_in_at && row?.check_out_at),
      isCurrent: day.date === today,
    };
  });
  const completedDays = weekProgress.filter((day) => day.completed).length;
  const pendingLeave = leaveRequests.filter((item) => item.status === 'PENDING').length;
  const pendingWfh = wfhData.requests.filter((item) => item.status === 'PENDING').length;
  const approvedWfhThisMonth = wfhData.requests.filter(
    (item) =>
      item.status === 'APPROVED' && String(item.request_date).slice(0, 7) === today.slice(0, 7),
  ).length;
  const shared = balance.find((b) => b.type === 'CASUAL');
  // A day off only appears when it matters: today, or a day somebody worked.
  const weekStrip = weekProgress.filter(
    (day) => !day.dayOff || day.isCurrent || day.row?.check_in_at,
  );
  const nextHoliday = calendarHolidays.find((item) => item.date > today);
  const unread = Number(notifications?.unread || 0);
  const latestAnnouncement =
    notifications?.notifications?.find((item: any) => item.kind === 'ANNOUNCEMENT') || null;
  const lunch = todayRow?.lunch_minutes ?? rules.today.lunchMinutes;
  const [punchBusy, setPunchBusy] = useState(false);
  const [punchError, setPunchError] = useState('');
  const [punchStage, setPunchStage] = useState('');
  // True only after the server has saved the action, so the mark is never shown early.
  const [recorded, setRecorded] = useState(false);
  const remoteCheckInAvailable =
    wfhData.enabled ||
    wfhData.approvedToday === true ||
    wfhData.requests.some(
      (item) =>
        String(item.request_date || '').slice(0, 10) ===
          String(wfhData.today || today).slice(0, 10) &&
        String(item.status || '').toUpperCase() === 'APPROVED',
    );

  const nightShift = openNightShift(recentRows, today, time.getTime());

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
    if (punchBusy || (holiday && !nightShift)) return;
    setPunchBusy(true);
    setRecorded(false);
    setPunchError('');
    const method =
      type === 'check-out' && (nightShift || todayRow)?.check_in_method === 'WFH'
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
      buzz();
      const recorded =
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
      const successMessage = result?.lateReview
        ? `${recorded} ${lateArrivalNotice} You can add a reason on the Attendance page.`
        : recorded;
      notify(
        result?.warning?.code === 'PRIOR_OPEN_SHIFT_REQUIRES_REVIEW'
          ? successMessage +
              (result.warning.hrNotified
                ? ' HR has been alerted to review earlier attendance records.'
                : ' HR review is required for earlier attendance records; the notice could not be sent.')
          : successMessage,
      );
      try {
        const { records = [] } = await get(`/attendance?from=${dayBefore(today)}&to=${today}`);
        withMotion(type, () => {
          setRecentRows(records);
          setRecorded(true);
          setWeekRecords((prev) => [
            ...prev.filter(
              (row) => !records.some((r: any) => r.attendance_date === row.attendance_date),
            ),
            ...records,
          ]);
        });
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

  const checkedIn = Boolean(todayRow?.check_in_at);
  const checkedOut = Boolean(todayRow?.check_out_at);
  const status = nightShift
    ? { label: 'Yesterday’s shift is open', tone: 'status-warning' }
    : holiday
      ? { label: 'Holiday', tone: '' }
      : checkedOut
        ? { label: 'Day complete', tone: '' }
        : checkedIn
          ? { label: 'Checked in', tone: 'status-success' }
          : { label: 'Not checked in', tone: 'status-warning' };
  const checkedInAt = toInstant(todayRow?.check_in_at);
  const minutesSoFar = checkedInAt
    ? Math.max(0, Math.floor((time.getTime() - checkedInAt.getTime()) / 60000))
    : 0;
  const workingDays = weekProgress.filter((day) => day.working).length;
  const plural = (n: number) => (n === 1 ? '' : 's');
  const attention: { href: string; icon: typeof Bell; title: string; detail: string }[] = [];
  // On the days themselves; the Leave page also lists what is still ahead.
  for (const c of covering.filter((c) => c.start_date <= today && c.end_date >= today))
    attention.push({
      href: '/leave',
      icon: Users,
      title: `You’re covering for ${c.full_name}`,
      detail: `Away ${c.end_date === today ? 'today' : `until ${formatDate(c.end_date, { weekday: 'long', day: 'numeric', month: 'long' })}`}.${c.note ? ' They left you a note.' : ''}`,
    });
  if (pendingLeave)
    attention.push({
      href: '/leave',
      icon: CalendarDays,
      title: `${pendingLeave} pending leave request${plural(pendingLeave)}`,
      detail: 'Waiting for approval.',
    });
  if (pendingWfh)
    attention.push({
      href: '/wfh',
      icon: House,
      title: `${pendingWfh} pending WFH request${plural(pendingWfh)}`,
      detail: `${approvedWfhThisMonth}/${wfhData.monthlyCap} approved this month`,
    });
  if (unread)
    attention.push({
      href: '/notifications',
      icon: Bell,
      title: `${unread} unread notification${plural(unread)}`,
      detail: 'Approvals and updates from your team.',
    });

  const dutyTitle = nightShift
    ? 'You’re still checked in.'
    : holiday
      ? `Enjoy ${holiday.name}.`
      : checkedIn
        ? checkedOut
          ? 'You’re done for today.'
          : 'You’re in for the day.'
        : 'Ready when you are.';
  const greetingTitle = (
    <PageTitle
      eyebrow={formatDate(today, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      })}
      title={`${greeting}, ${name}.`}
    />
  );
  const weekStripCard = (
    <div className={styles.week}>
      <div className={styles.weekHead}>
        <h2>This week</h2>
        <p>
          {completedDays} of {workingDays} days complete
        </p>
      </div>
      <ol className={styles.days}>
        {weekStrip.map((day) => {
          const [word, dot] = dayState(day);
          return (
            <li
              key={day.date}
              className={day.isCurrent ? styles.dayToday : undefined}
              aria-current={day.isCurrent ? 'date' : undefined}
            >
              <span>{day.label}</span>
              <b>{Number(day.date.slice(8))}</b>
              <small>
                <i className={dot} aria-hidden="true" />
                {word}
              </small>
            </li>
          );
        })}
      </ol>
    </div>
  );
  const readings = (
    <div className={styles.readings}>
      {[
        { label: 'Casual + sick', row: shared },
        { label: 'Earned leave', row: earned },
      ].map(({ label, row }) => (
        <Link className={styles.cell} href="/leave" key={label}>
          <span>{label}</span>
          <Gauge
            value={Number(row?.remaining || 0)}
            of={Number(row?.accrued || 0)}
            remember={`${user?.id}:home:${row?.type}`}
          >
            <Rolling value={row?.remaining ?? '—'} remember={`${user?.id}:home:${row?.type}`} />
          </Gauge>
          <small>days left</small>
        </Link>
      ))}
      {wfhData.enabled && (
        <Link className={styles.cell} href="/wfh">
          <span>Remote days</span>
          <Gauge
            value={Math.max(0, wfhData.monthlyCap - approvedWfhThisMonth)}
            of={wfhData.monthlyCap}
            remember={`${user?.id}:home:wfh`}
          >
            <Rolling
              value={Math.max(0, wfhData.monthlyCap - approvedWfhThisMonth)}
              remember={`${user?.id}:home:wfh`}
            />
          </Gauge>
          <small>left this month</small>
        </Link>
      )}
    </div>
  );
  const attentionCard = (
    <Card className={styles.attention}>
      <h2>What needs your attention</h2>
      {attention.length > 0 ? (
        <ul>
          {attention.map(({ href, icon: Icon, title, detail }) => (
            <li key={href}>
              <Link className={styles.row} href={href}>
                <i className={styles.tile} aria-hidden="true">
                  <Icon size={18} />
                </i>
                <span>
                  <b>{title}</b>
                  <small>{detail}</small>
                </span>
                <ChevronRight size={16} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p>You’re all caught up.</p>
      )}
    </Card>
  );
  const comingUp = (
    <Card className={styles.attention}>
      <h2>Coming up</h2>
      <ul>
        <li>
          <Link className={styles.row} href="/calendar">
            {nextHoliday ? (
              <time className={styles.dateTile} dateTime={nextHoliday.date}>
                <b>{Number(nextHoliday.date.slice(8))}</b>
                {formatDate(nextHoliday.date, { month: 'short' })}
              </time>
            ) : (
              <i className={styles.tile} aria-hidden="true">
                <CalendarDays size={18} />
              </i>
            )}
            <span>
              <b>{nextHoliday?.name || 'No upcoming holiday'}</b>
              <small>
                {nextHoliday
                  ? `Next company holiday, ${formatDate(nextHoliday.date, {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                    })}`
                  : 'Your calendar is clear.'}
              </small>
            </span>
            <ChevronRight size={16} />
          </Link>
        </li>
        {latestAnnouncement && (
          <li>
            <Link className={styles.row} href="/notifications">
              <i className={styles.tile} aria-hidden="true">
                <Megaphone size={18} />
              </i>
              <span>
                <b>{latestAnnouncement.title}</b>
                <small>
                  Announcement,{' '}
                  {formatDate(latestAnnouncement.created_at, {
                    day: 'numeric',
                    month: 'long',
                  })}
                </small>
              </span>
              <ChevronRight size={16} />
            </Link>
          </li>
        )}
      </ul>
    </Card>
  );
  const loadError = (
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
    </>
  );
  const between = (
    <>
      {todayOpen && (
        <TodayDrawer row={todayRow} holiday={holiday} close={() => setTodayOpen(false)} />
      )}
      {birthdayPass?.isBirthday && (
        <Card className={styles.birthday}>
          <Cake size={22} aria-hidden="true" />
          <div>
            <h2>Happy birthday, {name}</h2>
            <p>You can leave 2 hours early today without it counting as an early exit.</p>
          </div>
          {birthdayPass.pass?.status === 'CLAIMED' ? (
            <span className="status status-success">
              <Check size={14} /> Early exit is on
            </span>
          ) : (
            <Button onClick={claimBirthdayPass}>Leave 2 hours early</Button>
          )}
        </Card>
      )}
    </>
  );

  if (phone)
    return (
      <div className={styles.home}>
        {greetingTitle}
        {loadError}
        <PhoneDay
          status={status}
          title={dutyTitle}
          row={todayRow}
          nightShift={nightShift}
          holiday={holiday}
          time={time}
          minutesSoFar={minutesSoFar}
          remote={remoteCheckInAvailable}
          recorded={recorded}
          busy={punchBusy}
          stage={punchStage}
          error={punchError}
          onDismiss={() => setPunchError('')}
          onPunch={(type, workLocation) => void quickPunch(type, workLocation)}
          onDetails={() => setTodayOpen(true)}
        />
        <section className={styles.cluster} aria-label="Your balances">
          {readings}
        </section>
        {between}
        {attentionCard}
        <section className={styles.cluster} aria-label="Your week">
          {weekStripCard}
        </section>
        {comingUp}
      </div>
    );

  return (
    <div className={styles.home}>
      {loadError}
      <section
        className={`${styles.hero} fx-hero employee-attendance-hero`}
        aria-label="Today’s attendance"
      >
        {greetingTitle}
        <div className={styles.duty}>
          <div className={styles.dutyCopy}>
            <span className={`status ${status.tone}`}>
              <i className="status-dot" aria-hidden="true" /> {status.label}
            </span>
            <h2 className={styles.dutyTitle}>
              {recorded && <RecordedMark />}
              {dutyTitle}
            </h2>
            <p>
              {nightShift
                ? `You checked in at ${formatTime(nightShift.check_in_at)} yesterday. Check out when you finish.`
                : holiday
                  ? 'No attendance is expected today.'
                  : checkedOut
                    ? `In at ${formatTime(todayRow.check_in_at)}, out at ${formatTime(todayRow.check_out_at)}.`
                    : checkedIn
                      ? `Checked in at ${formatTime(todayRow.check_in_at)}. Check out when you finish.`
                      : remoteCheckInAvailable
                        ? 'You can check in from home today.'
                        : 'Check in when you reach the office. Your location is checked once.'}
            </p>
            {punchStage && (
              <small className={styles.stage} role="status" aria-live="polite">
                {punchStage}
              </small>
            )}
            {punchError && (
              <div className="inline-alert alert-error" role="alert">
                <CircleAlert size={16} />
                {punchError}
                <button type="button" onClick={() => setPunchError('')} aria-label="Dismiss">
                  <X size={14} />
                </button>
              </div>
            )}
          </div>
          <div className={styles.dutyAction}>
            {nightShift ? (
              <Button
                className={styles.punch}
                loading={punchBusy}
                icon={LogOut}
                onClick={() => quickPunch('check-out')}
              >
                Check out of yesterday’s shift
              </Button>
            ) : holiday ? (
              <Link className="button button-soft" href="/calendar">
                <CalendarDays size={17} /> View calendar
              </Link>
            ) : checkedOut ? (
              <span className={styles.done}>
                <Check size={18} /> Checked out
              </span>
            ) : (
              <Button
                data-day="button"
                className={styles.punch}
                loading={punchBusy}
                icon={checkedIn ? LogOut : LogIn}
                onClick={() => quickPunch(checkedIn ? 'check-out' : 'check-in')}
              >
                {checkedIn
                  ? 'Check out'
                  : remoteCheckInAvailable
                    ? 'Check in remotely'
                    : 'Check in'}
              </Button>
            )}
            {nightShift && !holiday && (
              <button
                type="button"
                className="text-link"
                onClick={() => quickPunch('check-in')}
                disabled={punchBusy}
              >
                Check in for today instead
              </button>
            )}
            {!nightShift && !holiday && !checkedIn && remoteCheckInAvailable && (
              <button
                type="button"
                className="text-link"
                onClick={() => quickPunch('check-in', 'OFFICE')}
                disabled={punchBusy}
              >
                At the office? Check in with office verification
              </button>
            )}
            <div className={styles.dutyMeta}>
              {!nightShift && !holiday && !checkedIn && (
                <span>Report time · {timeSpan(rules.today.workStart, rules.today.lateFrom)}</span>
              )}
              <button type="button" className="text-link" onClick={() => setTodayOpen(true)}>
                Today’s details
              </button>
            </div>
          </div>
        </div>
        {!holiday && !nightShift && (
          <div className={styles.instrument}>
            <p className={styles.worked}>
              <b data-day="total">
                {checkedOut && todayRow.worked_minutes != null
                  ? spanLabel(todayRow.worked_minutes)
                  : spanLabel(minutesSoFar)}
              </b>
              <span>
                {checkedOut
                  ? `worked${lunch ? `, after ${lunch} min for lunch` : ''}`
                  : checkedIn
                    ? 'since you checked in'
                    : 'so far today'}
              </span>
            </p>
            <DayLine row={todayRow} now={time.getTime()} />
          </div>
        )}
      </section>
      <section className={styles.cluster} aria-label="Your week and balances">
        {weekStripCard}
        {readings}
      </section>
      {between}
      <section className="fx-split">
        {attentionCard}
        {comingUp}
      </section>
    </div>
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
    <Drawer
      isOpen
      onClose={close}
      title={formatDate(getToday(), { weekday: 'long', day: 'numeric', month: 'long' })}
      badge={
        <span
          className={`status ${status === 'Not started' ? '' : status === 'Holiday' ? 'status-warning' : 'status-success'}`}
        >
          {status}
        </span>
      }
      width="min(100vw, 440px)"
    >
      <dl className="fx-facts">
        <div>
          <dt>Day type</dt>
          <dd>{dayType}</dd>
        </div>
        <div>
          <dt>Check-in</dt>
          <dd>{row?.check_in_at ? formatTime(row.check_in_at) : '—'}</dd>
        </div>
        <div>
          <dt>Check-out</dt>
          <dd>
            {row?.check_out_at
              ? formatTime(row.check_out_at)
              : row?.check_in_at
                ? 'In progress'
                : '—'}
          </dd>
        </div>
        <div>
          <dt>Checked by</dt>
          <dd>{methodLabel(row?.check_in_method)}</dd>
        </div>
        <div>
          <dt>Distance from office</dt>
          <dd>
            {row?.check_in_distance_m != null
              ? Math.round(row.check_in_distance_m) + ' m'
              : row?.check_in_method === 'WFH'
                ? 'Not required'
                : 'Not recorded'}
          </dd>
        </div>
      </dl>
      <p className={styles.drawerNote}>
        Your location is checked only when you check in or out. Nothing runs in the background.
      </p>
    </Drawer>
  );
}
