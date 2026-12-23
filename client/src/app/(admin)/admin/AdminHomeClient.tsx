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
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { get, post, formatDate, formatTime, initials } from '@/lib/api';
import { lateArrivalNotice } from '@/lib/attendance-day';
import { useApp, today } from '@/lib/app-context';
import { useVisibleRefresh } from '@/lib/use-visible-refresh';
import { isSuperAdminUser } from '@/lib/auth-utils';
import { locationFailureMessage } from '@/lib/location';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card, CardHeading } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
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
  const calendarLoaded = useRef(false);
  const remoteCheckInAvailable = Boolean(user?.wfh_enabled);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [attendance, calendar] = await Promise.all([
        get(`/attendance?from=${today}&to=${today}`),
        calendarLoaded.current ? null : get(`/calendar?year=${today.slice(0, 4)}`),
      ]);
      setRow(attendance.records?.[0] || null);
      if (calendar) {
        calendarLoaded.current = true;
        setHoliday(
          (calendar.holidays || []).find(
            (item: any) => item.date === today && item.kind === 'FIXED',
          ) || null,
        );
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useVisibleRefresh(() => void load(), 5 * 60_000);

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
  const tone = holiday || checkedOut ? styles.neutral : checkedIn ? styles.active : styles.pending;
  const summary = holiday
    ? `${holiday.name || 'Office holiday'} · attendance not expected`
    : checkedOut
      ? `Checked in ${formatTime(row.check_in_at)} · out ${formatTime(row.check_out_at)}`
      : checkedIn
        ? `Checked in ${formatTime(row.check_in_at)}${row.check_in_method === 'WFH' ? ' · WFH' : ''}`
        : loading
          ? 'Loading…'
          : 'Not checked in yet · report 9:00–9:30 AM';

  // One line: who you are today, and the single action that fits.
  return (
    <Card className={styles.selfStrip} aria-label="Your attendance">
      <span className={`${styles.selfDot} ${tone}`} aria-hidden="true" />
      <div className={styles.selfText}>
        <b>Your attendance</b>
        <span>{summary}</span>
        {attendanceProgress && (
          <small role="status" aria-live="polite">
            {attendanceProgress}
          </small>
        )}
        {error && (
          <small className={styles.selfError} role="alert">
            <CircleAlert size={13} /> {error}{' '}
            <button type="button" className="text-button" onClick={load}>
              Retry
            </button>
          </small>
        )}
      </div>
      {!holiday && (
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
              Check out
            </Button>
          ) : (
            <span className={styles.selfDone}>
              <Check size={15} /> Done for today
            </span>
          )}
        </div>
      )}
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
  const seenChange = useRef<string | null>(null);
  const lastFullLoad = useRef(-Infinity);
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
    if (requestId !== adminRequest.current) return false;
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
      timeZone: 'Asia/Kolkata',
    }).format(new Date()),
  );
  const adminGreeting =
    adminHour < 12 ? 'Good morning' : adminHour < 17 ? 'Good afternoon' : 'Good evening';

  const presentPct = stats.employees ? Math.round((stats.present / stats.employees) * 100) : 0;
  const exits: any[] = data?.temporaryExits || [];
  // System health: silent when fine, one warning bar when a real check fails.
  const healthIssues = !adminSections.health
    ? []
    : [
        health?.status !== 'ok' && 'database is not responding',
        !health?.officeNetwork?.configured && 'office network needs setup',
      ].filter(Boolean);
  const canOpenSettings = isSuperAdminUser(user) || user?.capabilities?.includes('office_settings');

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
      {healthIssues.length > 0 && (
        <div className={styles.healthWarning} role="status">
          <CircleAlert size={16} />
          <span>
            <b>System health:</b> {healthIssues.join(' · ')}.
          </span>
          {canOpenSettings && (
            <Link className="text-link" href="/admin/settings">
              Open settings <ArrowRight size={14} />
            </Link>
          )}
        </div>
      )}
      <AdminSelfAttendanceCard />
      <div className={`${styles.sectionHead} section-head`}>
        <div>
          <h2>Workplace pulse</h2>
          <p className={styles.updated}>
            {data?.officeHoliday
              ? `${data.holidayName || 'Office holiday'} · attendance not expected`
              : lastUpdated
                ? 'Updated ' +
                  new Intl.DateTimeFormat('en-IN', {
                    hour: 'numeric',
                    minute: '2-digit',
                    timeZone: 'Asia/Kolkata',
                  }).format(lastUpdated) +
                  ' IST'
                : 'Updating…'}
          </p>
        </div>
      </div>
      <div className={`${styles.statGrid} stat-grid`}>
        {[
          {
            label: 'In office',
            value: stats.present,
            meta: `${presentPct}% of ${stats.employees || 0} people`,
            icon: Fingerprint,
            tone: 'green',
            status: 'PRESENT',
          },
          {
            label: 'Remote',
            value: stats.approvedWfh,
            meta: 'Approved WFH',
            icon: House,
            tone: 'blue',
            status: 'WFH',
          },
          {
            label: 'On leave',
            value: stats.onLeave,
            meta: 'Approved leave',
            icon: CalendarDays,
            tone: 'gold',
            status: 'LEAVE',
          },
          {
            label: 'Absent',
            value: stats.absent,
            meta: 'After cutoff',
            icon: CircleAlert,
            tone: 'rose',
            status: 'ABSENT',
          },
        ].map((item) => (
          // Each tile opens today's attendance table filtered to the people it counts.
          <Link
            key={item.label}
            className={styles.statLink}
            href={'/admin/attendance?status=' + item.status}
            aria-label={'See who is ' + item.label.toLowerCase() + ' today'}
          >
            <Card className="stat-card">
              <div className={`stat-icon stat-${item.tone}`}>
                <item.icon size={18} />
              </div>
              <div className="stat-label">{item.label}</div>
              <div className="stat-value">
                {loading || !adminSections.dashboard ? '—' : (item.value ?? 0)}
              </div>
              <div className="stat-meta">{item.meta}</div>
            </Card>
          </Link>
        ))}
      </div>
      <div className={`${styles.homeGrid} admin-home-grid`}>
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
                            : item.type === 'late'
                              ? 'Late arrival'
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
        </Card>
        <Card className="team-presence">
          <CardHeading
            title="Today at Pune HQ"
            subtitle={
              data?.officeHoliday
                ? `${data.holidayName || 'Office closed'} · attendance not expected.`
                : 'Standard hours 9:00 AM — 6:00 PM'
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
              style={{ '--progress': `${presentPct}%` } as React.CSSProperties}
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
          {exits.length > 0 && (
            <ul className={styles.exitList} aria-label="Currently out employees">
              {exits.map((row: any) => (
                <li key={row.id}>
                  <span className="avatar avatar-table">{initials(row.full_name)}</span>
                  <span>
                    <b>{row.full_name}</b>
                    <small>
                      Out since {formatTime(row.left_at)}
                      {row.reason ? ` · ${row.reason}` : ''}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <div className={styles.lowerGrid}>
        <Card className="activity-card">
          <CardHeading
            title="Recent activity"
            action={
              <div className={styles.titleActions}>
                <button
                  type="button"
                  className="button button-soft button-small"
                  onClick={() => setAnnouncementOpen(true)}
                >
                  <Megaphone size={15} /> New announcement
                </button>
                {user?.capabilities?.includes('audit_trail') && (
                  <Link className="tiny-arrow" href="/admin/audit" aria-label="Open audit trail">
                    <ArrowUpRight size={17} />
                  </Link>
                )}
              </div>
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
              {activity.slice(0, 4).map((item) => (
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
      </div>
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
