'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CircleAlert, Download, Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { TIME_ZONE } from '@/lib/zone';
import { company } from '@/lib/company';
import { formatDate, formatMinutes, formatTime, get } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { downloadPdfReport } from '@/lib/pdf-report';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { PageTitle } from '@/components/ui/PageTitle';
import { Spinner } from '@/components/ui/Spinner';
import { dayShare, isRemoteDay, lateDecisionLabels } from '@/lib/attendance-day';
import { leaveLabel } from '@/lib/words';
import { rulesOn, type RuleBook } from '@/lib/rules';
import { StatusPill } from '@/components/ui/StatusPill';
import { DateBar } from '@/components/ui/DateBar';
import { useIsPhone } from '@/lib/phone';
import { AttendanceMap } from './AttendanceMap';
import styles from './reports.module.css';

// The lunch of that day's rules is deducted from completed shifts.
const workedMinutes = (r: any, book: RuleBook) =>
  Math.max(
    0,
    Math.round((new Date(r.check_out_at).getTime() - new Date(r.check_in_at).getTime()) / 60000) -
      rulesOn(book, String(r.attendance_date)).lunchMinutes,
  );

// An absent day has no hours; only an open check-in is still in progress.
const workedLabel = (r: any, book: RuleBook) =>
  r.check_out_at ? formatMinutes(workedMinutes(r, book)) : r.check_in_at ? 'In progress' : '—';

// Display and CSV numbers: round off float noise, keep halves (3.5).
const dec = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;
const num = (v: unknown) => String(dec(v));

const elFormula = (e: any = {}) =>
  `Opening ${num(e.opening)} + accrued ${num(e.accrued)} − used ${num(e.used)} − encashed ${num(e.encashed)} − pending ${num(e.pending)}`;

// Quote every cell; prefix text starting with = + - @ so spreadsheets don't run it as a formula.
const csvCell = (v: unknown) => {
  if (typeof v === 'number') return String(v);
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export default function ReportsClient() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { today, rules } = useApp();
  const book: RuleBook = rules.book;
  const monthStart = `${today.slice(0, 7)}-01`;
  const [from, setFromState] = useState(() => searchParams?.get('from') || monthStart);
  const [to, setToState] = useState(() => searchParams?.get('to') || today);
  // The dates the figures on screen belong to, which the two boxes may have moved on from.
  const [shown, setShown] = useState({ from, to });
  const [rows, setRows] = useState<any[]>([]);
  const lunches = [
    shown.from,
    ...book.map((v) => v.from).filter((d) => d > shown.from && d <= shown.to),
  ]
    .map((date) => rulesOn(book, date).lunchMinutes)
    .filter((minutes, i, all) => all.indexOf(minutes) === i);
  const lunchWords =
    lunches.length > 1
      ? 'Worked time excludes lunch.'
      : lunches[0]
        ? `Worked time excludes a ${lunches[0]}-minute lunch.`
        : '';
  const [leaveReport, setLeaveReport] = useState<any>({
    summary: { requested: 0, approved: 0, pending: 0, rejected: 0, approvedDays: 0 },
    requests: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attendanceReportLoaded, setAttendanceReportLoaded] = useState(false);
  const [leaveReportLoaded, setLeaveReportLoaded] = useState(false);
  const reportsRequest = useRef(0);
  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [view, setView] = useState<'summary' | 'attendance' | 'leave'>('summary');
  const [summary, setSummary] = useState<any>(null);
  const [summaryError, setSummaryError] = useState('');
  const [query, setQuery] = useState('');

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

  const isPhone = useIsPhone();
  const showDates = (first: string, last: string) => {
    setFromState(first);
    setToState(last);
    updateSearchParams((n) => {
      n.set('from', first);
      n.set('to', last);
    }, true);
    void load(first, last);
  };

  const load = async (first = from, last = to) => {
    const requestId = ++reportsRequest.current;
    if (first > last) {
      setError('The start date must be on or before the end date.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    const results = await Promise.allSettled([
      get(`/admin/attendance?from=${first}&to=${last}`),
      get(`/admin/leave-report?from=${first}&to=${last}`),
      get(`/admin/leave-attendance-summary?from=${first}&to=${last}`),
    ]);
    if (requestId !== reportsRequest.current) return;
    const [attendance, leave, balances] = results;
    const unavailable: string[] = [];
    if (attendance.status === 'fulfilled') {
      setRows(Array.isArray(attendance.value.records) ? attendance.value.records : []);
      setAttendanceReportLoaded(true);
      setShown({ from: first, to: last });
    } else unavailable.push('attendance report');
    if (leave.status === 'fulfilled') {
      setLeaveReport(leave.value);
      setLeaveReportLoaded(true);
    } else unavailable.push('leave report');
    // The summary has its own error state so it can fail without hiding the rest.
    if (balances.status === 'fulfilled') {
      setSummary(balances.value);
      setSummaryError('');
    } else {
      setSummary(null);
      setSummaryError(
        balances.reason?.message || 'The leave and attendance summary could not be loaded.',
      );
    }
    setError(
      unavailable.length
        ? `Could not refresh the ${unavailable.join(' and ')}. Previously loaded data is retained; retry after checking the date range.`
        : '',
    );
    setLoading(false);
  };

  useEffect(() => {
    void load();
    return () => {
      reportsRequest.current += 1;
    };
  }, []);

  const attended = rows.filter((r) => r.status === 'ON_TIME' || r.status === 'LATE_ENTRY');
  const onTime = rows.filter((r) => r.status === 'ON_TIME').length;
  const late = rows.filter((r) => r.status === 'LATE_ENTRY').length;
  const presentDays = rows.reduce((sum, r) => sum + dayShare(r).present, 0);
  const absent = rows.reduce((sum, r) => sum + dayShare(r).absent, 0);
  const awaitingHr = rows.filter((r) => r.late_review === 'PENDING').length;
  const onLeave = rows.filter((r) => r.status === 'ON_LEAVE').length;
  const wfh = rows.filter((r) => r.check_in_at && isRemoteDay(r)).length;
  const open = attended.filter((r) => !r.check_out_at).length;
  const leaveSummary = leaveReport.summary || {};
  const reportAttendanceRate = rows.length ? Math.round((presentDays / rows.length) * 100) : 0;
  const download = async () => {
    if (exporting || loading) return false;
    setExporting(true);
    setError('');
    try {
      const empMap = new Map<string, any>();
      for (const r of rows as any[]) {
        const key = (r.employee_code || r.full_name || 'UNKNOWN').trim();
        if (!empMap.has(key)) {
          empMap.set(key, {
            full_name: r.full_name || 'Unknown',
            employee_code: r.employee_code || '—',
            onTimePresent: 0,
            latePresent: 0,
            totalPresent: 0,
            totalLeaves: 0,
            leavesGranted: 0,
            wfhDays: 0,
            absentDays: 0,
            totalWorkdays: 0,
          });
        }
        const item = empMap.get(key)!;
        item.totalWorkdays += 1;
        const share = dayShare(r);
        item.totalPresent += share.present;
        item.absentDays += share.absent;
        if (r.status === 'ON_TIME') item.onTimePresent += 1;
        else if (r.status === 'LATE_ENTRY') item.latePresent += 1;
        if (r.check_in_at && isRemoteDay(r)) item.wfhDays += 1;
      }
      if (Array.isArray(leaveReport.requests)) {
        for (const lr of leaveReport.requests as any[]) {
          const key = (lr.employee_code || lr.full_name || 'UNKNOWN').trim();
          if (!empMap.has(key)) {
            empMap.set(key, {
              full_name: lr.full_name || 'Unknown',
              employee_code: lr.employee_code || '—',
              onTimePresent: 0,
              latePresent: 0,
              totalPresent: 0,
              totalLeaves: 0,
              leavesGranted: 0,
              wfhDays: 0,
              absentDays: 0,
              totalWorkdays: 0,
            });
          }
          const item = empMap.get(key)!;
          const days = Number(lr.days) || 1;
          item.totalLeaves += days;
          if (lr.status === 'APPROVED') {
            item.leavesGranted += days;
          }
        }
      }
      const employeeSummaries = Array.from(empMap.values())
        .sort((a, b) => a.full_name.localeCompare(b.full_name))
        .map((emp) => ({
          ...emp,
          attendanceRate:
            emp.totalWorkdays > 0 ? Math.round((emp.totalPresent / emp.totalWorkdays) * 100) : 100,
        }));
      const formattedRows = rows.map((r: any) => ({
        full_name: r.full_name || 'Unknown',
        employee_code: r.employee_code || '—',
        attendance_date: formatDate(r.attendance_date, {
          day: 'numeric',
          month: 'short',
          year: '2-digit',
        }),
        check_in_at: formatTime(r.check_in_at),
        check_out_at: formatTime(r.check_out_at),
        worked: workedLabel(r, book),
        status: r.status || '—',
        late_review: r.late_review,
      }));
      await downloadPdfReport(
        {
          title: `${company.shortName} HRMS · Attendance & Compliance Report`,
          from: shown.from,
          to: shown.to,
          generatedAt: new Date().toLocaleString('en-IN', {
            timeZone: TIME_ZONE,
            dateStyle: 'medium',
            timeStyle: 'short',
          }),
          summary: {
            attended: presentDays,
            onTime,
            late,
            open,
            absent,
            awaitingHr,
            onLeave,
            wfh,
            total: rows.length,
            employeesCount: employeeSummaries.length,
            approvedLeaveDays: leaveSummary.approvedDays || 0,
          },
          employeeSummaries,
          rows: formattedRows,
        },
        `${company.key}-attendance-summary-${shown.from}-${shown.to}.pdf`,
      );
      return true;
    } catch (e: any) {
      setError(e.message || 'The report export could not be prepared.');
      return false;
    } finally {
      setExporting(false);
    }
  };

  const summaryRows: any[] = Array.isArray(summary?.rows) ? summary.rows : [];
  const q = query.trim().toLowerCase();
  const visibleSummary = q
    ? summaryRows.filter((r) => `${r.fullName} ${r.employeeCode}`.toLowerCase().includes(q))
    : summaryRows;

  const downloadSummaryCsv = () => {
    const lines = [
      [
        'Code',
        'Name',
        'Department',
        'EL opening',
        'EL accrued',
        'EL used',
        'EL encashed',
        'EL pending',
        'EL remaining',
        'CL+SL used',
        'CL+SL remaining',
        'Floating used',
        'Floating remaining',
        'Learning used',
        'Learning remaining',
        'Working days',
        'Present',
        'Late',
        'WFH',
        'Half days',
        'Absent',
        'Leave days',
        'Late arrivals waiting for HR',
      ],
      ...visibleSummary.map((r) => [
        r.employeeCode,
        r.fullName,
        r.department,
        dec(r.earned?.opening),
        dec(r.earned?.accrued),
        dec(r.earned?.used),
        dec(r.earned?.encashed),
        dec(r.earned?.pending),
        dec(r.earned?.remaining),
        dec(r.casualSick?.used),
        dec(r.casualSick?.remaining),
        dec(r.floating?.used),
        dec(r.floating?.remaining),
        dec(r.learning?.used),
        dec(r.learning?.remaining),
        dec(r.attendance?.workingDays),
        dec(r.attendance?.present),
        dec(r.attendance?.late),
        dec(r.attendance?.wfh),
        dec(r.attendance?.halfDays),
        dec(r.attendance?.absent),
        dec(r.attendance?.leaveDays),
        dec(r.attendance?.awaitingHr),
      ]),
    ].map((cells) => cells.map(csvCell).join(','));
    // BOM so Excel reads names as UTF-8.
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leave-attendance-summary-${summary?.from || from}-${summary?.to || to}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const count = (n: number) => (loading || !attendanceReportLoaded ? '—' : n);
  const leaveCount = (n?: number) => (loading || !leaveReportLoaded ? '—' : n || 0);
  // The dot carries the status colour; the number stays plain text.
  const stats: [string, number, string?][] = [
    ['Present days', presentDays],
    ['On time', onTime, 'var(--status-green)'],
    ['Late entries', late, 'var(--status-yellow)'],
    ['Open shifts', open, 'var(--sem-info-fg)'],
    ['Absent', absent, 'var(--status-red)'],
    ['On leave', onLeave],
    ['WFH', wfh, 'var(--sem-info-fg)'],
  ];
  const shortDate = (value: string) => formatDate(value, { day: 'numeric', month: 'short' });
  const dateRange = (r: any) =>
    shortDate(r.start_date) + (r.start_date !== r.end_date ? ` to ${shortDate(r.end_date)}` : '');

  return (
    <div className={styles.reportsPage}>
      <PageTitle
        title="Reports"
        action={
          <Button
            icon={Download}
            onClick={() => setExportOpen(true)}
            disabled={loading || !attendanceReportLoaded || !leaveReportLoaded}
          >
            Export report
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
            Retry report
          </button>
        </div>
      )}
      {awaitingHr > 0 && (
        <div className={styles.awaiting} role="status">
          <CircleAlert size={16} />
          <span>
            <b>
              {awaitingHr} late arrival{awaitingHr === 1 ? ' is' : 's are'} waiting for HR.
            </b>{' '}
            Decide before you use this report for payroll.
          </span>
          <Link className="button button-soft button-small" href="/admin/approvals?filter=LATE">
            Review
          </Link>
        </div>
      )}
      {isPhone && <DateBar from={from} to={to} today={today} step="month" onShow={showDates} />}
      <Card className={`${styles.overview} report-filter-card`}>
        <div className="fx-toolbar" hidden={isPhone}>
          <div className="fx-dates">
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
        <div className={styles.stats}>
          {stats.map(([label, value, tone]) => (
            <div className="fx-reading" key={label}>
              <span>
                {tone && <i style={{ '--tone': tone } as React.CSSProperties} aria-hidden="true" />}
                {label}
              </span>
              <b>{count(value)}</b>
            </div>
          ))}
        </div>
        <section className={styles.trend} aria-label="Daily attendance">
          <h2>
            Daily attendance
            <span>
              {loading || !attendanceReportLoaded ? '—' : reportAttendanceRate + '%'} on average
            </span>
          </h2>
          {loading ? (
            <div className="loading-panel">
              <Spinner />
            </div>
          ) : rows.length ? (
            <AttendanceMap rows={rows} />
          ) : (
            <p className="table-message">No attendance is recorded for these dates.</p>
          )}
        </section>
      </Card>
      <Card className={styles.tables}>
        <div className="fx-toolbar">
          <div className="fx-segments" role="group" aria-label="Table to show">
            {(
              [
                ['summary', 'By person'],
                ['attendance', 'Attendance'],
                ['leave', 'Leave'],
              ] as const
            ).map(([key, label]) => (
              <button
                type="button"
                key={key}
                aria-pressed={view === key}
                onClick={() => setView(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {view === 'summary' && (
            <div className="fx-toolbar-end">
              <div className="search-box">
                <Search size={16} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name or code"
                  aria-label="Search leave and attendance summary"
                />
              </div>
              <Button
                variant="soft"
                icon={Download}
                onClick={downloadSummaryCsv}
                disabled={loading || !visibleSummary.length}
              >
                Download CSV
              </Button>
            </div>
          )}
          {view === 'attendance' && (
            <Link className="text-link fx-toolbar-end" href="/admin/attendance">
              Open attendance
            </Link>
          )}
        </div>
        {view === 'summary' &&
          (summaryError ? (
            <div className={styles.inCard}>
              <div className="admin-page-error" role="alert">
                <CircleAlert size={16} />
                <span>{summaryError}</span>
                <button
                  type="button"
                  className="button button-soft button-small"
                  onClick={() => void load()}
                  disabled={loading}
                >
                  Retry summary
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="table-scroll">
                <table aria-label="Leave and attendance summary data" className={styles.numbers}>
                  <thead>
                    <tr>
                      <th scope="col">Person</th>
                      <th scope="col">Earned leave left</th>
                      <th scope="col">Casual and sick left</th>
                      <th scope="col">Floating left</th>
                      <th scope="col">Present</th>
                      <th scope="col">Late</th>
                      <th scope="col">Half days</th>
                      <th scope="col">Absent</th>
                      <th scope="col">Leave days</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr>
                        <td colSpan={9} className="table-message">
                          <Spinner />
                        </td>
                      </tr>
                    ) : visibleSummary.length ? (
                      visibleSummary.map((r) => (
                        <tr key={r.employeeId}>
                          <td>
                            <b>{r.fullName}</b>
                            <small className="table-subline">{r.employeeCode}</small>
                          </td>
                          <td title={elFormula(r.earned)}>{num(r.earned?.remaining)}</td>
                          <td>{num(r.casualSick?.remaining)}</td>
                          <td>{num(r.floating?.remaining)}</td>
                          <td>{num(r.attendance?.present)}</td>
                          <td>{num(r.attendance?.late)}</td>
                          <td>{num(r.attendance?.halfDays)}</td>
                          <td>{num(r.attendance?.absent)}</td>
                          <td>{num(r.attendance?.leaveDays)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={9}>
                          <div className="table-message">
                            {q ? 'No one matches that search.' : 'No people in this report range.'}
                          </div>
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
                ) : visibleSummary.length ? (
                  visibleSummary.map((r) => (
                    <details className={styles.person} key={'mobile-summary-' + r.employeeId}>
                      <summary>
                        <b>{r.fullName}</b>
                        <small>
                          {num(r.attendance?.present)} present, {num(r.attendance?.absent)} absent
                        </small>
                      </summary>
                      <dl className="fx-facts">
                        {[
                          ['Earned leave left', r.earned?.remaining],
                          ['Casual and sick left', r.casualSick?.remaining],
                          ['Floating left', r.floating?.remaining],
                          ['Late', r.attendance?.late],
                          ['Half days', r.attendance?.halfDays],
                          ['Leave days', r.attendance?.leaveDays],
                        ].map(([label, value]) => (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>{num(value)}</dd>
                          </div>
                        ))}
                      </dl>
                      <p>{elFormula(r.earned)}</p>
                    </details>
                  ))
                ) : (
                  <p className="table-message">
                    {q ? 'No one matches that search.' : 'No people in this range.'}
                  </p>
                )}
              </div>
              <p className="fx-foot">
                Balances are as of today. Attendance counts cover {shortDate(summary?.from || from)}{' '}
                to {shortDate(summary?.to || to)}.
              </p>
            </>
          ))}
        {view === 'attendance' && (
          <>
            <div className="table-scroll">
              <table aria-label="Attendance report data">
                <thead>
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col">Date</th>
                    <th scope="col">Check in</th>
                    <th scope="col">Check out</th>
                    <th scope="col">Worked</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="table-message">
                        <Spinner />
                      </td>
                    </tr>
                  ) : rows.length ? (
                    rows.slice(0, 20).map((r) => (
                      <tr key={r.id}>
                        <td>
                          <b className="fx-date">{r.full_name}</b>
                          <small className="table-subline">{r.employee_code}</small>
                        </td>
                        <td>{shortDate(r.attendance_date)}</td>
                        <td>{formatTime(r.check_in_at)}</td>
                        <td>{formatTime(r.check_out_at)}</td>
                        <td>{workedLabel(r, book)}</td>
                        <td>
                          <StatusPill value={r.status} />
                          {r.late_review && (
                            <small className="table-subline">
                              {lateDecisionLabels[r.late_review]}
                            </small>
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6}>
                        <div className="table-message">No records in this report range.</div>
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
              ) : rows.length ? (
                rows.slice(0, 20).map((r) => (
                  <div className="fx-row" key={'mobile-att-report-' + r.id}>
                    <b>{r.full_name}</b>
                    <StatusPill value={r.status} />
                    <p>
                      {shortDate(r.attendance_date)}
                      {r.check_in_at &&
                        `, ${formatTime(r.check_in_at)} to ${r.check_out_at ? formatTime(r.check_out_at) : 'now'}, ${workedLabel(r, book).toLowerCase()}`}
                      {r.late_review && `. ${lateDecisionLabels[r.late_review]}`}
                    </p>
                  </div>
                ))
              ) : (
                <p className="table-message">No records in this range.</p>
              )}
            </div>
            <p className="fx-foot">
              {lunchWords}
              {rows.length > 20 &&
                ` Showing the latest 20 of ${rows.length} records. The PDF export counts all of them.`}
            </p>
          </>
        )}
        {view === 'leave' && (
          <>
            <div className="table-scroll">
              <table aria-label="Leave report data">
                <thead>
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col">Leave</th>
                    <th scope="col">Dates</th>
                    <th scope="col">Days</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="table-message">
                        <Spinner />
                      </td>
                    </tr>
                  ) : leaveReport.requests?.length ? (
                    leaveReport.requests.slice(0, 30).map((r: any) => (
                      <tr key={r.id}>
                        <td>
                          <b className="fx-date">{r.full_name}</b>
                          <small className="table-subline">{r.employee_code}</small>
                        </td>
                        <td>{leaveLabel(r.leave_type)}</td>
                        <td>{dateRange(r)}</td>
                        <td>{num(r.days)}</td>
                        <td>
                          <StatusPill value={r.status} />
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5}>
                        <div className="table-message">No leave requests in this report range.</div>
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
              ) : leaveReport.requests?.length ? (
                leaveReport.requests.slice(0, 30).map((r: any) => (
                  <div className="fx-row" key={'mobile-leave-report-' + r.id}>
                    <b>{r.full_name}</b>
                    <StatusPill value={r.status} />
                    <p>
                      {leaveLabel(r.leave_type)}, {dateRange(r)} ({num(r.days)}{' '}
                      {Number(r.days) === 1 ? 'day' : 'days'})
                    </p>
                  </div>
                ))
              ) : (
                <p className="table-message">No leave requests in this range.</p>
              )}
            </div>
            <p className="fx-foot">
              <span>
                {leaveCount(leaveSummary.requested)} requests: {leaveCount(leaveSummary.approved)}{' '}
                approved, {leaveCount(leaveSummary.pending)} pending.{' '}
                {num(leaveCount(leaveSummary.approvedDays))} days approved in all.
              </span>
              {leaveReport.requests?.length > 30 && (
                <span>Showing the latest 30. The PDF export counts all of them.</span>
              )}
            </p>
          </>
        )}
      </Card>
      {exportOpen && (
        <Modal title="Export report" close={() => setExportOpen(false)}>
          <p className={styles.exportNote}>
            Attendance and leave from {shortDate(from)} to {shortDate(to)} as a PDF, with{' '}
            {rows.length} attendance records.
          </p>
          <div className="form-modal-actions">
            <Button variant="soft" type="button" onClick={() => setExportOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              icon={Download}
              loading={exporting}
              onClick={async () => {
                if (await download()) setExportOpen(false);
              }}
            >
              Download PDF
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
