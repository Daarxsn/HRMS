'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { CalendarPlus, House, CircleAlert, RefreshCw, LogIn, Send, CircleHelp } from 'lucide-react';
import { instantAt } from '@/lib/zone';
import { get, post, del, formatDate } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { timeSpan } from '@/lib/rules';
import { useAsk, useIsPhone } from '@/lib/phone';
import { PageTitle } from '@/components/ui/PageTitle';
import { InlineError } from '@/components/ui/InlineError';
import { Card, CardHeading } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { RulesCard } from '@/components/ui/RulesCard';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusPill } from '@/components/ui/StatusPill';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './wfh.module.css';

export default function WfhClient() {
  const { notify, refresh, today, rules: companyRules } = useApp();
  const company = companyRules.today;
  const [data, setData] = useState<{
    enabled: boolean;
    approvedToday: boolean;
    today: string;
    requests: any[];
    monthlyCap: number;
  }>({
    enabled: false,
    approvedToday: false,
    today: '',
    requests: [],
    monthlyCap: company.wfhPerMonth,
  });
  const [loading, setLoading] = useState(true);
  // The form waits for the first answer, so it does not move under someone about to use it.
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelBusy, setCancelBusy] = useState<string | number | null>(null);
  const [date, setDate] = useState('');
  const [kind, setKind] = useState('PLANNED');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  // On a phone the form is a sheet.
  const phone = useIsPhone();
  const [asking, setAsking] = useState(false);
  useAsk(() => setAsking(true));
  const wfhRequest = useRef(0);
  const wfhLoaded = useRef(false);

  const load = async () => {
    const requestId = ++wfhRequest.current;
    setLoading(true);
    setLoadError('');
    try {
      const next = await get('/wfh');
      if (requestId !== wfhRequest.current) return;
      setData({
        enabled: Boolean(next.enabled),
        approvedToday: next.approvedToday === true,
        today: String(next.today || today).slice(0, 10),
        requests: Array.isArray(next.requests) ? next.requests : [],
        monthlyCap: Number(next.monthlyCap),
      });
    } catch (e: any) {
      if (requestId === wfhRequest.current)
        setLoadError(e.message || 'WFH eligibility could not be checked.');
    } finally {
      if (requestId === wfhRequest.current) {
        wfhLoaded.current = true;
        setLoading(false);
        setOpened(true);
      }
    }
  };

  useEffect(() => {
    void load();
    return () => {
      wfhRequest.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || loading || loadError) return;
    setBusy(true);
    setError('');
    try {
      if (!date) throw new Error('Choose a remote-work date.');
      if (
        data.requests.some(
          (r) => r.request_date === date && ['PENDING', 'APPROVED'].includes(r.status),
        )
      )
        throw new Error('You already have a pending or approved WFH request for that date.');
      if (kind === 'EMERGENCY' && date !== today)
        throw new Error('Unexpected WFH requests are for today.');
      if (kind === 'PLANNED') {
        const notice = company.wfhNoticeHours;
        const target = instantAt(date, '00:00').getTime();
        if (notice > 0 && target - Date.now() < notice * 60 * 60 * 1000)
          throw new Error(
            `Planned WFH requests should be submitted at least ${notice} hours ahead.`,
          );
      }
      const result = await post('/wfh', { date, kind, reason });
      notify(
        result?.emailDelivery?.queued || result?.emailDelivery?.sent
          ? 'Your WFH request was sent to HR. You can reply to the notification to contact you.'
          : 'Your request was saved, but the HR email could not be queued. Please notify HR or try again later.',
      );
      setDate('');
      setReason('');
      setAsking(false);
      await load();
      refresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const cancelRequest = async (request: any) => {
    if (cancelBusy || !['PENDING', 'APPROVED'].includes(String(request.status).toUpperCase()))
      return;
    setCancelBusy(request.id);
    setError('');
    try {
      await del('/wfh/' + encodeURIComponent(request.id));
      notify('WFH request cancelled. You can submit a new request for this date.');
      await load();
      refresh();
    } catch (e: any) {
      setError(e.message || 'Could not cancel the WFH request.');
    } finally {
      setCancelBusy(null);
    }
  };

  const approvedThisMonth = data.requests.filter(
    (r) => r.status === 'APPROVED' && String(r.request_date).slice(0, 7) === today.slice(0, 7),
  ).length;
  const pendingWfhCount = data.requests.filter((r) => r.status === 'PENDING').length;
  const remainingWfhDays = Math.max(0, Number(data.monthlyCap || 0) - approvedThisMonth);
  const [statusLabel, statusTone] = loading
    ? ['Checking', '']
    : loadError
      ? ['Unavailable', 'status-warning']
      : !data.enabled
        ? ['Not enabled', '']
        : data.approvedToday
          ? ['Approved today', 'status-success']
          : ['Available', 'status-success'];

  const fields = (
    <>
      <label className="form-field">
        <span>Remote work date</span>
        <input
          aria-label="Remote work date"
          type="date"
          value={date}
          min={today}
          onChange={(e) => setDate(e.target.value)}
          required
        />
      </label>
      <div className="fx-choices" role="group" aria-label="Kind of request">
        <button type="button" aria-pressed={kind === 'PLANNED'} onClick={() => setKind('PLANNED')}>
          <b>Planned</b>
          <small>
            {company.wfhNoticeHours
              ? `Ask at least ${company.wfhNoticeHours} hours ahead`
              : 'For any day from today'}
          </small>
        </button>
        <button
          type="button"
          aria-pressed={kind === 'EMERGENCY'}
          onClick={() => setKind('EMERGENCY')}
        >
          <b>Unexpected</b>
          <small>Same-day request, for today only</small>
        </button>
      </div>
      <label className="form-field">
        <span>Anything your manager should know?</span>
        <textarea
          aria-label="Anything your manager should know?"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="A little context helps with team coordination."
          minLength={8}
          maxLength={1000}
          required
        />
      </label>
    </>
  );
  const rules = (
    <RulesCard title="Remote work rules">
      <dl className="fx-rules">
        <div>
          <dt>How many days</dt>
          <dd>
            {data.monthlyCap
              ? `Up to ${data.monthlyCap} approved ${data.monthlyCap === 1 ? 'day' : 'days'} a month.`
              : 'None at the moment.'}
          </dd>
        </div>
        <div>
          <dt>Check in</dt>
          <dd>A remote day without a check-in counts as absent.</dd>
        </div>
        <div>
          <dt>Same hours</dt>
          <dd>
            {timeSpan(company.workStart, company.workEnd).replaceAll(':00', '')}, reachable on
            Slack, email and calls.
          </dd>
        </div>
        <div>
          <dt>Stay secure</dt>
          <dd>Use a private workspace, not public Wi-Fi.</dd>
        </div>
        <div>
          <dt>No activity tracking</dt>
          <dd>Work is measured by delivery, not online presence.</dd>
        </div>
      </dl>
    </RulesCard>
  );

  return (
    <div className="fx-stack">
      <PageTitle title="Work from home" />
      {error && !asking && <InlineError>{error}</InlineError>}
      {loadError && (
        <div className="employee-page-error" role="alert">
          <CircleAlert size={16} />
          <span>We couldn’t verify WFH access. {loadError}</span>
          <button
            type="button"
            className="button button-soft button-small"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={14} />
            {loading ? 'Checking…' : 'Retry access check'}
          </button>
        </div>
      )}
      <section className={`${styles.hero} fx-hero wfh-banner`}>
        <div>
          <span className={`status ${statusTone}`}>
            <i className="status-dot" aria-hidden="true" /> {statusLabel}
          </span>
          <h2>
            {loading
              ? 'Checking your remote-work access…'
              : loadError
                ? 'Remote-work status is temporarily unavailable.'
                : !data.enabled
                  ? 'WFH isn’t enabled for your account yet.'
                  : data.approvedToday
                    ? 'Your WFH is approved for today.'
                    : 'You can check in remotely without GPS or office Wi-Fi.'}
          </h2>
          <p>
            {loading || loadError
              ? 'Your request history will show once access is confirmed.'
              : data.enabled
                ? `${remainingWfhDays} of ${data.monthlyCap} remote days left this month.${pendingWfhCount ? ` ${pendingWfhCount} waiting for approval.` : ''}`
                : 'Ask an administrator if your role should be included.'}
          </p>
        </div>
        {!loading && !loadError && data.enabled && (
          <Link
            className={`button ${data.approvedToday ? 'button-primary' : 'button-soft'}`}
            href="/attendance"
          >
            <LogIn size={15} /> Check in remotely
          </Link>
        )}
      </section>
      {phone && !loading && !loadError && data.enabled && (
        <Button className={styles.askButton} icon={CalendarPlus} onClick={() => setAsking(true)}>
          Plan a remote day
        </Button>
      )}
      {phone && data.enabled && (
        <Drawer
          isOpen={asking}
          onClose={() => setAsking(false)}
          closeLabel="Close"
          title="Plan a remote day"
          footer={
            <Button type="submit" form="wfh-sheet" loading={busy} disabled={Boolean(loadError)}>
              Request WFH approval
            </Button>
          }
        >
          <ValidatedForm id="wfh-sheet" className="form-stack" onSubmit={submit}>
            {error && <InlineError>{error}</InlineError>}
            {fields}
          </ValidatedForm>
        </Drawer>
      )}
      {!opened && (
        <div className="loading-panel" role="status">
          <Spinner />
          <span>Checking eligibility…</span>
        </div>
      )}
      {/* Loads straight away but shows in one step, once nothing above it can still move it. */}
      <div className="fx-stack" style={!opened ? { display: 'none' } : undefined}>
        {!phone && (
          <div className="fx-split">
            <Card className={`${styles.formCard} fx-panel`}>
              <CardHeading title="Plan a remote day" />
              {loading ? (
                <div className="employee-page-loading" role="status">
                  <Spinner />
                  <span>Checking eligibility…</span>
                </div>
              ) : loadError ? (
                <div className="inline-alert alert-error employee-page-error-inline">
                  <CircleAlert size={16} />
                  <span>Remote-work access could not be verified.</span>
                  <button type="button" className="text-button" onClick={() => void load()}>
                    Retry
                  </button>
                </div>
              ) : data.enabled ? (
                <ValidatedForm className="form-stack" onSubmit={submit}>
                  {fields}
                  <Button
                    type="submit"
                    loading={busy}
                    disabled={loading || Boolean(loadError)}
                    icon={Send}
                  >
                    Request WFH approval
                  </Button>
                </ValidatedForm>
              ) : (
                <EmptyState
                  icon={House}
                  title="Not enabled for this account"
                  body="An administrator can turn on remote work for your account."
                />
              )}
            </Card>
            {rules}
          </div>
        )}
        <div className="section-head">
          <div>
            <h2>Your WFH requests</h2>
          </div>
        </div>
        <Card className="table-card">
          <div className="table-scroll">
            <table aria-label="Your work from home requests">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Type</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Status</th>
                  <th scope="col">Note from reviewer</th>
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
                ) : data.requests?.length ? (
                  data.requests.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <b>
                          {formatDate(r.request_date, {
                            weekday: 'short',
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </b>
                      </td>
                      <td>{r.request_kind === 'EMERGENCY' ? 'Unexpected' : 'Planned'}</td>
                      <td className="reason-cell">{r.reason}</td>
                      <td>
                        <StatusPill value={r.status} />
                      </td>
                      <td>{r.reviewer_note || '—'}</td>
                      <td>
                        {['PENDING', 'APPROVED'].includes(String(r.status).toUpperCase()) &&
                        String(r.request_date).slice(0, 10) >= today ? (
                          <Button
                            size="small"
                            variant="soft"
                            loading={cancelBusy === r.id}
                            disabled={Boolean(cancelBusy)}
                            onClick={() => void cancelRequest(r)}
                          >
                            Cancel
                          </Button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6}>
                      <div className="table-message">No WFH requests yet.</div>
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
          ) : data.requests?.length ? (
            data.requests.map((r) => (
              <Card className="mobile-request-card" key={'mobile-' + r.id}>
                <div className="mobile-request-card-top">
                  <span className="mobile-request-date">
                    <House size={16} />
                  </span>
                  <div>
                    <b>{r.request_kind === 'EMERGENCY' ? 'Unexpected' : 'Planned'}</b>
                    <small>
                      {formatDate(r.request_date, {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </small>
                  </div>
                  <StatusPill value={r.status} />
                </div>
                <p className="mobile-request-reason">{r.reason}</p>
                {r.reviewer_note && (
                  <div className="mobile-request-note">
                    <CircleHelp size={14} />
                    <span>{r.reviewer_note}</span>
                  </div>
                )}
                {['PENDING', 'APPROVED'].includes(String(r.status).toUpperCase()) &&
                  String(r.request_date).slice(0, 10) >= today && (
                    <Button
                      size="small"
                      variant="soft"
                      loading={cancelBusy === r.id}
                      disabled={Boolean(cancelBusy)}
                      onClick={() => void cancelRequest(r)}
                    >
                      Cancel request
                    </Button>
                  )}
              </Card>
            ))
          ) : (
            <EmptyState
              icon={House}
              title="No WFH requests yet."
              body="Your planned and emergency remote-work requests will appear here."
            />
          )}
        </div>
        {phone && rules}
      </div>
    </div>
  );
}
