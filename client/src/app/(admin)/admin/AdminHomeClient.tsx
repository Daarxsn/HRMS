'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Check,
  CalendarDays,
  CircleAlert,
  ClipboardCheck,
  Clock3,
  Fingerprint,
  House,
  LogIn,
  LogOut,
  Megaphone,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { get, post, formatDate, formatTime, formatMinutes, initials } from '@/lib/api';
import { useApp, today } from '@/lib/app-context';
import { locationFailureMessage } from '@/lib/location';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card, CardHeading } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { Modal } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/StatusPill';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './admin-home.module.css';

function AdminSelfAttendanceCard() {
  const { user, notify } = useApp();
  const [row, setRow] = useState<any>(null);
  const [holiday, setHoliday] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attendanceProgress, setAttendanceProgress] = useState('');
  const [time, setTime] = useState(new Date());
  const remoteCheckInAvailable = Boolean(user?.wfh_enabled);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [attendance, calendar] = await Promise.all([
        get(`/attendance?from=${today}&to=${today}`),
        get(`/calendar?year=${today.slice(0, 4)}`),
      ]);
      setRow(attendance.records?.[0] || null);
      setHoliday(
        (calendar.holidays || []).find(
          (item: any) => item.date === today && item.kind === 'FIXED',
        ) || null,
      );
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    refreshWhenVisible();
    const timer = window.setInterval(refreshWhenVisible, 30000);
    const clock = window.setInterval(() => {
      if (document.visibilityState === 'visible') setTime(new Date());
    }, 30000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(clock);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);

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
      await load();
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
        result?.shortShiftReviewRequired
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

  const state = holiday
    ? {
        label: 'Holiday',
        title: holiday.name || 'Office holiday',
        body: 'Attendance is not expected today.',
      }
    : row?.check_in_at
      ? row.check_out_at
        ? {
            label: 'Complete',
            title: 'Your workday is complete.',
            body: `Checked in at ${formatTime(row.check_in_at)} · checked out at ${formatTime(row.check_out_at)}.`,
          }
        : {
            label: 'In progress',
            title: `Checked in at ${formatTime(row.check_in_at)}.`,
            body:
              row.check_in_method === 'WFH'
                ? 'Your remote workday is underway. Check out when you finish.'
                : 'Your workday is underway. Check out when you leave the office.',
          }
      : {
          label: 'Ready',
          title: remoteCheckInAvailable
            ? 'WFH enabled · ready to check in.'
            : 'Ready to start your workday.',
          body: remoteCheckInAvailable
            ? 'Remote check-in is enabled for your account. You can check in directly without office geofencing.'
            : 'Check in when you arrive at the Pune office. GPS check-in requires office geofencing and the approved office network; if GPS is inaccurate, the approved office network can verify the check-in.',
        };

  return (
    <Card className={`${styles.selfAttendanceCard} admin-self-attendance-card`}>
      <div className="admin-self-attendance-copy">
        <div className="admin-self-attendance-kicker">
          <span className="pulse-dot" />
          <span>YOUR ATTENDANCE</span>
          <small>
            {new Intl.DateTimeFormat('en-IN', {
              hour: 'numeric',
              minute: '2-digit',
              timeZone: 'Asia/Kolkata',
            }).format(time)}{' '}
            IST
          </small>
        </div>
        <div className="admin-self-attendance-heading">
          <div>
            <h2>{state.title}</h2>
            <p>{state.body}</p>
          </div>
          <span
            className={`admin-self-attendance-status admin-self-attendance-status-${state.label.toLowerCase().replaceAll(' ', '-')}`}
          >
            {state.label}
          </span>
        </div>
        {attendanceProgress && (
          <small className="attendance-progress" role="status" aria-live="polite">
            {attendanceProgress}
          </small>
        )}
        {error && (
          <div className="admin-self-attendance-error">
            <CircleAlert size={15} />
            {error}
            <button type="button" className="text-button" onClick={load}>
              Retry
            </button>
          </div>
        )}
        {!holiday && (
          <div className="admin-self-attendance-actions">
            <Button
              variant={row?.check_in_at ? 'soft' : 'primary'}
              onClick={() => punch('check-in')}
              loading={busy}
              disabled={loading || Boolean(row?.check_in_at)}
              icon={LogIn}
            >
              {remoteCheckInAvailable ? 'Check in remotely' : 'Check in'}
            </Button>
            <Button
              variant={row?.check_in_at && !row?.check_out_at ? 'primary' : 'soft'}
              onClick={() => punch('check-out')}
              loading={busy}
              disabled={loading || !row?.check_in_at || Boolean(row?.check_out_at)}
              icon={LogOut}
            >
              Check out
            </Button>
          </div>
        )}
        {!holiday && !row?.check_in_at && remoteCheckInAvailable && (
          <button
            type="button"
            className="text-link attendance-office-alternative"
            onClick={() => punch('check-in', 'OFFICE')}
            disabled={busy}
          >
            At the office? Check in with office verification
          </button>
        )}
        {holiday && (
          <div className="admin-self-attendance-holiday">
            <CalendarDays size={15} />
            <span>Today is a scheduled company holiday.</span>
          </div>
        )}
      </div>
      <div className="admin-self-attendance-facts">
        <div>
          <span>CHECK-IN</span>
          <b>{row?.check_in_at ? formatTime(row.check_in_at) : '—'}</b>
        </div>
        <div>
          <span>CHECK-OUT</span>
          <b>{row?.check_out_at ? formatTime(row.check_out_at) : '—'}</b>
        </div>
        <div>
          <span>VERIFY</span>
          <b>{row?.check_in_method || 'Not recorded'}</b>
        </div>
        <div>
          <span>WORKDAY</span>
          <b>9:00 AM — 6:00 PM</b>
        </div>
      </div>
    </Card>
  );
}

export default function AdminHomeClient() {
  const { user, notify } = useApp();
  const [data, setData] = useState<any>(null);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [announcementBusy, setAnnouncementBusy] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const adminRequest = useRef(0);
  const adminDashboardLoaded = useRef(false);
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
      get('/admin/dashboard'),
      get('/admin/approvals'),
      get('/admin/recent-activity'),
      get('/admin/system-health'),
    ]);
    if (requestId !== adminRequest.current) return;
    const [dashboard, queue, feed, system] = results;
    const unavailable: string[] = [];
    if (dashboard.status === 'fulfilled') {
      setData(dashboard.value);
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
  };

  useEffect(() => {
    void load();
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = window.setInterval(refreshWhenVisible, 30000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      adminRequest.current += 1;
    };
  }, []);

  const stats = data?.stats || {};
  const adminHour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Asia/Kolkata',
    }).format(new Date()),
  );
  const adminGreeting =
    adminHour < 12 ? 'Good morning' : adminHour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className={`${styles.adminOverviewPage} admin-overview-page`}>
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
            <RefreshCw size={14} />
            {loading ? 'Refreshing…' : 'Retry dashboard'}
          </button>
        </div>
      )}
      <PageTitle
        eyebrow={formatDate(today, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        }).toUpperCase()}
        title={`${adminGreeting}, ${user?.full_name?.split(' ')[0] || ''}.`}
        description="Your people, today’s pulse, and the decisions that need you."
        action={
          <Link href="/admin/team" className="button button-primary">
            <Plus size={17} /> Add a person
          </Link>
        }
      />
      <div className="admin-mobile-command-strip" aria-label="Admin quick actions">
        <Link href="/admin/attendance">
          <Fingerprint size={17} />
          <span>Attendance</span>
        </Link>
        <Link href="/admin/approvals">
          <ClipboardCheck size={17} />
          <span>
            Requests{stats.pending > 0 ? <i>{stats.pending > 9 ? '9+' : stats.pending}</i> : null}
          </span>
        </Link>
        <Link href="/admin/team">
          <Users size={17} />
          <span>People</span>
        </Link>
        <Link href="/admin/reports">
          <Activity size={17} />
          <span>Reports</span>
        </Link>
      </div>
      <AdminSelfAttendanceCard />
      <section className={`${styles.hero} admin-hero`}>
        <div className="admin-hero-copy">
          <span className="admin-hero-kicker">
            <i className="pulse-dot" /> LIVE WORKFORCE BRIEF{' '}
            <small>
              {lastUpdated
                ? 'Updated ' +
                  new Intl.DateTimeFormat('en-IN', {
                    hour: 'numeric',
                    minute: '2-digit',
                    second: '2-digit',
                    timeZone: 'Asia/Kolkata',
                  }).format(lastUpdated) +
                  ' IST'
                : 'Updating…'}
            </small>
          </span>
          <h2>
            {!adminSections.dashboard
              ? 'Workplace metrics are temporarily unavailable.'
              : data?.officeHoliday
                ? String(data.holidayName || 'Office holiday') + ' today.'
                : 'Your workplace, in one calm view.'}
          </h2>
          <p>
            {!adminSections.dashboard
              ? 'Retry to refresh the workplace snapshot.'
              : data?.officeHoliday
                ? 'Attendance is not expected today. Use the day to keep your team aligned and requests moving.'
                : String(stats.present || 0) +
                  ' of ' +
                  String(stats.employees || 0) +
                  ' active people are checked in. ' +
                  String(stats.pending || 0) +
                  ' request' +
                  (stats.pending === 1 ? ' is waiting for review.' : 's are waiting for review.')}
          </p>
          <div className="admin-hero-actions">
            <Link className="button button-light" href="/admin/attendance">
              Open live attendance <ArrowRight size={16} />
            </Link>
            <Link className="admin-hero-secondary" href="/admin/approvals">
              Review queue <span>{stats.pending || 0}</span>
            </Link>
          </div>
        </div>
        <div className="admin-hero-score">
          <span>ATTENDANCE TODAY</span>
          <b>
            {adminSections.dashboard && stats.employees
              ? Math.round((stats.present / stats.employees) * 100) + '%'
              : '—'}
          </b>
          <small>
            {adminSections.dashboard
              ? String(stats.present || 0) +
                ' checked in · ' +
                String(stats.absent || 0) +
                ' not checked in'
              : 'Waiting for workplace metrics'}
          </small>
          <div>
            <i
              style={{
                width:
                  (adminSections.dashboard && stats.employees
                    ? Math.round((stats.present / stats.employees) * 100)
                    : 0) + '%',
              }}
            />
          </div>
        </div>
      </section>
      <div className="admin-intro">
        <div className="intro-icon">
          <Activity size={18} />
        </div>
        <div>
          <b>
            {data?.officeHoliday
              ? `${data.holidayName || 'Office holiday'} · attendance not expected`
              : 'Floor operations & workforce status.'}
          </b>
          <span>
            {data?.officeHoliday
              ? 'Today is a scheduled non-working day for Falchion Xeniaa.'
              : 'Live Pune HQ presence logs, review queues, and real-time floor metrics.'}
          </span>
        </div>
        <span className="intro-date">
          <span className="pulse-dot" /> {data?.officeHoliday ? 'SCHEDULED HOLIDAY' : 'LIVE TODAY'}
        </span>
      </div>
      <div className={`${styles.statGrid} stat-grid`}>
        {[
          {
            label: 'Team members',
            value: stats.employees,
            meta: 'Across employees & interns',
            icon: Users,
            tone: 'blue',
          },
          {
            label: 'Checked in today',
            value: stats.present,
            meta: `${stats.employees ? Math.round((stats.present / stats.employees) * 100) : 0}% of active team`,
            icon: Fingerprint,
            tone: 'green',
          },
          {
            label: 'Needs your attention',
            value: stats.pending,
            meta: 'Requests waiting for review',
            icon: ClipboardCheck,
            tone: 'gold',
          },
          {
            label: 'Late entries today',
            value: stats.late,
            meta: 'After 9:30 AM',
            icon: Clock3,
            tone: 'rose',
          },
        ].map((item) => (
          <Card className="stat-card" key={item.label}>
            <div className={`stat-icon stat-${item.tone}`}>
              <item.icon size={18} />
            </div>
            <div className="stat-label">{item.label}</div>
            <div className="stat-value">
              {loading || !adminSections.dashboard ? '—' : (item.value ?? 0)}
            </div>
            <div className="stat-meta">{item.meta}</div>
          </Card>
        ))}
      </div>
      <div className={`${styles.pulseGrid} admin-pulse-grid`}>
        <Card className="admin-pulse-card">
          <CardHeading
            title="Workplace pulse"
            subtitle="A simple read on today’s working pattern."
          />
          <div className="admin-pulse-metrics">
            <div>
              <span className="pulse-metric-icon pulse-green">
                <Fingerprint size={16} />
              </span>
              <small>IN OFFICE</small>
              <b>{loading ? '—' : stats.present || 0}</b>
              <em>checked in</em>
            </div>
            <div>
              <span className="pulse-metric-icon pulse-blue">
                <House size={16} />
              </span>
              <small>REMOTE</small>
              <b>{loading ? '—' : stats.approvedWfh || 0}</b>
              <em>approved WFH</em>
            </div>
            <div>
              <span className="pulse-metric-icon pulse-gold">
                <CalendarDays size={16} />
              </span>
              <small>ON LEAVE</small>
              <b>{loading ? '—' : stats.onLeave || 0}</b>
              <em>approved leave</em>
            </div>
            <div>
              <span className="pulse-metric-icon pulse-rose">
                <CircleAlert size={16} />
              </span>
              <small>ABSENT</small>
              <b>{loading ? '—' : stats.absent || 0}</b>
              <em>after cutoff</em>
            </div>
          </div>
          <div className="admin-pulse-foot">
            <span>
              <ShieldCheck size={14} /> Approved leave and WFH are separated from attendance.
            </span>
            <Link className="text-link" href="/admin/attendance">
              Open attendance <ArrowRight size={14} />
            </Link>
          </div>
        </Card>
        <Card className="admin-review-preview">
          <CardHeading
            title="Next to review"
            subtitle={
              stats.pending
                ? String(stats.pending) +
                  ' request' +
                  (stats.pending === 1 ? '' : 's') +
                  ' in your queue.'
                : 'Your queue is clear.'
            }
            action={
              <Link className="tiny-arrow" href="/admin/approvals" aria-label="Open review queue">
                <ArrowUpRight size={17} />
              </Link>
            }
          />
          {!adminSections.approvals ? (
            <div className="admin-data-unavailable">
              <CircleAlert size={15} />
              <span>Review queue could not be loaded.</span>
              <button type="button" className="text-button" onClick={() => void load()}>
                Retry
              </button>
            </div>
          ) : approvals.length ? (
            <div className="review-preview-list">
              {approvals.slice(0, 4).map((item) => (
                <Link
                  className="review-preview-item"
                  key={item.type + '-' + item.id}
                  href="/admin/approvals"
                >
                  <span className="review-preview-icon">
                    {item.type === 'leave' ? (
                      <CalendarDays size={15} />
                    ) : item.type === 'wfh' ? (
                      <House size={15} />
                    ) : item.type === 'correction' ? (
                      <Fingerprint size={15} />
                    ) : (
                      <Clock3 size={15} />
                    )}
                  </span>
                  <span>
                    <b>{item.full_name}</b>
                    <small>
                      {item.type === 'leave'
                        ? 'Leave'
                        : item.type === 'wfh'
                          ? 'WFH'
                          : item.type === 'correction'
                            ? 'Attendance correction'
                            : 'Flex start'}{' '}
                      · {formatDate(item.date, { day: 'numeric', month: 'short' })}
                    </small>
                  </span>
                  <ArrowRight size={14} />
                </Link>
              ))}
            </div>
          ) : (
            <div className="queue-clear">
              <span>
                <Check size={17} />
              </span>
              <b>All caught up</b>
              <small>No pending requests right now.</small>
            </div>
          )}
          <Link href="/admin/approvals" className="button button-soft full-button">
            Open review queue <ArrowRight size={16} />
          </Link>
        </Card>
      </div>
      <div className={`${styles.homeGrid} admin-home-grid`}>
        <Card className="team-presence">
          <CardHeading
            title="Today at Pune HQ"
            subtitle={
              data?.officeHoliday
                ? `${data.holidayName || 'Office closed'} · attendance not expected.`
                : 'A quiet snapshot of check-ins.'
            }
            action={
              <Link
                className="tiny-arrow"
                href="/admin/attendance"
                aria-label="Open live attendance"
              >
                <ArrowUpRight size={17} />
              </Link>
            }
          />
          <div className="presence-visual">
            <div
              className="presence-donut"
              style={
                {
                  '--progress': `${stats.employees ? Math.round((stats.present / stats.employees) * 100) : 0}%`,
                } as React.CSSProperties
              }
            >
              <div>
                <b>
                  {loading ? '—' : stats.present || 0}
                  <small>/{stats.employees || 0}</small>
                </b>
                <span>checked in</span>
              </div>
            </div>
            <div className="presence-legend">
              <div>
                <i className="legend-dot legend-done" />
                <span>On time</span>
                <b>{stats.onTime ?? 0}</b>
              </div>
              <div>
                <i className="legend-dot legend-late" />
                <span>Late entry</span>
                <b>{stats.late ?? 0}</b>
              </div>
              <div>
                <i className="legend-dot legend-away" />
                <span>{data?.officeHoliday ? 'Scheduled holiday' : 'Not checked in'}</span>
                <b>
                  {data?.officeHoliday
                    ? 0
                    : Math.max(0, (stats.employees || 0) - (stats.present || 0))}
                </b>
              </div>
              <div>
                <i className="legend-dot legend-out" />
                <span>Temporary exit</span>
                <b>{stats.outNow ?? 0}</b>
              </div>
            </div>
          </div>
          <div className="attendance-window">
            <span>
              <Clock3 size={15} /> Standard hours
            </span>
            <b>9:00 AM — 6:00 PM</b>
          </div>
        </Card>
        <Card className="approval-card">
          <CardHeading
            title="Your review queue"
            subtitle="A timely response goes a long way."
            action={
              <Link className="tiny-arrow" href="/admin/approvals" aria-label="Open review queue">
                <ArrowUpRight size={17} />
              </Link>
            }
          />
          {Number(stats.pending) > 0 ? (
            <>
              <div className="approval-highlight">
                <div className="approval-stack">
                  <span>
                    <CalendarDays size={17} />
                  </span>
                  <span>
                    <House size={17} />
                  </span>
                  <span>
                    <Clock3 size={17} />
                  </span>
                </div>
                <div>
                  <b>
                    {stats.pending} request{stats.pending === 1 ? '' : 's'} to review
                  </b>
                  <small>Leave, WFH, attendance and flex starts</small>
                </div>
              </div>
              <Link href="/admin/approvals" className="button button-primary full-button">
                Review requests <ArrowRight size={16} />
              </Link>
            </>
          ) : (
            <div className="queue-clear">
              <span>
                <Check size={17} />
              </span>
              <b>All caught up</b>
              <small>No pending requests right now.</small>
            </div>
          )}
          <div className="review-reminder">
            <ShieldCheck size={15} />
            <span>Keep flexibility and individual context in mind when reviewing.</span>
          </div>
        </Card>
      </div>
      <Card className="announcement-card">
        <CardHeading
          title="Workplace announcement"
          subtitle="Send a useful note to every active employee."
        />
        <div className="announcement-launch">
          <div className="announcement-launch-icon">
            <Megaphone size={18} />
          </div>
          <div>
            <b>Share something that matters</b>
            <small>Holiday reminders, office updates or team notes.</small>
          </div>
          <button
            className="button button-soft button-small"
            onClick={() => setAnnouncementOpen(true)}
          >
            New announcement
          </button>
        </div>
      </Card>
      <div className={`${styles.lowerGrid} admin-lower-grid`}>
        <Card className="activity-card">
          <CardHeading
            title="Recent activity"
            subtitle="Latest meaningful changes across the workspace."
            action={
              user?.capabilities?.includes('audit_trail') ? (
                <Link className="tiny-arrow" href="/admin/audit" aria-label="Open audit trail">
                  <ArrowUpRight size={17} />
                </Link>
              ) : undefined
            }
          />
          {!adminSections.activity ? (
            <div className="admin-data-unavailable">
              <CircleAlert size={15} />
              <span>Recent activity is unavailable.</span>
              <button type="button" className="text-button" onClick={() => void load()}>
                Retry
              </button>
            </div>
          ) : activity.length ? (
            <div className="activity-feed">
              {activity.map((item) => (
                <div className="activity-item" key={item.id}>
                  <span className="activity-dot" />
                  <div>
                    <b>{String(item.action || 'Activity').replaceAll('_', ' ')}</b>
                    <small>
                      {item.actor_name || 'System'} · {formatTime(item.created_at)}
                    </small>
                  </div>
                  <span>
                    {formatDate(String(item.created_at).slice(0, 10), {
                      day: 'numeric',
                      month: 'short',
                    })}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="queue-clear">
              <span>
                <Check size={17} />
              </span>
              <b>No recent activity</b>
              <small>Workspace events will appear here.</small>
            </div>
          )}
        </Card>
        <Card className="system-health-card">
          <CardHeading
            title="System health"
            subtitle="A quick signal that the workspace is ready."
          />
          <div className="health-grid">
            <div>
              <span>
                <i className="health-good" /> Database
              </span>
              <b>
                {!adminSections.health
                  ? 'Unavailable'
                  : health?.status === 'ok'
                    ? 'Healthy'
                    : 'Unavailable'}
              </b>
              <small>
                {health?.databaseLatencyMs
                  ? Math.round(health.databaseLatencyMs) + ' ms latency'
                  : '—'}
              </small>
            </div>
            <div>
              <span>
                <i className="health-good" /> Storage
              </span>
              <b>Configured</b>
              <small>Private object storage</small>
            </div>
            <div>
              <span>
                <i className="health-good" /> Authentication
              </span>
              <b>Ready</b>
              <small>Google sign-in</small>
            </div>
            <div>
              <span>
                <i className="health-good" /> Office network
              </span>
              <b>
                {!adminSections.health
                  ? 'Unavailable'
                  : health?.officeNetwork?.configured
                    ? 'Configured'
                    : 'Needs setup'}
              </b>
              <small>
                {!adminSections.health
                  ? 'Could not verify'
                  : health?.officeNetwork?.configured
                    ? health.officeNetwork.configuredIpCount +
                      ' allowed source' +
                      (health.officeNetwork.configuredIpCount === 1 ? '' : 's')
                    : 'Admin action needed'}
              </small>
            </div>
          </div>
        </Card>
      </div>
      <div className="section-head">
        <div>
          <h2>Temporary exits</h2>
          <p>Only employees who marked themselves as currently out appear here.</p>
        </div>
      </div>
      <Card className="table-card">
        <div className="table-scroll">
          <table aria-label="Currently out employees">
            <thead>
              <tr>
                <th scope="col">PERSON</th>
                <th scope="col">LEFT AT</th>
                <th scope="col">NOTE</th>
                <th scope="col">STATUS</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={4} className="table-message">
                    <Spinner />
                  </td>
                </tr>
              ) : !adminSections.dashboard ? (
                <tr>
                  <td colSpan={4}>
                    <div className="table-message">
                      Workplace data is unavailable. Retry to refresh.
                    </div>
                  </td>
                </tr>
              ) : data?.temporaryExits?.length ? (
                data.temporaryExits.map((row: any) => (
                  <tr key={row.id}>
                    <td>
                      <div className="person-cell">
                        <span className="avatar avatar-table">{initials(row.full_name)}</span>
                        <span>
                          <b>{row.full_name}</b>
                          <small>{row.employee_code}</small>
                        </span>
                      </div>
                    </td>
                    <td>{formatTime(row.left_at)}</td>
                    <td>{row.reason || '—'}</td>
                    <td>
                      <span className="status status-on-time">Currently out</span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4}>
                    <div className="table-message">No one is currently marked as out.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="section-head">
        <div>
          <h2>Today’s attendance</h2>
          <p>Check-in, check-out and worked time for every active employee.</p>
        </div>
        <Link className="text-link" href="/admin/attendance">
          Open attendance management <ArrowRight size={15} />
        </Link>
      </div>
      <Card className="table-card admin-dashboard-attendance">
        <div className="table-scroll">
          <table aria-label="Today team attendance overview">
            <thead>
              <tr>
                <th scope="col">PERSON</th>
                <th scope="col">CHECK IN</th>
                <th scope="col">CHECK OUT</th>
                <th scope="col">WORKED</th>
                <th scope="col">STATUS</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="table-message">
                    <Spinner />
                  </td>
                </tr>
              ) : !adminSections.dashboard ? (
                <tr>
                  <td colSpan={5}>
                    <div className="table-message">
                      Attendance data is unavailable. Retry to refresh.
                    </div>
                  </td>
                </tr>
              ) : data?.recent?.length ? (
                data.recent.map((row: any) => (
                  <tr key={row.id}>
                    <td>
                      <div className="person-cell">
                        <span className="avatar avatar-table">{initials(row.full_name)}</span>
                        <span>
                          <b>{row.full_name}</b>
                          <small>
                            {row.employee_code} ·{' '}
                            {row.user_type === 'INTERN' ? 'Intern' : 'Employee'}
                          </small>
                        </span>
                      </div>
                    </td>
                    <td>{formatTime(row.check_in_at)}</td>
                    <td>{formatTime(row.check_out_at)}</td>
                    <td>
                      {row.worked_minutes == null
                        ? row.check_in_at
                          ? 'In progress'
                          : '—'
                        : formatMinutes(row.worked_minutes)}
                    </td>
                    <td>
                      {row.status ? (
                        <StatusPill value={row.status} />
                      ) : (
                        <span className="status status-pending">Not checked in</span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5}>
                    <div className="table-message">No active employees are configured.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>{' '}
      {announcementOpen && (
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
                setError(err.message);
              } finally {
                setAnnouncementBusy(false);
              }
            }}
          >
            <label className="form-field">
              <span>Headline</span>
              <input
                aria-label="Headline"
                value={announcementTitle}
                onChange={(e) => setAnnouncementTitle(e.target.value)}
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
      )}
    </div>
  );
}
