'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Check,
  CalendarDays,
  CircleAlert,
  Fingerprint,
  House,
  LogIn,
  LogOut,
  Megaphone,
  Plus,
  RefreshCw,
} from 'lucide-react';
import Link from 'next/link';
import { TIME_ZONE, zoneLabel } from '@/lib/zone';
import { company } from '@/lib/company';
import { get, post, formatDate, formatTime, initials } from '@/lib/api';
import { lateArrivalNotice } from '@/lib/attendance-day';
import { useApp, getToday } from '@/lib/app-context';
import { useVisibleRefresh } from '@/lib/use-visible-refresh';
import { isSuperAdminUser } from '@/lib/auth-utils';
import { locationFailureMessage } from '@/lib/location';
import { PageTitle } from '@/components/ui/PageTitle';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { dayBefore, openNightShift, spanLabel, useNow } from '@/lib/day-time';
import { InlineError } from '@/components/ui/InlineError';
import { withMotion } from '@/lib/motion';
import { buzz, useIsPhone } from '@/lib/phone';
import { DayLine } from '@/components/ui/DayLine';
import { Rolling } from '@/components/ui/Rolling';
import { RecordedMark } from '@/components/ui/RecordedMark';
import { PresenceCurve } from './PresenceCurve';
import { NeedsYou, WhoIsIn } from './PhoneToday';
import { eventLabel } from '@/lib/words';
import { daysOffWords } from '@/lib/rule-words';
import { timeSpan } from '@/lib/rules';
import styles from './admin-home.module.css';

// The Overview's entrance plays once per session, not on every return to the page.
let overviewHasEntered = false;

type Urgency = { level: 'now' | 'soon' | 'normal'; label: string };
const URGENCY_RANK = { now: 0, soon: 1, normal: 2 } as const;

/** Whole days from today (the company's date) to an ISO date; null when the date is unusable. */
function daysFromToday(value: unknown): number | null {
  const iso = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const [ty, tm, td] = getToday().split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000);
}

/**
 * How pressing a pending request is, from data the queue already returns. A leave, WFH or flex
 * request is judged by how close its date is; a correction always concerns a past date, so it is
 * judged by how long it has waited. The label carries the meaning; colour only repeats it.
 */
function urgencyFor(item: any, nowMs: number | null): Urgency {
  // Both are about a day already gone, so what matters is how long they have waited.
  if (item.type === 'correction' || item.type === 'late') {
    const created = Date.parse(String(item.created_at || '').replace(' ', 'T') + 'Z');
    if (!nowMs || Number.isNaN(created)) return { level: 'normal', label: '' };
    const waited = Math.floor((nowMs - created) / 86400000);
    if (waited >= 3) return { level: 'soon', label: `Waiting ${waited} days` };
    return {
      level: 'normal',
      label: waited >= 1 ? `Waiting ${waited} day${waited === 1 ? '' : 's'}` : 'New today',
    };
  }
  const diff = daysFromToday(item.date);
  if (diff === null) return { level: 'normal', label: '' };
  if (diff < 0) return { level: 'now', label: 'Date passed' };
  if (diff === 0) return { level: 'now', label: 'Today' };
  if (diff === 1) return { level: 'soon', label: 'Tomorrow' };
  if (diff <= 3) return { level: 'soon', label: `In ${diff} days` };
  return { level: 'normal', label: `In ${diff} days` };
}

function requestTypeLabel(item: any): string {
  if (item.type === 'leave') {
    const days = Number(item.days);
    const span = item.half_day ? 'half day' : days > 0 ? `${days} day${days === 1 ? '' : 's'}` : '';
    return span ? `Leave, ${span}` : 'Leave';
  }
  if (item.type === 'wfh') return 'WFH';
  if (item.type === 'correction') return 'Attendance correction';
  if (item.type === 'late') return 'Late arrival';
  return 'Flex start';
}

function AdminSelfAttendanceCard() {
  const { user, notify, today, rules } = useApp();
  // Yesterday comes too, for a shift that runs past midnight.
  const [rows, setRows] = useState<any[]>([]);
  const [holiday, setHoliday] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attendanceProgress, setAttendanceProgress] = useState('');
  const [recorded, setRecorded] = useState(false);
  const now = useNow();
  const calendarLoaded = useRef('');
  const row =
    openNightShift(rows, today, now) || rows.find((r) => r.attendance_date === today) || null;
  const nightShift = Boolean(row) && row.attendance_date !== today;
  const remoteCheckInAvailable = Boolean(user?.wfh_enabled);

  const load = async (saved?: 'check-in' | 'check-out') => {
    setLoading(true);
    setError('');
    try {
      const [attendance, calendar] = await Promise.all([
        get(`/attendance?from=${dayBefore(today)}&to=${today}`),
        calendarLoaded.current === today ? null : get(`/calendar?year=${today.slice(0, 4)}`),
      ]);
      const show = () => setRows(attendance.records || []);
      if (saved)
        withMotion(saved, () => {
          show();
          setRecorded(true);
        });
      else show();
      if (calendar) {
        calendarLoaded.current = today;
        setHoliday(
          (calendar.holidays || []).find(
            (item: any) => item.date === today && item.kind === 'FIXED',
          ) || null,
        );
      }
    } catch (e: any) {
      if (saved) setRecorded(true);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useVisibleRefresh(() => void load(), 5 * 60_000, { restartKey: today });

  const getLocation = () =>
    new Promise<{ latitude: number; longitude: number; accuracy: number }>((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Location is not available in this browser.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        ({ coords }) =>
          resolve({
            latitude: coords.latitude,
            longitude: coords.longitude,
            accuracy: coords.accuracy,
          }),
        (geoError) => reject(new Error(locationFailureMessage(geoError, 'office attendance'))),
        { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 },
      );
    });

  const punch = async (type: 'check-in' | 'check-out', workLocationOverride?: string) => {
    setBusy(true);
    setRecorded(false);
    setError('');
    try {
      let geo: any = {};
      let method =
        type === 'check-out'
          ? row?.check_in_method === 'WFH'
            ? 'WFH'
            : 'GPS'
          : remoteCheckInAvailable && workLocationOverride !== 'OFFICE'
            ? 'WFH'
            : 'GPS';
      if (method === 'GPS') {
        setAttendanceProgress('Requesting an accurate location (up to 5 seconds)…');
        try {
          geo = await getLocation();
        } catch {
          method = type === 'check-out' ? 'OFF_PREMISES' : 'WIFI';
          setAttendanceProgress(
            type === 'check-out'
              ? 'GPS unavailable; saving off-premises check-out…'
              : 'GPS unavailable; checking the approved office Wi-Fi…',
          );
        }
      }
      if (method === 'WIFI') setAttendanceProgress('Verifying the approved office network…');
      setAttendanceProgress('Saving attendance and audit record…');
      const result = await post(`/attendance/${type}`, {
        method,
        ...(type === 'check-in' && workLocationOverride === 'OFFICE'
          ? { workLocation: 'OFFICE' }
          : {}),
        ...geo,
      });
      buzz();
      await load(type);
      const message =
        method === 'WIFI'
          ? 'Attendance recorded using approved office Wi-Fi.'
          : method === 'OFF_PREMISES'
            ? 'Off-premises check-out recorded.'
            : type === 'check-in'
              ? method === 'WFH'
                ? 'Remote check-in recorded.'
                : 'Your administrator check-in is recorded.'
              : method === 'WFH'
                ? 'Remote check-out recorded.'
                : 'Your administrator check-out is recorded.';
      notify(
        result?.lateReview
          ? `${message} ${lateArrivalNotice}`
          : result?.shortShiftReviewRequired
            ? message + ' This was a short shift and has been flagged for review.'
            : message,
      );
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
      setAttendanceProgress('');
    }
  };

  const checkedIn = Boolean(row?.check_in_at);
  const checkedOut = Boolean(row?.check_out_at);
  // A shift from last night is closed even if today is a holiday.
  const dayOff = nightShift ? null : holiday;
  const tone = dayOff || checkedOut ? styles.neutral : checkedIn ? styles.active : styles.pending;
  const summary = dayOff
    ? `${dayOff.name || 'Office holiday'}, attendance not expected`
    : checkedOut
      ? `Checked in at ${formatTime(row.check_in_at)}, out at ${formatTime(row.check_out_at)}`
      : checkedIn
        ? `Checked in at ${formatTime(row.check_in_at)}${row.check_in_method === 'WFH' ? ' from home' : ''}${nightShift ? ' yesterday' : ''}`
        : loading
          ? 'Loading…'
          : `Not checked in yet. Report ${timeSpan(rules.today.workStart, rules.today.lateFrom)}`;

  // One line: who you are today, and the single action that fits.
  return (
    <section className={styles.duty} aria-label="Your attendance">
      {recorded ? (
        <RecordedMark />
      ) : (
        <span className={`${styles.selfDot} ${tone}`} aria-hidden="true" />
      )}
      <div className={styles.selfText}>
        <b>Your attendance</b>
        <span>
          {summary}
          {checkedOut && row.worked_minutes != null && (
            <>
              , <b data-day="total">{spanLabel(row.worked_minutes)}</b> worked
            </>
          )}
        </span>
        {attendanceProgress && (
          <small role="status" aria-live="polite">
            {attendanceProgress}
          </small>
        )}
        {error && (
          <small className={styles.selfError} role="alert">
            <CircleAlert size={13} /> {error}{' '}
            <button type="button" className="text-button" onClick={() => void load()}>
              Retry
            </button>
          </small>
        )}
      </div>
      {!dayOff && (
        <div className={styles.selfActions}>
          {!checkedIn ? (
            <>
              {remoteCheckInAvailable && (
                <button
                  type="button"
                  className="text-link"
                  onClick={() => punch('check-in', 'OFFICE')}
                  disabled={busy}
                >
                  At the office? Check in with office verification
                </button>
              )}
              <Button
                data-day="button"
                size="small"
                onClick={() => punch('check-in')}
                loading={busy}
                disabled={loading}
                icon={LogIn}
              >
                {remoteCheckInAvailable ? 'Check in remotely' : 'Check in'}
              </Button>
            </>
          ) : !checkedOut ? (
            <Button
              size="small"
              onClick={() => punch('check-out')}
              loading={busy}
              disabled={loading}
              icon={LogOut}
            >
              {nightShift ? 'Check out of yesterday’s shift' : 'Check out'}
            </Button>
          ) : (
            <span className={styles.selfDone}>
              <Check size={15} /> Done for today
            </span>
          )}
        </div>
      )}
      {!dayOff && !nightShift && checkedIn && (
        <div className={styles.selfDay}>
          <DayLine row={row} now={now} />
        </div>
      )}
    </section>
  );
}

export default function AdminHomeClient() {
  const { user, notify, today, rules } = useApp();
  const now = useNow();
  const [data, setData] = useState<any>(null);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [announcementError, setAnnouncementError] = useState('');
  const [announcementBusy, setAnnouncementBusy] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const adminRequest = useRef(0);
  const adminDashboardLoaded = useRef(false);
  const seenChange = useRef<string | null>(null);
  const lastFullLoad = useRef(-Infinity);
  // Worked out from three months of attendance, so asked for once a visit, and again on a new day.
  const [warnings, setWarnings] = useState<any[]>([]);
  const warningsDay = useRef('');
  const [monthToClose, setMonthToClose] = useState<string | null>(null);
  const isPhone = useIsPhone();
  const [playEntrance] = useState(() => !overviewHasEntered);
  useEffect(() => {
    overviewHasEntered = true;
  }, []);
  const [adminSections, setAdminSections] = useState({
    dashboard: false,
    approvals: false,
    activity: false,
    health: false,
  });

  const load = async () => {
    const requestId = ++adminRequest.current;
    if (!adminDashboardLoaded.current) setLoading(true);
    setError('');
    const results = await Promise.allSettled([
      get(warningsDay.current === today ? '/admin/dashboard' : '/admin/dashboard?warnings=1'),
      get('/admin/approvals'),
      get('/admin/recent-activity'),
      get('/admin/system-health'),
    ]);
    if (requestId !== adminRequest.current) return false;
    const [dashboard, queue, feed, system] = results;
    const unavailable: string[] = [];
    if (dashboard.status === 'fulfilled') {
      setData(dashboard.value);
      if (dashboard.value.warnings) {
        setWarnings(dashboard.value.warnings);
        setMonthToClose(dashboard.value.monthToClose ?? null);
        warningsDay.current = today;
      }
      adminDashboardLoaded.current = true;
      setAdminSections((s) => ({ ...s, dashboard: true }));
    } else unavailable.push('workplace metrics');
    if (queue.status === 'fulfilled') {
      setApprovals(queue.value.approvals || []);
      setAdminSections((s) => ({ ...s, approvals: true }));
    } else unavailable.push('review queue');
    if (feed.status === 'fulfilled') {
      setActivity((feed.value.logs || []).slice(0, 6));
      setAdminSections((s) => ({ ...s, activity: true }));
    } else unavailable.push('recent activity');
    if (system.status === 'fulfilled') {
      setHealth(system.value);
      setAdminSections((s) => ({ ...s, health: true }));
    } else unavailable.push('system health');
    if (results.some((result) => result.status === 'fulfilled')) setLastUpdated(new Date());
    setError(
      unavailable.length
        ? `Some dashboard sections could not be refreshed: ${unavailable.join(', ')}. Previously loaded data is retained; try again.`
        : '',
    );
    setLoading(false);
    return !unavailable.length;
  };

  // Reloading everything is expensive, so ask first whether anything changed. Some figures also move
  // with the clock (people become absent once their start time passes), hence the full load every
  // 15 minutes.
  const refreshIfChanged = async () => {
    const asked = get('/admin/latest-change').then(
      (result) => result.change as string,
      () => null,
    );
    const overdue = Date.now() - lastFullLoad.current >= 15 * 60_000;
    const change = overdue ? null : await asked;
    if (!overdue && change !== null && change === seenChange.current) {
      setLastUpdated(new Date());
      return;
    }
    lastFullLoad.current = Date.now();
    const [seen, complete] = await Promise.all([asked, load()]);
    // If part of it did not load, the next check tries again.
    seenChange.current = complete ? seen : null;
  };
  useVisibleRefresh(() => void refreshIfChanged(), 2 * 60_000);
  useEffect(
    () => () => {
      adminRequest.current += 1;
    },
    [],
  );

  const stats = data?.stats || {};
  const adminHour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: TIME_ZONE,
    }).format(new Date()),
  );
  const adminGreeting =
    adminHour < 12 ? 'Good morning' : adminHour < 17 ? 'Good afternoon' : 'Good evening';

  const inOffice = stats.inOffice ?? stats.present;
  const officePct = stats.employees ? Math.round((inOffice / stats.employees) * 100) : 0;
  const exits: any[] = data?.temporaryExits || [];
  const headcount = stats.employees || 0;
  const presentCount = stats.present || 0;
  const onTimeCount = stats.onTime ?? 0;
  const lateCount = stats.late ?? 0;
  const atWork = (data?.recent || []).filter(
    (row: any) => row.check_in_at && !row.check_out_at,
  ).length;
  const awayCount = data?.officeHoliday ? 0 : Math.max(0, headcount - presentCount);
  const statsReady = !loading && adminSections.dashboard;
  const share = (value: unknown) =>
    headcount > 0 ? Math.min(100, Math.round((Number(value || 0) / headcount) * 100)) : 0;
  const nowMs = lastUpdated ? lastUpdated.getTime() : null;
  // Most pressing first; the server's oldest-first order is kept within each level.
  const queue = approvals
    .map((item, index) => ({ item, index, urgency: urgencyFor(item, nowMs) }))
    .sort(
      (a, b) => URGENCY_RANK[a.urgency.level] - URGENCY_RANK[b.urgency.level] || a.index - b.index,
    );
  // System health: silent when fine, one warning bar when a real check fails.
  const healthIssues = !adminSections.health
    ? []
    : [
        health?.status !== 'ok' && 'database is not responding',
        !health?.officeNetwork?.configured && 'office network needs setup',
      ].filter(Boolean);
  const canOpenSettings = isSuperAdminUser(user) || user?.capabilities?.includes('office_settings');

  const errorBar = error && (
    <div className="admin-page-error" role="alert">
      <CircleAlert size={16} />
      <span>{error}</span>
      <button
        type="button"
        className="button button-soft button-small"
        onClick={() => void load()}
        disabled={loading}
      >
        <RefreshCw size={14} />
        {loading ? 'Refreshing…' : 'Retry dashboard'}
      </button>
    </div>
  );
  const exitList = exits.length > 0 && (
    <ul className={styles.exitList} aria-label="Currently out employees">
      {exits.map((row: any) => (
        <li key={row.id}>
          <span className="avatar avatar-table">{initials(row.full_name)}</span>
          <span>
            <b>{row.full_name}</b>
            <small>
              Out since {formatTime(row.left_at)}
              {row.reason ? `, ${row.reason}` : ''}
            </small>
          </span>
        </li>
      ))}
    </ul>
  );
  const activityPanel = (
    <section className={styles.panel} aria-labelledby="recent-activity-heading">
      <header className={styles.panelHead}>
        <div>
          <h2 id="recent-activity-heading">Recent activity</h2>
        </div>
        <div className={styles.titleActions}>
          <button
            type="button"
            className="button button-soft button-small"
            onClick={() => setAnnouncementOpen(true)}
          >
            <Megaphone size={15} /> New announcement
          </button>
          {user?.capabilities?.includes('audit_trail') && (
            <Link className={styles.headLink} href="/admin/audit" aria-label="Open audit trail">
              Audit trail <ArrowUpRight size={15} />
            </Link>
          )}
        </div>
      </header>
      {!adminSections.activity ? (
        <div className="admin-data-unavailable">
          <CircleAlert size={15} />
          <span>Recent activity is unavailable.</span>
          <button type="button" className="text-button" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : activity.length ? (
        <ol className={styles.log}>
          {activity.slice(0, 5).map((item) => (
            <li key={item.id}>
              <time>{formatTime(item.created_at)}</time>
              <span>
                <b>{eventLabel(item.action)}</b>
                <small>
                  {item.actor_name || 'System'},{' '}
                  {formatDate(item.created_at, {
                    day: 'numeric',
                    month: 'short',
                  })}
                </small>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="queue-clear">
          <span>
            <Check size={17} />
          </span>
          <b>No recent activity</b>
          <small>Workspace events will appear here.</small>
        </div>
      )}
    </section>
  );
  const warningsPanel = warnings.length > 0 && (
    <section className={styles.panel} aria-labelledby="warnings-heading">
      <header className={styles.panelHead}>
        <div>
          <h2 id="warnings-heading">May need a rest</h2>
          <p>From attendance and approved leave. Only administrators see this.</p>
        </div>
      </header>
      <ul className={styles.queue}>
        {warnings.map((w) => (
          <li key={w.employeeId}>
            <Link
              className={`${styles.queueRow} ${styles.normal}`}
              href={`/admin/team/${w.employeeId}`}
            >
              <span className="avatar" aria-hidden="true">
                {initials(w.name)}
              </span>
              <span className={styles.queueText}>
                <b>{w.name}</b>
                <small>
                  {[
                    w.noDayOff &&
                      `No day off in the last 90 days, apart from ${daysOffWords(rules.today)}`,
                    w.longDays && `Over 10 hours on ${w.longDays} days in the last two weeks`,
                  ]
                    .filter(Boolean)
                    .join('. ')}
                </small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
  const announcementDialog = announcementOpen && (
    <Modal
      title="Publish an announcement"
      subtitle="It will appear in every active employee’s notifications."
      close={() => setAnnouncementOpen(false)}
    >
      <ValidatedForm
        className="form-stack"
        onSubmit={async (e: React.FormEvent) => {
          e.preventDefault();
          setAnnouncementBusy(true);
          setAnnouncementError('');
          try {
            const result = await post('/admin/announcements', {
              title: announcementTitle,
              body: announcementBody,
            });
            notify('Announcement sent to ' + result.recipientCount + ' active people.');
            setAnnouncementTitle('');
            setAnnouncementBody('');
            setAnnouncementOpen(false);
            await load();
          } catch (err: any) {
            setAnnouncementError(err.message);
          } finally {
            setAnnouncementBusy(false);
          }
        }}
      >
        {announcementError && <InlineError>{announcementError}</InlineError>}
        <label className="form-field">
          <span>Headline</span>
          <input
            aria-label="Headline"
            value={announcementTitle}
            onChange={(e) => setAnnouncementTitle(e.target.value)}
            minLength={3}
            maxLength={120}
            required
            placeholder="Example: Diwali office closure"
          />
        </label>
        <label className="form-field">
          <span>Message</span>
          <textarea
            aria-label="Message"
            value={announcementBody}
            onChange={(e) => setAnnouncementBody(e.target.value)}
            minLength={8}
            maxLength={1000}
            required
            placeholder="Share the important details…"
          />
        </label>
        <div className="form-modal-actions">
          <Button type="button" variant="soft" onClick={() => setAnnouncementOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" loading={announcementBusy} icon={Megaphone}>
            Publish announcement
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );

  if (isPhone)
    return (
      <div className={`${styles.adminOverviewPage} admin-overview-page`}>
        <PageTitle
          eyebrow={formatDate(today, { weekday: 'long', day: 'numeric', month: 'long' })}
          title="Today"
        />
        {errorBar}
        {/* A shared administrator account has no attendance of its own. */}
        {user?.worksAs && <AdminSelfAttendanceCard />}
        <WhoIsIn
          stats={stats}
          ready={statsReady}
          holiday={data?.officeHoliday ? data.holidayName || 'Office holiday' : null}
        />
        <NeedsYou
          queue={queue}
          loading={loading}
          ready={adminSections.approvals}
          retry={() => void load()}
          monthToClose={monthToClose}
          issues={healthIssues}
          canOpenSettings={Boolean(canOpenSettings)}
        />
        {warningsPanel}
        {statsReady && !data?.officeHoliday && (
          <section className={styles.panel} aria-labelledby="day-so-far">
            <header className={styles.panelHead}>
              <h2 id="day-so-far">The day so far</h2>
              <p>{atWork} at work now</p>
            </header>
            <PresenceCurve rows={data?.recent || []} headcount={headcount} now={now} />
            {exitList}
          </section>
        )}
        {activityPanel}
        {announcementDialog}
      </div>
    );

  return (
    <div
      className={`${styles.adminOverviewPage} admin-overview-page${playEntrance ? ' ' + styles.enter : ''}`}
    >
      {errorBar}
      <section className={`${styles.hero} command-hero`}>
        <PageTitle
          eyebrow={formatDate(today, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
          title={`${adminGreeting}, ${user?.full_name?.split(' ')[0] || ''}.`}
          action={
            <div className={styles.titleActions}>
              <Link href="/admin/team" className="button button-soft">
                <Plus size={17} /> Add a person
              </Link>
              <Link href="/admin/attendance" className="button button-primary">
                <Fingerprint size={17} /> Open attendance
              </Link>
            </div>
          }
        />
        {/* A shared administrator account has no attendance of its own. */}
        {user?.worksAs && <AdminSelfAttendanceCard />}
      </section>
      {healthIssues.length > 0 && (
        <div className={styles.healthWarning} role="status">
          <CircleAlert size={16} />
          <span>
            <b>System health:</b> {healthIssues.join(' and ')}.
          </span>
          {canOpenSettings && (
            <Link className="text-link" href="/admin/settings">
              Open settings <ArrowRight size={14} />
            </Link>
          )}
        </div>
      )}
      <section className={styles.cluster} aria-labelledby="workplace-pulse-heading">
        <header className={styles.clusterHead}>
          <div>
            <h2 id="workplace-pulse-heading">Workplace pulse</h2>
            <p className={styles.updated}>
              {data?.officeHoliday
                ? `${data.holidayName || 'Office holiday'}, attendance not expected`
                : lastUpdated
                  ? 'Updated ' +
                    new Intl.DateTimeFormat('en-IN', {
                      hour: 'numeric',
                      minute: '2-digit',
                      timeZone: TIME_ZONE,
                    }).format(lastUpdated) +
                    ` ${zoneLabel(lastUpdated)}`
                  : 'Updating…'}
            </p>
          </div>
          <Link className={styles.headLink} href="/admin/attendance">
            Live attendance <ArrowUpRight size={15} />
          </Link>
        </header>
        <div className={`${styles.pulseGrid} pulse-grid`}>
          {[
            {
              label: 'In office',
              value: inOffice,
              meta: `${officePct}% of ${headcount} people`,
              icon: Fingerprint,
              tone: styles.toneGreen,
              status: 'PRESENT',
            },
            {
              label: 'Remote',
              value: stats.approvedWfh,
              meta: 'Working from home',
              icon: House,
              tone: styles.toneNeutral,
              status: 'WFH',
            },
            {
              label: 'On leave',
              value: stats.onLeave,
              meta: 'Approved leave',
              icon: CalendarDays,
              tone: styles.toneGold,
              status: 'LEAVE',
            },
            {
              label: 'Absent',
              value: stats.absent,
              meta: 'After cutoff',
              icon: CircleAlert,
              tone: styles.toneRed,
              status: 'ABSENT',
            },
          ].map((item) => (
            // Each cell opens today's attendance table filtered to the people it counts.
            <Link
              key={item.label}
              className={`${styles.cell} ${item.tone} pulse-cell`}
              href={'/admin/attendance?status=' + item.status}
              title={'See who is ' + item.label.toLowerCase() + ' today'}
            >
              <span className={styles.cellLabel}>
                {item.label}
                <item.icon size={16} aria-hidden="true" />
              </span>
              <span className={styles.cellValue}>
                <Rolling value={statsReady ? (item.value ?? 0) : '—'} />
              </span>
              <span className={styles.cellMeta}>{item.meta}</span>
              <span className={styles.cellBar} aria-hidden="true">
                <i style={{ transform: `scaleX(${statsReady ? share(item.value) / 100 : 0})` }} />
              </span>
            </Link>
          ))}
        </div>
        <div className={styles.presence}>
          <div className={styles.presenceHead}>
            <h3>Today at {company.city} HQ</h3>
            <p>
              {data?.officeHoliday
                ? `${data.holidayName || 'Office closed'}, attendance not expected.`
                : 'Standard hours 9 am to 6 pm'}
            </p>
            {statsReady && !data?.officeHoliday && (
              <p className={styles.atWork}>
                <b>
                  <Rolling value={atWork} />
                </b>{' '}
                at work now
              </p>
            )}
          </div>
          {statsReady && !data?.officeHoliday && (
            <div className={styles.presenceChart}>
              <PresenceCurve rows={data?.recent || []} headcount={headcount} now={now} />
            </div>
          )}
          <dl className={styles.legend}>
            <div>
              <dt>
                <i className={styles.segOnTime} />
                On time
              </dt>
              <dd>
                <Rolling value={statsReady ? onTimeCount : '—'} />
              </dd>
            </div>
            <div>
              <dt>
                <i className={styles.segLate} />
                Late entry
              </dt>
              <dd>
                <Rolling value={statsReady ? lateCount : '—'} />
              </dd>
            </div>
            <div>
              <dt>
                <i className={styles.segAway} />
                {data?.officeHoliday ? 'Scheduled holiday' : 'Not checked in'}
              </dt>
              <dd>
                <Rolling value={statsReady ? awayCount : '—'} />
              </dd>
            </div>
            <div>
              <dt>
                <i className={styles.segOut} />
                Temporary exit
              </dt>
              <dd>
                <Rolling value={statsReady ? (stats.outNow ?? 0) : '—'} />
              </dd>
            </div>
          </dl>
          {exitList}
        </div>
      </section>
      <div className={styles.split}>
        <section className={`${styles.panel} ops-queue`} aria-labelledby="review-queue-heading">
          <header className={styles.panelHead}>
            <div>
              <h2 id="review-queue-heading">Next to review</h2>
              <p>
                {stats.pending
                  ? String(stats.pending) +
                    ' request' +
                    (stats.pending === 1 ? '' : 's') +
                    ' in your queue, most pressing first.'
                  : 'Your queue is clear.'}
              </p>
            </div>
            <Link className={styles.headLink} href="/admin/approvals">
              Open queue <ArrowUpRight size={15} />
            </Link>
          </header>
          {!adminSections.approvals ? (
            <div className="admin-data-unavailable">
              <CircleAlert size={15} />
              <span>Review queue could not be loaded.</span>
              <button type="button" className="text-button" onClick={() => void load()}>
                Retry
              </button>
            </div>
          ) : queue.length ? (
            <ul className={styles.queue}>
              {queue.slice(0, 5).map(({ item, urgency }) => (
                <li key={item.type + '-' + item.id}>
                  <Link
                    className={`${styles.queueRow} ${styles[urgency.level]}`}
                    href="/admin/approvals"
                  >
                    <span className="avatar" aria-hidden="true">
                      {initials(item.full_name)}
                    </span>
                    <span className={styles.queueText}>
                      <b>{item.full_name}</b>
                      <small>
                        {requestTypeLabel(item)},{' '}
                        {formatDate(item.date, { day: 'numeric', month: 'short' })}
                      </small>
                    </span>
                    {urgency.label && <span className={styles.queueDue}>{urgency.label}</span>}
                    <span className={styles.queueAction}>
                      Review <ArrowRight size={14} aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="queue-clear">
              <span>
                <Check size={17} />
              </span>
              <b>All caught up</b>
              <small>No pending requests right now.</small>
            </div>
          )}
        </section>
        {activityPanel}
      </div>
      {warningsPanel}
      {announcementDialog}
    </div>
  );
}
