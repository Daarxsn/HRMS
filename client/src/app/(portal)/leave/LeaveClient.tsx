'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  CalendarHeart,
  Check,
  ChevronDown,
  CircleAlert,
  CircleHelp,
  FileText,
  GraduationCap,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { del, formatDate, get, post } from '@/lib/api';
import { useApp, today } from '@/lib/app-context';
import { Button } from '@/components/ui/Button';
import { Card, CardHeading } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { InlineError } from '@/components/ui/InlineError';
import { PageTitle } from '@/components/ui/PageTitle';
import { Spinner } from '@/components/ui/Spinner';
import { StatusPill } from '@/components/ui/StatusPill';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './leave.module.css';

function EarnedLeaveEncashmentSection({
  notify,
  refresh,
}: {
  notify: (message: string, type?: string) => void;
  refresh?: () => void;
}) {
  const [eligibility, setEligibility] = useState<any>(null);
  const [encashments, setEncashments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [days, setDays] = useState(1);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [elRes, encRes] = await Promise.all([
        get('/leave/encashment/eligibility'),
        get('/leave/encashments'),
      ]);
      setEligibility(elRes);
      setEncashments(encRes?.encashments || []);
      if (elRes?.maxEncashableDays >= 1) {
        setDays((prev) => Math.min(Math.max(1, prev), elRes.maxEncashableDays));
      }
    } catch (e: any) {
      setError(e.message || 'Could not load encashment details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !eligibility?.isEligible) return;
    setSubmitting(true);
    setError('');
    try {
      await post('/leave/encashment', { days: Number(days), reason: reason.trim() || undefined });
      notify(`Encashment request for ${days} Earned Leave day(s) submitted for admin review.`);
      setReason('');
      await loadData();
      if (refresh) refresh();
    } catch (err: any) {
      setError(err.message || 'Could not submit encashment request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className={`${styles.leaveEncashmentCard} leave-encashment-card`}>
      <CardHeading
        title="Earned Leave Encashment"
        subtitle="Eligible employees with 12+ months continuous service can encash accrued Earned Leaves. Casual and Sick leaves are strictly excluded."
        action={
          <span className="policy-chip">
            <BriefcaseBusiness size={14} /> 12-Month Rule
          </span>
        }
      />
      {error && <InlineError>{error}</InlineError>}
      {loading ? (
        <div className={styles.encashmentSpinnerWrap}>
          <Spinner />
        </div>
      ) : (
        <div className="form-stack">
          {eligibility?.isEligible ? (
            <div className={styles.encashmentEligibleBox}>
              <div className={styles.encashmentEligibleHead}>
                <span className={styles.encashmentTenureLabel}>
                  Tenure: {eligibility.tenureMonths} months (Eligible)
                </span>
                <span className={styles.encashmentBalanceMeta}>
                  Available EL: <b>{eligibility.earnedBalance} days</b> · Max encashable now:{' '}
                  <b>{eligibility.maxEncashableDays} days</b>
                </span>
              </div>
              <ValidatedForm onSubmit={handleSubmit} className={styles.encashmentForm}>
                <label className="form-field">
                  <span>Days to encash</span>
                  <input
                    type="number"
                    min="1"
                    max={eligibility.maxEncashableDays}
                    value={days}
                    onChange={(e) => setDays(Number(e.target.value))}
                    required
                  />
                </label>
                <label className="form-field">
                  <span>Note (optional)</span>
                  <input
                    type="text"
                    placeholder="Context for payroll review"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <Button
                  type="submit"
                  loading={submitting}
                  disabled={eligibility.maxEncashableDays < 1}
                  icon={Send}
                >
                  Submit encashment
                </Button>
              </ValidatedForm>
            </div>
          ) : (
            <div className={styles.encashmentIneligibleBox}>
              <p className={styles.encashmentIneligibleText}>
                <b>Not currently eligible for encashment:</b>{' '}
                {eligibility?.tenureMonths < 12
                  ? `Continuous tenure is currently ${eligibility?.tenureMonths || 0} of 12 required months.`
                  : `No available Earned Leave balance to encash (EL balance: ${eligibility?.earnedBalance || 0}, pending: ${eligibility?.pendingDays || 0}).`}
              </p>
            </div>
          )}

          {encashments.length > 0 && (
            <div className={styles.encashmentHistoryWrap}>
              <h3 className={styles.encashmentHistoryTitle}>Your encashment requests</h3>
              <div className="table-scroll">
                <table aria-label="Earned leave encashments">
                  <thead>
                    <tr>
                      <th scope="col">DATES</th>
                      <th scope="col">DAYS</th>
                      <th scope="col">STATUS</th>
                      <th scope="col">REASON / REVIEW NOTE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {encashments.map((item) => (
                      <tr key={item.id}>
                        <td>
                          {formatDate(String(item.created_at).slice(0, 10), {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                        <td>
                          <b>
                            {item.days} day{Number(item.days) === 1 ? '' : 's'}
                          </b>
                        </td>
                        <td>
                          <StatusPill value={item.status} />
                        </td>
                        <td>{item.rejection_reason || item.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

export default function LeaveClient() {
  const { notify, refresh } = useApp();
  const [balances, setBalances] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [withdrawBusy, setWithdrawBusy] = useState<string | number | null>(null);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const leaveRequest = useRef(0);
  const leaveLoaded = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [type, setType] = useState('CASUAL');
  const [startDate, setStart] = useState('');
  const [endDate, setEnd] = useState('');
  const [reason, setReason] = useState('');

  const load = async () => {
    const requestId = ++leaveRequest.current;
    if (!leaveLoaded.current) setLoading(true);
    else setRefreshing(true);
    setLoadError('');
    const results = await Promise.allSettled([get('/leave/balances'), get('/leave')]);
    if (requestId !== leaveRequest.current) return;
    const [balanceResult, requestResult] = results;
    const unavailable: string[] = [];
    if (balanceResult.status === 'fulfilled') setBalances(balanceResult.value.balances || []);
    else unavailable.push('leave balances');
    if (requestResult.status === 'fulfilled') setRequests(requestResult.value.requests || []);
    else unavailable.push('leave requests');
    setLoadError(
      unavailable.length
        ? `Could not refresh ${unavailable.join(' and ')}. Your last available data is retained; retry when the connection is available.`
        : '',
    );
    leaveLoaded.current = true;
    setLoading(false);
    setRefreshing(false);
  };

  useEffect(() => {
    void load();
    return () => {
      leaveRequest.current += 1;
    };
  }, []);

  const sickDays =
    type === 'SICK' && startDate && endDate
      ? Math.round(
          (new Date(`${endDate}T12:00:00`).getTime() -
            new Date(`${startDate}T12:00:00`).getTime()) /
            86400000,
        ) + 1
      : 0;
  const requiresDoctorNote = type === 'SICK' && sickDays >= 3;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!startDate || !endDate) {
      setError('Choose both the first and last day of your leave.');
      return;
    }
    if (endDate < startDate) {
      setError('The last day cannot be before the first day.');
      return;
    }
    if (requiresDoctorNote && !file) {
      setError('Attach a doctor’s note for sick leave of 3 or more consecutive calendar days.');
      return;
    }
    setBusy(true);
    try {
      let attachmentId: string | undefined;
      if (file) {
        const form = new FormData();
        form.append('file', file);
        const upload = await post('/files', form);
        attachmentId = upload.id;
      }
      const result = await post('/leave', { type, startDate, endDate, reason, attachmentId });
      notify(
        result?.emailDelivery?.sent
          ? `Leave request submitted and HR email notification delivered (${result.emailDelivery.sent}).`
          : 'Leave request saved, but the HR email could not be sent. Please contact HR or try again later.',
      );
      setStart('');
      setEnd('');
      setReason('');
      setFile(null);
      await load();
      refresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (id: string | number) => {
    if (!window.confirm('Withdraw this pending leave request?')) return;
    setWithdrawBusy(id);
    setError('');
    try {
      await del(`/leave/${id}`);
      notify('The pending request was withdrawn.');
      await load();
      refresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setWithdrawBusy(null);
    }
  };

  const balanceCards = [
    balances.find((b) => b.type === 'CASUAL'),
    balances.find((b) => b.type === 'EARNED'),
    balances.find((b) => b.type === 'FLOATING'),
  ].filter(Boolean);
  const upcomingLeave = requests
    .filter((r) => r.status === 'APPROVED' && String(r.end_date || r.start_date) >= today)
    .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))
    .slice(0, 3);

  return (
    <>
      <PageTitle
        eyebrow="TIME TO REST & RESET"
        title="Leave & time off"
        description="Your balances, requests and time away—all in one place."
        action={
          <span className="policy-chip">
            <ShieldCheck size={14} /> Clear balances, no surprises
          </span>
        }
      />
      {error && <InlineError>{error}</InlineError>}
      {loadError && (
        <div className="employee-page-error" role="alert">
          <CircleAlert size={16} />
          <span>{loadError}</span>
          <button
            type="button"
            className="button button-soft button-small"
            onClick={() => void load()}
            disabled={loading || refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            {loading || refreshing ? 'Refreshing…' : 'Retry leave data'}
          </button>
        </div>
      )}
      <div className={`${styles.leaveBalanceGrid} leave-balance-grid`}>
        {loading ? (
          <Card className="balance-loading">
            <Spinner />
          </Card>
        ) : (
          balanceCards.map((b, i) => (
            <Card className={`leave-balance-tile leave-balance-${i}`} key={b.type}>
              <div className="leave-tile-top">
                <span>{b.type === 'CASUAL' ? 'Casual + sick' : b.label}</span>
                <span className="leave-tile-icon">
                  {b.type === 'CASUAL' ? (
                    <Sun size={17} />
                  ) : b.type === 'EARNED' ? (
                    <BriefcaseBusiness size={17} />
                  ) : (
                    <CalendarHeart size={17} />
                  )}
                </span>
              </div>
              <div className="leave-tile-value">
                {b.reviewRequired ? 'HR review' : b.remaining}
                <small>{b.reviewRequired ? 'balance provisional' : 'days available'}</small>
              </div>
              <div className="leave-progress">
                <span
                  style={{
                    width: `${b.entitlement ? Math.max(4, Math.min(100, (b.remaining / b.entitlement) * 100)) : 0}%`,
                  }}
                />
              </div>
              <div className="leave-tile-foot">
                <span>{b.used} used</span>
                <span>{b.pending ? `${b.pending} pending` : `${b.accrued} allocated`}</span>
              </div>
              <p className="leave-tile-note">
                {b.type === 'CASUAL'
                  ? 'Shared 8-day annual balance for casual and sick leave.'
                  : b.type === 'EARNED'
                    ? b.reviewRequired
                      ? 'HR review required before using this provisional balance.'
                      : 'Accrues 1 day/month after probation, up to 15 days/year.'
                    : 'For cultural, religious or personal days.'}
              </p>
            </Card>
          ))
        )}
      </div>
      {upcomingLeave.length > 0 && (
        <section className={`${styles.leaveUpcomingStrip} leave-upcoming-strip`}>
          <div className="leave-upcoming-heading">
            <span className="eyebrow">UP NEXT</span>
            <b>Your approved time away</b>
            <small>Planned days already cleared by your approver.</small>
          </div>
          <div className="leave-upcoming-list">
            {upcomingLeave.map((r) => (
              <Link href="/leave" key={r.id} className="leave-upcoming-item">
                <span className="leave-upcoming-date">
                  <b>{formatDate(r.start_date, { day: '2-digit' })}</b>
                  <small>{formatDate(r.start_date, { month: 'short' }).toUpperCase()}</small>
                </span>
                <span>
                  <b>
                    {{
                      CASUAL: 'Casual',
                      SICK: 'Sick',
                      EARNED: 'Earned',
                      FLOATING: 'Floating',
                      LEARNING: 'Learning',
                    }[r.leave_type] || 'Leave'}
                  </b>
                  <small>
                    {r.start_date === r.end_date
                      ? formatDate(r.start_date, { weekday: 'short' })
                      : formatDate(r.start_date, { day: 'numeric', month: 'short' }) +
                        ' – ' +
                        formatDate(r.end_date, { day: 'numeric', month: 'short' })}{' '}
                    · {r.days} day{Number(r.days) === 1 ? '' : 's'}
                  </small>
                </span>
                <ArrowRight size={14} />
              </Link>
            ))}
          </div>
        </section>
      )}
      <div className={`${styles.leaveLayout} leave-layout`}>
        <Card className="leave-form-card">
          <CardHeading title="Request time off" subtitle="Share the dates and a little context." />
          <ValidatedForm className="form-stack leave-request-form" onSubmit={submit}>
            <div className="leave-type-group">
              <div className="form-field">
                <span>Casual + sick</span>
                <div
                  className="leave-type-switch"
                  role="group"
                  aria-label="Casual and sick leave selection"
                >
                  <button
                    type="button"
                    className={type === 'CASUAL' ? 'active' : ''}
                    onClick={() => setType('CASUAL')}
                  >
                    Casual
                  </button>
                  <button
                    type="button"
                    className={type === 'SICK' ? 'active' : ''}
                    onClick={() => setType('SICK')}
                  >
                    Sick
                  </button>
                </div>
                <small className="field-help">
                  Both use the same shared 8-day annual balance. Sick leave of 3+ consecutive
                  calendar days requires a doctor’s note.
                </small>
              </div>
              <div className="form-field">
                <span>Other leave</span>
                <div className="select-wrap">
                  <select
                    aria-label="Other leave type"
                    value={type === 'CASUAL' || type === 'SICK' ? '' : type}
                    onChange={(e) => {
                      if (e.target.value) setType(e.target.value);
                    }}
                  >
                    <option value="" disabled>
                      Choose other leave type…
                    </option>
                    <option value="EARNED">Earned leave</option>
                    <option value="FLOATING">Floating leave</option>
                    <option value="LEARNING">Learning time off (up to 2d/quarter)</option>
                  </select>
                  <ChevronDown size={15} />
                </div>
              </div>
            </div>
            <div className="form-two">
              <label className="form-field">
                <span>First day</span>
                <input
                  aria-label="First day"
                  type="date"
                  value={startDate}
                  min={today}
                  onChange={(e) => setStart(e.target.value)}
                  required
                />
              </label>
              <label className="form-field">
                <span>Last day</span>
                <input
                  aria-label="Last day"
                  type="date"
                  value={endDate}
                  min={startDate || today}
                  onChange={(e) => setEnd(e.target.value)}
                  required
                />
              </label>
            </div>
            <label className="form-field">
              <span>A short note</span>
              <textarea
                aria-label="A short note"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  type === 'LEARNING'
                    ? 'Course title, provider, and learning summary…'
                    : 'What would you like your approver to know?'
                }
                minLength={8}
                maxLength={1000}
                required
              />
            </label>
            {type === 'LEARNING' && (
              <div className="doc-required" style={{ borderColor: 'var(--brand-gold,#DAAF51)' }}>
                <GraduationCap size={16} />
                <span>
                  <b>Learning Time Off</b>
                  <small>
                    Up to 2 days per calendar quarter for professional development, certifications,
                    and conferences. Does not deduct from your personal leave balances.
                  </small>
                </span>
              </div>
            )}
            {requiresDoctorNote && (
              <div className="doc-required">
                <FileText size={16} />
                <span>
                  <b>Doctor’s note required</b>
                  <small>The policy asks for basic documentation for 3+ consecutive days.</small>
                </span>
              </div>
            )}
            <label className="file-drop">
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                onChange={(e) => {
                  const next = e.target.files?.[0] || null;
                  setError('');
                  if (next && next.size > 4 * 1024 * 1024) {
                    setError('Attachments must be 4 MB or smaller.');
                    setFile(null);
                    return;
                  }
                  setFile(next);
                }}
              />
              <span className="file-drop-icon">
                <Plus size={17} />
              </span>
              <span>
                <b>{file ? file.name : 'Add an attachment'}</b>
                <small>
                  {type === 'SICK' && sickDays >= 3
                    ? 'PDF, JPG or PNG · Required'
                    : 'PDF, JPG or PNG · up to 4 MB'}
                </small>
              </span>
              {file ? (
                <button
                  type="button"
                  className="icon-button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setFile(null);
                  }}
                  aria-label="Remove attachment"
                >
                  <X size={16} />
                </button>
              ) : (
                <span className="file-optional">OPTIONAL</span>
              )}
            </label>
            <div className="leave-form-note">
              <CircleHelp size={15} />
              <span>
                Working days are Monday–Saturday. Sundays and listed holidays aren’t deducted from
                your balance.
              </span>
            </div>
            {(startDate || endDate || reason) && (
              <div className="leave-request-preview">
                <div className="leave-request-preview-head">
                  <span className="eyebrow">REQUEST PREVIEW</span>
                  <Check size={15} />
                </div>
                <div className="leave-request-preview-main">
                  <span>
                    <CalendarDays size={16} />
                    <b>
                      {startDate
                        ? formatDate(startDate, { day: 'numeric', month: 'short', year: 'numeric' })
                        : 'Choose your first day'}
                      {endDate
                        ? ' – ' +
                          formatDate(endDate, { day: 'numeric', month: 'short', year: 'numeric' })
                        : ''}
                    </b>
                  </span>
                  <span>
                    <b>
                      {{
                        CASUAL: 'Casual',
                        SICK: 'Sick',
                        EARNED: 'Earned',
                        FLOATING: 'Floating',
                        LEARNING: 'Learning',
                      }[type] || 'Leave'}
                    </b>
                    <small>
                      {reason ? reason.length + ' characters added' : 'Add a short note'}
                    </small>
                  </span>
                </div>
              </div>
            )}
            <Button type="submit" loading={busy} icon={Send}>
              Send leave request
            </Button>
          </ValidatedForm>
        </Card>
        <div className="leave-side">
          <Card className="policy-card">
            <div className="policy-card-icon">
              <ShieldCheck size={18} />
            </div>
            <h3>Time away is time gained.</h3>
            <p>
              We encourage advance notice where you can, and understand that emergencies happen.
            </p>
            <div className="policy-rule">
              <b>01</b>
              <span>
                <strong>Casual + sick</strong>
                <small>Shared 8 days/year. No note for up to 2 consecutive sick days.</small>
              </span>
            </div>
            <div className="policy-rule">
              <b>02</b>
              <span>
                <strong>Earned leave</strong>
                <small>15 days/year entitlement; accrues 1 day/month after probation.</small>
              </span>
            </div>
            <div className="policy-rule">
              <b>03</b>
              <span>
                <strong>Floating days</strong>
                <small>4 days each calendar year for meaningful observances.</small>
              </span>
            </div>
            <div className="policy-rule">
              <b>04</b>
              <span>
                <strong>Learning time off</strong>
                <small>Up to 2 days/quarter for training and certifications.</small>
              </span>
            </div>
          </Card>
          <Card className="leave-help-card">
            <span className="help-leaf">
              <Sun size={18} />
            </span>
            <div>
              <b>Plans change. That’s okay.</b>
              <p>Pending requests can be withdrawn and sent again with new dates.</p>
            </div>
          </Card>
        </div>
      </div>
      <div className="section-head">
        <div>
          <h2>Your requests</h2>
          <p>See what’s coming up and what’s been approved.</p>
        </div>
        <span className="history-count">
          {requests.length} {requests.length === 1 ? 'request' : 'requests'}
        </span>
      </div>
      <Card className="table-card">
        <div className="table-scroll">
          <table aria-label="Your leave request history">
            <thead>
              <tr>
                <th scope="col">LEAVE</th>
                <th scope="col">DATES</th>
                <th scope="col">DAYS</th>
                <th scope="col">REQUESTED</th>
                <th scope="col">STATUS</th>
                <th scope="col">ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="table-message">
                    <Spinner />
                  </td>
                </tr>
              ) : requests.length ? (
                requests.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <b>
                        {{
                          CASUAL: 'Casual leave',
                          SICK: 'Sick leave',
                          EARNED: 'Earned leave',
                          FLOATING: 'Floating leave',
                          LEARNING: 'Learning time off',
                        }[r.leave_type] || r.leave_type}
                      </b>
                      {r.attachment_name && (
                        <small className="table-subline">
                          <FileText size={12} /> {r.attachment_name}
                        </small>
                      )}
                    </td>
                    <td>
                      {formatDate(r.start_date, { day: 'numeric', month: 'short' })}
                      {r.start_date !== r.end_date
                        ? ` – ${formatDate(r.end_date, { day: 'numeric', month: 'short' })}`
                        : ''}
                    </td>
                    <td>{r.days}</td>
                    <td>
                      {formatDate(String(r.created_at).slice(0, 10), {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </td>
                    <td>
                      <StatusPill value={r.status} />
                    </td>
                    <td>
                      {r.status === 'PENDING' && (
                        <button
                          className="table-action"
                          disabled={withdrawBusy === r.id || busy}
                          onClick={() => withdraw(r.id)}
                        >
                          {withdrawBusy === r.id ? 'Withdrawing…' : 'Withdraw'}
                        </button>
                      )}
                      {r.reviewer_note && (
                        <span className="table-note" title={r.reviewer_note}>
                          <CircleHelp size={14} />
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6}>
                    <div className="table-message">
                      No leave requests yet. When you’re ready, your first request starts above.
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="mobile-request-list">
        {loading ? (
          <Card className="mobile-request-empty">
            <Spinner />
          </Card>
        ) : requests.length ? (
          requests.map((r) => (
            <Card className="mobile-request-card" key={'mobile-' + r.id}>
              <div className="mobile-request-card-top">
                <span className="mobile-request-date">
                  <b>{formatDate(r.start_date, { day: '2-digit' })}</b>
                  <small>{formatDate(r.start_date, { month: 'short' }).toUpperCase()}</small>
                </span>
                <div>
                  <b>
                    {{
                      CASUAL: 'Casual leave',
                      SICK: 'Sick leave',
                      EARNED: 'Earned leave',
                      FLOATING: 'Floating leave',
                      LEARNING: 'Learning time off',
                    }[r.leave_type] || r.leave_type}
                  </b>
                  <small>
                    {r.start_date === r.end_date
                      ? formatDate(r.start_date, { weekday: 'short' })
                      : formatDate(r.start_date, { day: 'numeric', month: 'short' }) +
                        ' – ' +
                        formatDate(r.end_date, { day: 'numeric', month: 'short' })}
                  </small>
                </div>
                <StatusPill value={r.status} />
              </div>
              <div className="mobile-request-card-meta">
                <span>
                  <b>{r.days}</b> day{Number(r.days) === 1 ? '' : 's'}
                </span>
                <span>
                  Requested{' '}
                  {formatDate(String(r.created_at).slice(0, 10), {
                    day: 'numeric',
                    month: 'short',
                  })}
                </span>
              </div>
              {r.reviewer_note && (
                <div className="mobile-request-note">
                  <CircleHelp size={14} />
                  <span>{r.reviewer_note}</span>
                </div>
              )}
              {r.status === 'PENDING' && (
                <button
                  className="mobile-request-action"
                  disabled={withdrawBusy === r.id || busy}
                  onClick={() => withdraw(r.id)}
                >
                  {withdrawBusy === r.id ? 'Withdrawing…' : 'Withdraw request'}
                </button>
              )}
            </Card>
          ))
        ) : (
          <EmptyState
            icon={CalendarDays}
            title="No leave requests yet."
            body="Your submitted requests will appear here."
          />
        )}
      </div>
      <EarnedLeaveEncashmentSection notify={notify} refresh={load} />
    </>
  );
}
