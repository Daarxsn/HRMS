'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  CircleAlert,
  CircleHelp,
  FileText,
  Paperclip,
  RefreshCw,
  Send,
  UserPlus,
  X,
} from 'lucide-react';
import { dayRange, del, formatDate, get, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { useAsk, useIsPhone } from '@/lib/phone';
import { Button } from '@/components/ui/Button';
import { Card, CardHeading } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { RulesCard } from '@/components/ui/RulesCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { InlineError } from '@/components/ui/InlineError';
import { leaveLabel } from '@/lib/words';
import type { CompanyRules } from '@/lib/rules';
import { days as inDays } from '@/lib/rule-words';
import { PageTitle } from '@/components/ui/PageTitle';
import { Spinner } from '@/components/ui/Spinner';
import { StatusPill } from '@/components/ui/StatusPill';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { Rolling } from '@/components/ui/Rolling';
import { BreakPlanner, type BreakPart } from './BreakPlanner';
import { LeaveCalendar } from './LeaveCalendar';
import styles from './leave.module.css';

// Balances and day counts can be halves (4.5): show at most one decimal, drop a trailing .0.
const fmt = (n: unknown) => {
  const v = Number(n);
  return Number.isFinite(v) ? String(Math.round(v * 10) / 10) : String(n ?? '');
};
const HALF_DAY_TYPES = ['CASUAL', 'SICK', 'EARNED'];
const halfLabel = (r: { half_day?: string | null }) =>
  r.half_day === 'FIRST'
    ? 'Half day (first half)'
    : r.half_day === 'SECOND'
      ? 'Half day (second half)'
      : '';

function EarnedLeaveEncashmentSection({
  notify,
  refresh,
}: {
  notify: (message: string, type?: string) => void;
  refresh?: () => void;
}) {
  // Months of service before unused leave can be paid.
  const needed: number = useApp().rules.today.encashAfterMonths;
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
        setDays((prev) => Math.min(Math.max(1, prev), 30, elRes.maxEncashableDays));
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
        title="Earned leave encashment"
        subtitle={`${needed ? `After ${needed} ${needed === 1 ? 'month' : 'months'} of service you` : 'You'} can turn unused earned leave into pay. Casual and sick leave are not included.`}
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
                  You have {eligibility.tenureMonths} months of service
                </span>
                <span className={styles.encashmentBalanceMeta}>
                  Up to <b>{fmt(eligibility.maxEncashableDays)} days</b> can be encashed now, from a
                  balance of <b>{fmt(eligibility.earnedBalance)}</b>
                </span>
              </div>
              <ValidatedForm onSubmit={handleSubmit} className={styles.encashmentForm}>
                <label className="form-field">
                  <span>Days to encash</span>
                  <input
                    type="number"
                    min="1"
                    max={Math.min(30, eligibility.maxEncashableDays)}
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
                <b>Not available yet.</b>{' '}
                {eligibility?.tenureMonths < needed
                  ? `You have ${eligibility?.tenureMonths || 0} of the ${needed} months of service needed.`
                  : `There is no earned leave to encash. Balance: ${fmt(eligibility?.earnedBalance || 0)}, pending: ${fmt(eligibility?.pendingDays || 0)}.`}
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
                      <th scope="col">Requested</th>
                      <th scope="col">Days</th>
                      <th scope="col">Status</th>
                      <th scope="col">Reason and review note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {encashments.map((item) => (
                      <tr key={item.id}>
                        <td>
                          {formatDate(item.created_at, {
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
  const { user, notify, refresh, today, rules: companyRules } = useApp();
  const company: CompanyRules = companyRules.today;
  const isIntern = user?.worksAs === 'INTERN';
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
  const [half, setHalf] = useState<'' | 'FIRST' | 'SECOND'>('');
  const [reason, setReason] = useState('');
  const [covering, setCovering] = useState<any[]>([]);
  // Who covers while they are away. The list of colleagues loads only when it is wanted.
  const [colleagues, setColleagues] = useState<{ id: string; full_name: string }[] | null>(null);
  const [coverOpen, setCoverOpen] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverId, setCoverId] = useState('');
  const [handoverNote, setHandoverNote] = useState('');
  const [planVersion, setPlanVersion] = useState(0);
  const formCard = useRef<HTMLDivElement>(null);
  // On a phone the form is a sheet with two short steps: the days, then the note.
  const phone = useIsPhone();
  const [asking, setAsking] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [counted, setCounted] = useState('');
  const ask = () => {
    setStep(1);
    setAsking(true);
  };
  useAsk(ask);
  const sheetForm = useRef<HTMLDivElement>(null);
  useEffect(() => {
    sheetForm.current?.parentElement?.scrollTo(0, 0);
  }, [step]);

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
    if (requestResult.status === 'fulfilled') {
      setRequests(requestResult.value.requests || []);
      setCovering(requestResult.value.covering || []);
    } else unavailable.push('leave requests');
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

  // A half day is always a single day: the last day follows the first day.
  const halfDay = HALF_DAY_TYPES.includes(type) ? half : '';
  const lastDay = halfDay ? startDate : endDate;
  const pickType = (next: string) => {
    setType(next);
    if (!HALF_DAY_TYPES.includes(next)) setHalf('');
  };
  const sickDays =
    type === 'SICK' && startDate && lastDay
      ? Math.round(
          (new Date(`${lastDay}T12:00:00`).getTime() -
            new Date(`${startDate}T12:00:00`).getTime()) /
            86400000,
        ) + 1
      : 0;
  // ---------- The company's rules in words ----------
  const noteFrom = company.sickNoteFromDays;
  const internLeave = `${inDays(company.internPerMonth)} for each month worked, up to ${company.internPerYear} a year. What is left carries on into the next year.`;
  const earnedMonthly = `${inDays(company.earnedPerMonth)} a month${company.probationMonths ? ' after probation' : ''}. Unused days carry forward.`;
  const floatingYearly = `${inDays(company.floatingDays)} a year for observances that matter to you.`;
  const hasLearning = company.learningDays > 0 && company.learningPerQuarter > 0;
  const typeHelp =
    type === 'CASUAL' || type === 'SICK'
      ? `${
          isIntern
            ? `Both use the same shared balance: ${internLeave}`
            : `Both use the same shared ${company.casualSickDays}-day annual balance.`
        }${type === 'SICK' ? ` Sick leave${noteFrom > 1 ? ` of ${noteFrom}+ consecutive calendar days` : ''} requires a doctor’s note.` : ''}`
      : type === 'EARNED'
        ? earnedMonthly
        : type === 'FLOATING'
          ? floatingYearly
          : `Up to ${inDays(company.learningPerQuarter)} a quarter for courses, certifications and conferences. It does not use your other balances.`;
  const requiresDoctorNote = type === 'SICK' && sickDays >= noteFrom;

  const openCover = async () => {
    setCoverBusy(true);
    setError('');
    try {
      if (!colleagues) setColleagues((await get('/leave/cover-options')).people || []);
      setCoverOpen(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setCoverBusy(false);
    }
  };
  const closeCover = () => {
    setCoverOpen(false);
    setCoverId('');
    setHandoverNote('');
  };
  /** Puts a planner suggestion into the form. They still write the note and send it themselves. */
  const fillBreak = (part: BreakPart) => {
    pickType(part.type);
    setHalf('');
    setStart(part.startDate);
    setEnd(part.endDate);
    if (phone) {
      ask();
      return;
    }
    formCard.current?.scrollIntoView({ block: 'start' });
    formCard.current?.querySelector('textarea')?.focus({ preventScroll: true });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!startDate || !lastDay) {
      setError('Choose both the first and last day of your leave.');
      return;
    }
    if (lastDay < startDate) {
      setError('The last day cannot be before the first day.');
      return;
    }
    if (phone && step === 1) {
      setStep(2);
      return;
    }
    if (requiresDoctorNote && !file) {
      setError(
        `Attach a doctor’s note for sick leave${noteFrom > 1 ? ` of ${noteFrom} or more consecutive calendar days` : ''}.`,
      );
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
      const result = await post('/leave', {
        type,
        startDate,
        endDate: lastDay,
        reason,
        attachmentId,
        ...(halfDay ? { halfDay } : {}),
        ...(coverId ? { coverId, handoverNote: handoverNote.trim() || undefined } : {}),
      });
      notify(
        result?.emailDelivery?.queued || result?.emailDelivery?.sent
          ? 'Leave request submitted. HR has been notified by email.'
          : 'Leave request saved, but the HR email could not be queued. Please contact HR or try again later.',
      );
      setStart('');
      setEnd('');
      setHalf('');
      setReason('');
      setFile(null);
      closeCover();
      setAsking(false);
      setPlanVersion((v) => v + 1);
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
      setPlanVersion((v) => v + 1);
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
    company.floatingDays ? balances.find((b) => b.type === 'FLOATING') : null,
  ].filter(Boolean);
  const upcomingLeave = requests
    .filter((r) => r.status === 'APPROVED' && String(r.end_date || r.start_date) >= today)
    .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))
    .slice(0, 3);

  const daysFields = (
    <>
      <div className="form-field">
        <span>Type of leave</span>
        <div className="fx-segments" role="group" aria-label="Type of leave">
          {(
            [
              ['CASUAL', 'Casual'],
              ['SICK', 'Sick'],
              ...(isIntern ? [] : [['EARNED', 'Earned']]),
              ...(company.floatingDays ? [['FLOATING', 'Floating']] : []),
              ...(hasLearning ? [['LEARNING', 'Learning']] : []),
            ] as [string, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={type === value}
              onClick={() => pickType(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <small>{typeHelp}</small>
      </div>
      {HALF_DAY_TYPES.includes(type) && (
        <div className="form-field">
          <span>Length</span>
          <div className="fx-segments" role="group" aria-label="Full day or half day">
            {(
              [
                ['', 'Full day'],
                ['FIRST', 'First half'],
                ['SECOND', 'Second half'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={half === value}
                onClick={() => setHalf(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {halfDay && (
            <small>
              0.5 day, {halfDay === 'FIRST' ? 'first' : 'second'} half. A half day is a single date.
            </small>
          )}
        </div>
      )}
      <LeaveCalendar
        today={today}
        start={startDate}
        end={lastDay}
        half={Boolean(halfDay)}
        type={type}
        balances={balances}
        requests={requests}
        version={planVersion}
        onChange={(first, last) => {
          setStart(first);
          setEnd(last);
          if (first && last) setError('');
        }}
        onCount={setCounted}
      />
    </>
  );
  const noteFields = (
    <>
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
      {coverOpen ? (
        <div className={styles.cover}>
          <label className="form-field">
            <span>Who covers for you</span>
            <select
              aria-label="Who covers for you"
              value={coverId}
              onChange={(e) => setCoverId(e.target.value)}
              required
            >
              <option value="">Choose a colleague</option>
              {(colleagues || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            <span>Handover note (optional)</span>
            <textarea
              aria-label="Handover note (optional)"
              value={handoverNote}
              onChange={(e) => setHandoverNote(e.target.value)}
              placeholder="What is open, and where to find it"
              maxLength={700}
            />
            <small>
              They see your dates and this note once your leave is approved, never the type of leave
              or your reason.
            </small>
          </label>
          <button type="button" className="text-link" onClick={closeCover}>
            Remove cover
          </button>
        </div>
      ) : (
        <Button
          type="button"
          variant="soft"
          icon={UserPlus}
          loading={coverBusy}
          onClick={() => void openCover()}
        >
          Add someone to cover
        </Button>
      )}
      {requiresDoctorNote && (
        <div className="inline-alert">
          <FileText size={16} />
          <span>
            <b>Doctor’s note required.</b> The policy asks for one{' '}
            {noteFrom > 1
              ? `when sick leave runs for ${noteFrom} or more days in a row.`
              : 'for any sick leave.'}
          </span>
        </div>
      )}
      <label className="fx-file">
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
        <Paperclip size={18} aria-hidden="true" />
        <span>
          <b>{file ? file.name : 'Add an attachment'}</b>
          <small>
            {type === 'SICK' && sickDays >= noteFrom
              ? 'Required. PDF, JPG or PNG, up to 4 MB'
              : 'Optional. PDF, JPG or PNG, up to 4 MB'}
          </small>
        </span>
        {file && (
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
        )}
      </label>
    </>
  );
  const planner = <BreakPlanner version={planVersion} onUse={fillBreak} />;
  const rules = (
    <RulesCard title="Leave rules">
      <dl className="fx-rules">
        <div>
          <dt>Casual + sick</dt>
          <dd>
            {isIntern
              ? `${internLeave} Sick and casual leave are`
              : `${inDays(company.casualSickDays)} a year,`}{' '}
            shared.{' '}
            {noteFrom > 1
              ? `No note needed for up to ${noteFrom === 2 ? '1 sick day' : `${noteFrom - 1} sick days in a row`}.`
              : 'Sick leave always needs a doctor’s note.'}
          </dd>
        </div>
        <div>
          <dt>Earned</dt>
          <dd>
            {isIntern
              ? 'Not available to interns.'
              : `${inDays(company.earnedDays)} a year, ${earnedMonthly}`}
          </dd>
        </div>
        {company.floatingDays > 0 && (
          <div>
            <dt>Floating</dt>
            <dd>{floatingYearly}</dd>
          </div>
        )}
        {hasLearning && (
          <div>
            <dt>Learning</dt>
            <dd>Up to {inDays(company.learningPerQuarter)} a quarter for training.</dd>
          </div>
        )}
        <div>
          <dt>Half days</dt>
          <dd>
            {isIntern
              ? 'Casual and sick leave can be taken as a half day.'
              : 'Casual, sick and earned leave can be taken as a half day.'}
          </dd>
        </div>
        <div>
          <dt>Changed your mind?</dt>
          <dd>Pending requests can be withdrawn and sent again.</dd>
        </div>
      </dl>
    </RulesCard>
  );
  const history = (
    <>
      <div className="section-head">
        <div>
          <h2>Your requests</h2>
        </div>
        <span className="fx-count">
          {requests.length} {requests.length === 1 ? 'request' : 'requests'}
        </span>
      </div>
      <Card className="table-card">
        <div className="table-scroll">
          <table aria-label="Your leave request history">
            <thead>
              <tr>
                <th scope="col">Leave</th>
                <th scope="col">Dates</th>
                <th scope="col">Days</th>
                <th scope="col">Requested</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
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
                      <b>{leaveLabel(r.leave_type)}</b>
                      {r.attachment_name && (
                        <small className="table-subline">
                          <FileText size={12} /> {r.attachment_name}
                        </small>
                      )}
                      {r.cover_name && (
                        <small className="table-subline">Covered by {r.cover_name}</small>
                      )}
                    </td>
                    <td>
                      {formatDate(r.start_date, { day: 'numeric', month: 'short' })}
                      {r.start_date !== r.end_date
                        ? ` – ${formatDate(r.end_date, { day: 'numeric', month: 'short' })}`
                        : ''}
                      {halfLabel(r) && <small className="table-subline">{halfLabel(r)}</small>}
                    </td>
                    <td>{fmt(r.days)}</td>
                    <td>
                      {formatDate(r.created_at, {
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
                  <b>{leaveLabel(r.leave_type)}</b>
                  <small>
                    {r.start_date === r.end_date
                      ? formatDate(r.start_date, { weekday: 'short' })
                      : formatDate(r.start_date, { day: 'numeric', month: 'short' }) +
                        ' – ' +
                        formatDate(r.end_date, { day: 'numeric', month: 'short' })}
                    {halfLabel(r) && ` · ${halfLabel(r)}`}
                  </small>
                  {r.cover_name && <small>Covered by {r.cover_name}</small>}
                </div>
                <StatusPill value={r.status} />
              </div>
              <div className="mobile-request-card-meta">
                <span>
                  <b>{fmt(r.days)}</b> day{Number(r.days) === 1 ? '' : 's'}
                </span>
                <span>
                  Requested{' '}
                  {formatDate(r.created_at, {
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
    </>
  );

  return (
    <div className="fx-stack">
      <PageTitle title="Leave & time off" />
      {error && !asking && <InlineError>{error}</InlineError>}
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
      <section
        className={`${styles.balances} fx-cluster`}
        aria-label="Leave balances"
        style={{ '--cols': balanceCards.length || 3 } as React.CSSProperties}
      >
        {loading
          ? // The same height as the balances, so nothing below moves when they arrive.
            ['Casual + sick', 'Earned', 'Floating'].map((name) => (
              <div className="fx-reading" key={name} aria-hidden="true">
                <span>{name}</span>
                <b>—</b>
                <small>Loading</small>
                <span className="fx-meter" />
              </div>
            ))
          : balanceCards.map((b) => (
              <div className="fx-reading" key={b.type}>
                <span>{b.type === 'CASUAL' ? 'Casual + sick' : b.label}</span>
                <b>
                  {b.reviewRequired ? (
                    'HR review'
                  ) : (
                    <Rolling value={fmt(b.remaining)} remember={`${user?.id}:leave:${b.type}`} />
                  )}{' '}
                  <small>{b.reviewRequired ? 'balance provisional' : 'days left'}</small>
                </b>
                <small>
                  {fmt(b.used)} used of {fmt(b.accrued)}
                  {b.pending ? `, ${fmt(b.pending)} waiting for approval` : ''}
                </small>
                <span className="fx-meter" aria-hidden="true">
                  <i
                    style={{
                      transform: `scaleX(${b.accrued ? Math.min(1, Math.max(0, Number(b.remaining) / Number(b.accrued))) : 0})`,
                    }}
                  />
                </span>
              </div>
            ))}
      </section>
      {phone && (
        <Button className={styles.askButton} icon={CalendarPlus} onClick={ask}>
          Request leave
        </Button>
      )}
      {phone && (
        <Drawer
          isOpen={asking}
          onClose={() => setAsking(false)}
          closeLabel="Close"
          title="Request time off"
          subtitle={`Step ${step} of 2`}
          footer={
            <>
              {step === 2 && (
                <Button variant="soft" onClick={() => setStep(1)} disabled={busy}>
                  Back
                </Button>
              )}
              <Button type="submit" form="leave-sheet" loading={busy}>
                {step === 1 ? 'Next' : 'Send leave request'}
              </Button>
            </>
          }
        >
          <div ref={sheetForm}>
            <ValidatedForm id="leave-sheet" className="form-stack" onSubmit={submit}>
              {error && <InlineError>{error}</InlineError>}
              {/* Kept while the second step shows, so going back loads nothing again. */}
              <div className="form-stack" hidden={step === 2}>
                {daysFields}
              </div>
              {step === 2 && (
                <>
                  <p className={styles.chosen}>
                    <b>{leaveLabel(type)}</b>
                    <span>
                      {dayRange(startDate, lastDay)}
                      {halfDay && `, ${halfDay === 'FIRST' ? 'first' : 'second'} half`}
                    </span>
                    {counted && <span>{counted}</span>}
                  </p>
                  {noteFields}
                </>
              )}
            </ValidatedForm>
          </div>
        </Drawer>
      )}
      {loading && (
        <div className="loading-panel" role="status">
          <Spinner />
          <span>Loading your leave…</span>
        </div>
      )}
      {/* Loads straight away but shows in one step, once nothing above it can still move it. */}
      <div className="fx-stack" style={loading ? { display: 'none' } : undefined}>
        {upcomingLeave.length > 0 && (
          <section className={styles.upcoming}>
            <h2>Coming up</h2>
            <ul>
              {upcomingLeave.map((r) => (
                <li key={r.id}>
                  <b>
                    {{
                      CASUAL: 'Casual',
                      SICK: 'Sick',
                      EARNED: 'Earned',
                      FLOATING: 'Floating',
                      LEARNING: 'Learning',
                    }[r.leave_type] || 'Leave'}
                  </b>
                  <span>
                    {formatDate(r.start_date, {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                    })}
                    {r.start_date !== r.end_date &&
                      ` – ${formatDate(r.end_date, { weekday: 'short', day: 'numeric', month: 'short' })}`}
                    , {fmt(r.days)} day{Number(r.days) === 1 ? '' : 's'}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {covering.length > 0 && (
          <section className={styles.covering} aria-labelledby="covering-heading">
            <h2 id="covering-heading">You’re covering</h2>
            <ul>
              {covering.map((c) => (
                <li key={c.full_name + c.start_date + (c.half_day || '')}>
                  <b>{c.full_name}</b>
                  <span>
                    Away {dayRange(c.start_date, c.end_date)}
                    {halfLabel(c) && `, ${halfLabel(c).toLowerCase()}`}
                  </span>
                  {c.note && <p>{c.note}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {phone ? (
          <>
            {history}
            {planner}
            {rules}
          </>
        ) : (
          <>
            {planner}
            <div className={`${styles.formAnchor} fx-split`} ref={formCard}>
              <Card className={`${styles.formCard} fx-panel`}>
                <CardHeading title="Request time off" />
                <ValidatedForm className="form-stack" onSubmit={submit}>
                  {daysFields}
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
                        value={lastDay}
                        min={startDate || today}
                        onChange={(e) => setEnd(e.target.value)}
                        disabled={!!halfDay}
                        required
                      />
                    </label>
                  </div>
                  {noteFields}
                  <Button type="submit" loading={busy} icon={Send}>
                    Send leave request
                  </Button>
                </ValidatedForm>
              </Card>
              {rules}
            </div>
            {history}
          </>
        )}
        <EarnedLeaveEncashmentSection notify={notify} refresh={load} />
      </div>
    </div>
  );
}
