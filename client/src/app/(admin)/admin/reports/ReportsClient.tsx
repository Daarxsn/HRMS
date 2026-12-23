'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CircleAlert, Download, Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { formatDate, formatMinutes, formatTime, get } from '@/lib/api';
import { today } from '@/lib/app-context';
import { downloadPdfReport } from '@/lib/pdf-report';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { PageTitle } from '@/components/ui/PageTitle';
import { Spinner } from '@/components/ui/Spinner';
import { dayShare, lateDecisionLabels } from '@/lib/attendance-day';
import { StatusPill } from '@/components/ui/StatusPill';
import styles from './reports.module.css';

// Fixed 30-minute lunch is deducted from completed shifts.
const workedMinutes = (r: any) =>
  Math.max(
    0,
    Math.round((new Date(r.check_out_at).getTime() - new Date(r.check_in_at).getTime()) / 60000) -
      30,
  );

const LEAVE_LABELS: Record<string, string> = {
  CASUAL: 'Casual + sick',
  SICK: 'Casual + sick',
  EARNED: 'Earned',
  FLOATING: 'Floating',
  LEARNING: 'Learning',
};
// Falls back to the raw type: a leave type with no label should show itself rather than be
// silently filed under another category.
const leaveLabel = (type: string) => LEAVE_LABELS[type] ?? type;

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
  const monthStart = `${today.slice(0, 7)}-01`;
  const [from, setFromState] = useState(() => searchParams?.get('from') || monthStart);
  const [to, setToState] = useState(() => searchParams?.get('to') || today);
  const [rows, setRows] = useState<any[]>([]);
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

  const load = async () => {
    const requestId = ++reportsRequest.current;
    if (from > to) {
      setError('The start date must be on or before the end date.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    const results = await Promise.allSettled([
      get(`/admin/attendance?from=${from}&to=${to}`),
      get(`/admin/leave-report?from=${from}&to=${to}`),
      get(`/admin/leave-attendance-summary?from=${from}&to=${to}`),
    ]);
    if (requestId !== reportsRequest.current) return;
    const [attendance, leave, balances] = results;
    const unavailable: string[] = [];
    if (attendance.status === 'fulfilled') {
      setRows(Array.isArray(attendance.value.records) ? attendance.value.records : []);
      setAttendanceReportLoaded(true);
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
  const wfh = rows.filter((r) => r.status === 'WFH').length;
  const open = attended.filter((r) => !r.check_out_at).length;
  const leaveSummary = leaveReport.summary || {};
  const reportAttendanceRate = rows.length ? Math.round((presentDays / rows.length) * 100) : 0;
  const trendDates = [...new Set(rows.map((r) => String(r.attendance_date || '')).filter(Boolean))]
    .sort()
    .slice(-14);
  const attendanceTrend = trendDates.map((date) => {
    const dayRows = rows.filter((r) => r.attendance_date === date);
    const presentDay = dayRows.reduce((sum, r) => sum + dayShare(r).present, 0);
    return {
      date,
      rate: dayRows.length ? Math.round((presentDay / dayRows.length) * 100) : 0,
      present: presentDay,
      total: dayRows.length,
    };
  });

  const download = async () => {
    if (exporting || loading) return false;
    setExporting(true);
    setError('');
    try {
      if (from > to) throw new Error('The start date must be on or before the end date.');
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
        else if (r.status === 'WFH') {
          item.wfhDays += 1;
          item.totalPresent += 1;
        }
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
        worked: r.check_out_at
          ? formatMinutes(workedMinutes(r))
          : r.check_in_at
            ? 'In progress'
            : '—',
        status: r.status || '—',
        late_review: r.late_review,
      }));
      downloadPdfReport(
        {
          title: 'Falchion HRMS · Attendance & Compliance Report',
          from,
          to,
          generatedAt: new Date().toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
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
        `falchion-attendance-summary-${from}-${to}.pdf`,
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
  // Status colours sit on the dot; the number stays plain text.
  const stats: [string, number, string][] = [
    ['PRESENT DAYS', presentDays, styles.neutral],
    ['ON TIME', onTime, styles.ok],
    ['LATE ENTRIES', late, styles.warn],
    ['OPEN SHIFTS', open, styles.info],
    ['ABSENT', absent, styles.bad],
    ['ON LEAVE', onLeave, styles.neutral],
    ['WFH', wfh, styles.info],
  ];

  return (
    <div className={styles.reportsPage}>
      <PageTitle
        eyebrow="ATTENDANCE & LEAVE"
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
      <Card className={`${styles.filter} report-filter-card`}>
        <label>
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <Button size="small" variant="soft" onClick={load}>
          Apply
        </Button>
      </Card>
      <Card className={styles.stats}>
        {stats.map(([label, value, tone]) => (
          <div key={label}>
            <span className={styles.label}>
              <i className={`${styles.dot} ${tone}`} aria-hidden="true" />
              {label}
            </span>
            <b>{count(value)}</b>
          </div>
        ))}
      </Card>
      <Card className={styles.trend}>
        <div className={styles.trendHead}>
          <h2>Attendance trend</h2>
          <span>
            {loading || !attendanceReportLoaded ? '—' : reportAttendanceRate + '%'} average
          </span>
        </div>
        {loading ? (
          <div className={styles.trendEmpty}>
            <Spinner />
          </div>
        ) : attendanceTrend.length ? (
          <div className={styles.bars}>
            {attendanceTrend.map((day) => (
              <div
                className={styles.col}
                key={day.date}
                title={`${day.present} of ${day.total} present`}
              >
                <span>{day.rate}%</span>
                <div className={styles.bar}>
                  <i style={{ height: Math.max(8, day.rate) + '%' }} />
                </div>
                <small>{formatDate(day.date, { day: '2-digit', month: 'short' })}</small>
              </div>
            ))}
          </div>
        ) : (
          <div className={styles.trendEmpty}>
            Choose a wider reporting range to see a daily trend.
          </div>
        )}
      </Card>
      <div className="section-head">
        <div>
          <h2>Leave & attendance summary</h2>
          <p>
            Balances are as of today. Attendance counts cover{' '}
            {formatDate(summary?.from || from, { day: 'numeric', month: 'short' })} to{' '}
            {formatDate(summary?.to || to, { day: 'numeric', month: 'short' })}.
          </p>
        </div>
      </div>
      {summaryError ? (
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
      ) : (
        <>
          <div className={styles.summaryTools}>
            <div className="search-box">
              <Search size={15} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name or code…"
                aria-label="Search leave and attendance summary"
              />
            </div>
            <Button
              size="small"
              variant="soft"
              icon={Download}
              onClick={downloadSummaryCsv}
              disabled={loading || !visibleSummary.length}
            >
              Download CSV
            </Button>
          </div>
          <Card className={`table-card ${styles.summaryCard}`}>
            <div className="table-scroll">
              <table aria-label="Leave and attendance summary data">
                <thead>
                  <tr>
                    <th scope="col">PERSON</th>
                    <th scope="col" className={styles.num}>
                      EL LEFT
                    </th>
                    <th scope="col" className={styles.num}>
                      CL + SL LEFT
                    </th>
                    <th scope="col" className={styles.num}>
                      FLOATING LEFT
                    </th>
                    <th scope="col" className={styles.num}>
                      PRESENT
                    </th>
                    <th scope="col" className={styles.num}>
                      LATE
                    </th>
                    <th scope="col" className={styles.num}>
                      HALF DAYS
                    </th>
                    <th scope="col" className={styles.num}>
                      ABSENT
                    </th>
                    <th scope="col" className={styles.num}>
                      LEAVE DAYS
                    </th>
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
                          <div className="person-cell">
                            <span>
                              <b>{r.fullName}</b>
                              <small>{r.employeeCode}</small>
                            </span>
                          </div>
                        </td>
                        <td className={styles.num} title={elFormula(r.earned)}>
                          {num(r.earned?.remaining)}
                        </td>
                        <td className={styles.num}>{num(r.casualSick?.remaining)}</td>
                        <td className={styles.num}>{num(r.floating?.remaining)}</td>
                        <td className={styles.num}>{num(r.attendance?.present)}</td>
                        <td className={styles.num}>{num(r.attendance?.late)}</td>
                        <td className={styles.num}>{num(r.attendance?.halfDays)}</td>
                        <td className={styles.num}>{num(r.attendance?.absent)}</td>
                        <td className={styles.num}>{num(r.attendance?.leaveDays)}</td>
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
          </Card>
          <div className="mobile-report-list">
            {loading ? (
              <Card className="mobile-request-empty">
                <Spinner />
              </Card>
            ) : visibleSummary.length ? (
              visibleSummary.map((r) => (
                <Card className="mobile-report-card" key={'mobile-summary-' + r.employeeId}>
                  <div className="mobile-report-card-top">
                    <div className="person-cell">
                      <span>
                        <b>{r.fullName}</b>
                        <small>{r.employeeCode}</small>
                      </span>
                    </div>
                  </div>
                  <div className="mobile-report-grid">
                    <span>
                      <small>EL LEFT</small>
                      <b>{num(r.earned?.remaining)}</b>
                    </span>
                    <span>
                      <small>CL + SL LEFT</small>
                      <b>{num(r.casualSick?.remaining)}</b>
                    </span>
                    <span>
                      <small>FLOATING LEFT</small>
                      <b>{num(r.floating?.remaining)}</b>
                    </span>
                    <span>
                      <small>PRESENT</small>
                      <b>{num(r.attendance?.present)}</b>
                    </span>
                    <span>
                      <small>LATE</small>
                      <b>{num(r.attendance?.late)}</b>
                    </span>
                    <span>
                      <small>HALF DAYS</small>
                      <b>{num(r.attendance?.halfDays)}</b>
                    </span>
                    <span>
                      <small>ABSENT</small>
                      <b>{num(r.attendance?.absent)}</b>
                    </span>
                    <span>
                      <small>LEAVE DAYS</small>
                      <b>{num(r.attendance?.leaveDays)}</b>
                    </span>
                  </div>
                  <p className={styles.elNote}>{elFormula(r.earned)}</p>
                </Card>
              ))
            ) : (
              <Card className={styles.emptyCard}>
                {q ? 'No one matches that search.' : 'No people in this range.'}
              </Card>
            )}
          </div>
        </>
      )}
      <div className="section-head">
        <div>
          <h2>Attendance report</h2>
          <p>Worked time excludes a 30-minute lunch.</p>
        </div>
        <Link className="text-link" href="/admin/attendance">
          Open attendance management
        </Link>
      </div>
      <Card className="table-card report-attendance-table">
        <div className="table-scroll">
          <table aria-label="Attendance report data">
            <thead>
              <tr>
                <th scope="col">PERSON</th>
                <th scope="col">DATE</th>
                <th scope="col">CHECK IN</th>
                <th scope="col">CHECK OUT</th>
                <th scope="col">WORKED</th>
                <th scope="col">STATUS</th>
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
                      <div className="person-cell">
                        <span>
                          <b>{r.full_name}</b>
                          <small>{r.employee_code}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      {formatDate(r.attendance_date, {
                        day: 'numeric',
                        month: 'short',
                        year: '2-digit',
                      })}
                    </td>
                    <td>{formatTime(r.check_in_at)}</td>
                    <td>{formatTime(r.check_out_at)}</td>
                    <td>{r.check_out_at ? formatMinutes(workedMinutes(r)) : 'In progress'}</td>
                    <td>
                      <StatusPill value={r.status} />
                      {r.late_review && (
                        <span className="correction-mark">{lateDecisionLabels[r.late_review]}</span>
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
      </Card>
      <div className="mobile-report-list">
        {loading ? (
          <Card className="mobile-request-empty">
            <Spinner />
          </Card>
        ) : rows.length ? (
          rows.slice(0, 20).map((row) => (
            <Card className="mobile-report-card" key={'mobile-att-report-' + row.id}>
              <div className="mobile-report-card-top">
                <div className="person-cell">
                  <span>
                    <b>{row.full_name}</b>
                    <small>{row.employee_code}</small>
                  </span>
                </div>
                <StatusPill value={row.status} />
              </div>
              {row.late_review && (
                <span className="correction-mark">{lateDecisionLabels[row.late_review]}</span>
              )}
              <div className="mobile-report-grid">
                <span>
                  <small>DATE</small>
                  <b>
                    {formatDate(row.attendance_date, {
                      day: 'numeric',
                      month: 'short',
                      year: '2-digit',
                    })}
                  </b>
                </span>
                <span>
                  <small>CHECK IN</small>
                  <b>{formatTime(row.check_in_at)}</b>
                </span>
                <span>
                  <small>CHECK OUT</small>
                  <b>{formatTime(row.check_out_at)}</b>
                </span>
                <span>
                  <small>WORKED</small>
                  <b>{row.check_out_at ? formatMinutes(workedMinutes(row)) : 'In progress'}</b>
                </span>
              </div>
            </Card>
          ))
        ) : (
          <Card className={styles.emptyCard}>No records in this range.</Card>
        )}
      </div>
      {rows.length > 20 && (
        <p className={styles.note}>
          Showing the latest 20 of {rows.length} records. The PDF export includes all of them.
        </p>
      )}
      <div className="section-head">
        <div>
          <h2>Leave & time off</h2>
          <p>
            {leaveCount(leaveSummary.requested)} requests · {leaveCount(leaveSummary.approved)}{' '}
            approved · {leaveCount(leaveSummary.pending)} pending ·{' '}
            {leaveCount(leaveSummary.approvedDays)} days approved
          </p>
        </div>
      </div>
      <Card className="table-card report-leave-card">
        <div className="table-scroll">
          <table aria-label="Leave report data">
            <thead>
              <tr>
                <th scope="col">PERSON</th>
                <th scope="col">LEAVE</th>
                <th scope="col">DATES</th>
                <th scope="col">DAYS</th>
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
              ) : leaveReport.requests?.length ? (
                leaveReport.requests.slice(0, 30).map((r: any) => (
                  <tr key={r.id}>
                    <td>
                      <div className="person-cell">
                        <span>
                          <b>{r.full_name}</b>
                          <small>{r.employee_code}</small>
                        </span>
                      </div>
                    </td>
                    <td>{leaveLabel(r.leave_type)}</td>
                    <td>
                      {formatDate(r.start_date, { day: 'numeric', month: 'short' })}
                      {r.start_date !== r.end_date
                        ? ` – ${formatDate(r.end_date, { day: 'numeric', month: 'short' })}`
                        : ''}
                    </td>
                    <td>{r.days}</td>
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
      </Card>
      <div className="mobile-report-list">
        {loading ? (
          <Card className="mobile-request-empty">
            <Spinner />
          </Card>
        ) : leaveReport.requests?.length ? (
          leaveReport.requests.slice(0, 30).map((row: any) => (
            <Card className="mobile-report-card" key={'mobile-leave-report-' + row.id}>
              <div className="mobile-report-card-top">
                <div className="person-cell">
                  <span>
                    <b>{row.full_name}</b>
                    <small>{row.employee_code}</small>
                  </span>
                </div>
                <StatusPill value={row.status} />
              </div>
              <div className="mobile-report-leave-main">
                <b>{leaveLabel(row.leave_type)}</b>
                <span>
                  {formatDate(row.start_date, { day: 'numeric', month: 'short' })}
                  {row.start_date !== row.end_date
                    ? ' – ' + formatDate(row.end_date, { day: 'numeric', month: 'short' })
                    : ''}
                </span>
              </div>
              <div className="mobile-report-grid">
                <span>
                  <small>DAYS</small>
                  <b>{row.days}</b>
                </span>
                <span>
                  <small>REQUESTED</small>
                  <b>
                    {row.created_at
                      ? formatDate(String(row.created_at).slice(0, 10), {
                          day: 'numeric',
                          month: 'short',
                        })
                      : '—'}
                  </b>
                </span>
              </div>
            </Card>
          ))
        ) : (
          <Card className={styles.emptyCard}>No leave requests in this range.</Card>
        )}
      </div>
      {exportOpen && (
        <Modal title="Export report" close={() => setExportOpen(false)}>
          <p className={styles.exportNote}>
            Attendance and leave records as a PDF, {from} to {to} ({rows.length} attendance
            records).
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
