'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CalendarDays,
  Check,
  CircleAlert,
  Clock3,
  Download,
  FileText,
  Filter,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { formatDate, formatMinutes, formatTime, get, initials } from '@/lib/api';
import { today } from '@/lib/app-context';
import { downloadPdfReport } from '@/lib/pdf-report';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { PageTitle } from '@/components/ui/PageTitle';
import { Spinner } from '@/components/ui/Spinner';
import { StatusPill } from '@/components/ui/StatusPill';
import styles from './reports.module.css';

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
    ]);
    if (requestId !== reportsRequest.current) return;
    const [attendance, leave] = results;
    const unavailable: string[] = [];
    if (attendance.status === 'fulfilled') {
      setRows(Array.isArray(attendance.value.records) ? attendance.value.records : []);
      setAttendanceReportLoaded(true);
    } else unavailable.push('attendance report');
    if (leave.status === 'fulfilled') {
      setLeaveReport(leave.value);
      setLeaveReportLoaded(true);
    } else unavailable.push('leave report');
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
  const absent = rows.filter((r) => r.status === 'ABSENT').length;
  const onLeave = rows.filter((r) => r.status === 'ON_LEAVE').length;
  const wfh = rows.filter((r) => r.status === 'WFH').length;
  const open = attended.filter((r) => !r.check_out_at).length;
  const leaveSummary = leaveReport.summary || {};
  const reportAttendanceRate = rows.length ? Math.round((attended.length / rows.length) * 100) : 0;
  const reportOnTimeRate = attended.length ? Math.round((onTime / attended.length) * 100) : 0;
  const trendDates = [...new Set(rows.map((r) => String(r.attendance_date || '')).filter(Boolean))]
    .sort()
    .slice(-14);
  const attendanceTrend = trendDates.map((date) => {
    const dayRows = rows.filter((r) => r.attendance_date === date);
    const presentDay = dayRows.filter((r) => ['ON_TIME', 'LATE_ENTRY'].includes(r.status)).length;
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
        if (r.status === 'ON_TIME') {
          item.onTimePresent += 1;
          item.totalPresent += 1;
        } else if (r.status === 'LATE_ENTRY') {
          item.latePresent += 1;
          item.totalPresent += 1;
        } else if (r.status === 'WFH') {
          item.wfhDays += 1;
          item.totalPresent += 1;
        } else if (r.status === 'ABSENT') {
          item.absentDays += 1;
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
          ? formatMinutes(
              Math.max(
                0,
                Math.round(
                  (new Date(r.check_out_at).getTime() - new Date(r.check_in_at).getTime()) / 60000,
                ) - 30,
              ),
            )
          : r.check_in_at
            ? 'In progress'
            : '—',
        status: r.status || '—',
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
            attended: attended.length,
            onTime,
            late,
            open,
            absent,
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

  return (
    <div className={styles.reportsPage}>
      <PageTitle
        eyebrow="CLEAR RECORDS, USEFUL CONTEXT"
        title="Reports"
        description="Attendance and leave reporting for administrators."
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
      <Card className={`${styles.filterCard} report-filter-card`}>
        <div className="report-filter-copy">
          <span className="report-filter-icon">
            <Activity size={18} />
          </span>
          <div>
            <b>Reporting period</b>
            <small>Attendance and leave · private to administrators</small>
          </div>
        </div>
        <div className="report-filter-controls">
          <label>
            <span>FROM</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <ArrowRight size={15} />
          <label>
            <span>TO</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <Button size="small" variant="soft" icon={Filter} onClick={load}>
            Apply
          </Button>
        </div>
      </Card>
      <div className={`${styles.executiveStrip} report-executive-strip`}>
        <div>
          <span className="eyebrow">ATTENDANCE RATE</span>
          <b>{loading || !attendanceReportLoaded ? '—' : reportAttendanceRate + '%'}</b>
          <small>of records present</small>
        </div>
        <div>
          <span className="eyebrow">ON-TIME RATE</span>
          <b>{loading || !attendanceReportLoaded ? '—' : reportOnTimeRate + '%'}</b>
          <small>of attended days</small>
        </div>
        <div>
          <span className="eyebrow">OPEN SHIFTS</span>
          <b>{loading || !attendanceReportLoaded ? '—' : open}</b>
          <small>still in progress</small>
        </div>
        <div>
          <span className="eyebrow">LEAVE DAYS</span>
          <b>{loading || !leaveReportLoaded ? '—' : leaveSummary.approvedDays || 0}</b>
          <small>approved in range</small>
        </div>
      </div>
      <Card className={`${styles.trendCard} report-trend-card`}>
        <div className="report-trend-heading">
          <div>
            <span className="eyebrow">14-DAY SIGNAL</span>
            <h2>Attendance trend</h2>
            <p>How much of the selected range was recorded as present each day.</p>
          </div>
          <div className="report-trend-score">
            <b>{loading || !attendanceReportLoaded ? '—' : reportAttendanceRate + '%'}</b>
            <small>range average</small>
          </div>
        </div>
        {loading ? (
          <div className="report-trend-loading">
            <Spinner />
          </div>
        ) : attendanceTrend.length ? (
          <div className="report-trend-bars">
            {attendanceTrend.map((day) => (
              <div className="report-trend-col" key={day.date}>
                <div className="report-trend-value">{day.rate}%</div>
                <div className="report-trend-bar">
                  <i style={{ height: Math.max(8, day.rate) + '%' }} />
                </div>
                <small>{formatDate(day.date, { day: '2-digit', month: 'short' })}</small>
              </div>
            ))}
          </div>
        ) : (
          <div className="report-trend-empty">
            Choose a wider reporting range to see a daily trend.
          </div>
        )}
      </Card>
      <div className="report-metrics">
        <Card>
          <span className="report-metric-icon metric-blue">
            <FileText size={17} />
          </span>
          <small>PRESENT DAYS</small>
          <b>{loading || !attendanceReportLoaded ? '—' : attended.length}</b>
        </Card>
        <Card>
          <span className="report-metric-icon metric-green">
            <Check size={17} />
          </span>
          <small>ON TIME</small>
          <b>{loading || !attendanceReportLoaded ? '—' : onTime}</b>
        </Card>
        <Card>
          <span className="report-metric-icon metric-rose">
            <Clock3 size={17} />
          </span>
          <small>LATE ENTRIES</small>
          <b>{loading || !attendanceReportLoaded ? '—' : late}</b>
        </Card>
        <Card>
          <span className="report-metric-icon metric-gold">
            <Timer size={17} />
          </span>
          <small>OPEN SHIFTS</small>
          <b>{loading || !attendanceReportLoaded ? '—' : open}</b>
        </Card>
      </div>
      <div className="report-status-summary">
        <span>
          ABSENT <b>{loading || !attendanceReportLoaded ? '—' : absent}</b>
        </span>
        <span>
          ON LEAVE <b>{loading || !attendanceReportLoaded ? '—' : onLeave}</b>
        </span>
        <span>
          WFH <b>{loading || !attendanceReportLoaded ? '—' : wfh}</b>
        </span>
        <span>
          TOTAL WORKDAYS <b>{loading || !attendanceReportLoaded ? '—' : rows.length}</b>
        </span>
      </div>
      <div className="section-head">
        <div>
          <h2>Attendance report</h2>
          <p>
            {from} — {to} · Fixed 30-minute lunch deducted from completed shifts.
          </p>
        </div>
        <Link className="text-link" href="/admin/attendance">
          Open attendance management <ArrowRight size={15} />
        </Link>
      </div>
      <Card className="table-card">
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
                        <span className="avatar avatar-table">{initials(r.full_name)}</span>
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
                    <td>
                      {r.check_out_at
                        ? formatMinutes(
                            Math.max(
                              0,
                              Math.round(
                                (new Date(r.check_out_at).getTime() -
                                  new Date(r.check_in_at).getTime()) /
                                  60000,
                              ) - 30,
                            ),
                          )
                        : 'In progress'}
                    </td>
                    <td>
                      <StatusPill value={r.status} />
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
        {rows.length > 20 && (
          <div className="table-bottom">
            Showing the latest 20 of {rows.length} records. The PDF export includes every record in
            the selected range.
          </div>
        )}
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
                  <span className="avatar avatar-table">{initials(row.full_name)}</span>
                  <span>
                    <b>{row.full_name}</b>
                    <small>{row.employee_code}</small>
                  </span>
                </div>
                <StatusPill value={row.status} />
              </div>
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
                  <b>
                    {row.check_out_at
                      ? formatMinutes(
                          Math.max(
                            0,
                            Math.round(
                              (new Date(row.check_out_at).getTime() -
                                new Date(row.check_in_at).getTime()) /
                                60000,
                            ) - 30,
                          ),
                        )
                      : 'In progress'}
                  </b>
                </span>
              </div>
            </Card>
          ))
        ) : (
          <EmptyState
            icon={FileText}
            title="No records in this range."
            body="Adjust the reporting period and apply again."
          />
        )}
      </div>
      <div className="section-head">
        <div>
          <h2>Leave & time off</h2>
          <p>Approved, pending and rejected leave requests in the selected period.</p>
        </div>
        <span className="history-count">
          {loading || !leaveReportLoaded ? '—' : leaveSummary.requested || 0} requests
        </span>
      </div>
      <Card className="report-leave-card">
        <div className="report-leave-summary">
          <div className="summary-box">
            <small>REQUESTED</small>
            <b>{loading ? '—' : leaveSummary.requested || 0}</b>
          </div>
          <div className="summary-box">
            <small>APPROVED</small>
            <b>{loading ? '—' : leaveSummary.approved || 0}</b>
          </div>
          <div className="summary-box">
            <small>PENDING</small>
            <b>{loading ? '—' : leaveSummary.pending || 0}</b>
          </div>
          <div className="summary-box">
            <small>APPROVED DAYS</small>
            <b>{loading || !leaveReportLoaded ? '—' : leaveSummary.approvedDays || 0}</b>
          </div>
        </div>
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
                        <span className="avatar avatar-table">{initials(r.full_name)}</span>
                        <span>
                          <b>{r.full_name}</b>
                          <small>{r.employee_code}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      {r.leave_type === 'CASUAL' || r.leave_type === 'SICK'
                        ? 'Casual + sick'
                        : r.leave_type === 'EARNED'
                          ? 'Earned'
                          : 'Floating'}
                    </td>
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
                  <span className="avatar avatar-table">{initials(row.full_name)}</span>
                  <span>
                    <b>{row.full_name}</b>
                    <small>{row.employee_code}</small>
                  </span>
                </div>
                <StatusPill value={row.status} />
              </div>
              <div className="mobile-report-leave-main">
                <b>
                  {row.leave_type === 'CASUAL' || row.leave_type === 'SICK'
                    ? 'Casual + sick'
                    : row.leave_type === 'EARNED'
                      ? 'Earned'
                      : 'Floating'}
                </b>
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
          <EmptyState
            icon={CalendarDays}
            title="No leave requests in this range."
            body="Approved and pending requests will appear here."
          />
        )}
      </div>
      <div className="report-privacy">
        <ShieldCheck size={16} />
        <span>
          Attendance exports contain verification details for audit review. Personal data remains
          administrator-only.
        </span>
      </div>
      {exportOpen && (
        <Modal
          title="Export a workplace report"
          subtitle="Download the current administrator report as an official PDF document."
          close={() => setExportOpen(false)}
        >
          <div className="export-preview">
            <div>
              <span className="eyebrow">READY TO EXPORT</span>
              <b>Attendance + leave records</b>
              <small>
                {from} → {to} · {rows.length} attendance records
              </small>
            </div>
            <span className="export-preview-icon">
              <FileText size={19} />
            </span>
          </div>
          <div className="export-field-grid">
            <div>
              <span>FROM</span>
              <b>{from}</b>
            </div>
            <div>
              <span>TO</span>
              <b>{to}</b>
            </div>
            <div>
              <span>FORMAT</span>
              <b>PDF</b>
            </div>
            <div>
              <span>ACCESS</span>
              <b>Admin only</b>
            </div>
          </div>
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
