'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  House,
  CircleAlert,
  RefreshCw,
  LogIn,
  CalendarDays,
  ShieldCheck,
  Send,
  CircleHelp,
} from 'lucide-react';
import { get, post, del, formatDate } from '@/lib/api';
import { useApp, today } from '@/lib/app-context';
import { PageTitle } from '@/components/ui/PageTitle';
import { InlineError } from '@/components/ui/InlineError';
import { Card, CardHeading } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusPill } from '@/components/ui/StatusPill';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './wfh.module.css';

export default function WfhClient() {
  const { notify, refresh } = useApp();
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
    monthlyCap: 4,
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [cancelBusy, setCancelBusy] = useState<string | number | null>(null);
  const [date, setDate] = useState('');
  const [kind, setKind] = useState('PLANNED');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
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
        monthlyCap: Number(next.monthlyCap || 4),
      });
    } catch (e: any) {
      if (requestId === wfhRequest.current)
        setLoadError(e.message || 'WFH eligibility could not be checked.');
    } finally {
      if (requestId === wfhRequest.current) {
        wfhLoaded.current = true;
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void load();
    return () => {
      wfhRequest.current += 1;
    };
  }, []);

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
        const target = new Date(`${date}T00:00:00+05:30`).getTime();
        if (target - Date.now() < 24 * 60 * 60 * 1000)
          throw new Error('Planned WFH requests should be submitted at least 24 hours ahead.');
      }
      const result = await post('/wfh', { date, kind, reason });
      notify(
        result?.emailDelivery?.queued || result?.emailDelivery?.sent
          ? 'Your WFH request was sent to HR. You can reply to the notification to contact you.'
          : 'Your request was saved, but the HR email could not be queued. Please notify HR or try again later.',
      );
      setDate('');
      setReason('');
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
    ? ['Checking', styles.neutral]
    : loadError
      ? ['Unavailable', styles.pending]
      : !data.enabled
        ? ['Not enabled', styles.neutral]
        : data.approvedToday
          ? ['Approved today', styles.active]
          : ['Available', styles.active];

  return (
    <>
      <PageTitle eyebrow="REMOTE WORK" title="Work from home" />
      {error && <InlineError>{error}</InlineError>}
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
      <section className={`${styles.status} wfh-banner`}>
        <div className={styles.statusCopy}>
          <span className={`${styles.pill} ${statusTone}`}>
            <i aria-hidden="true" /> {statusLabel}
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
                ? `${approvedThisMonth} of ${data.monthlyCap} days used this month · ${remainingWfhDays} left · ${pendingWfhCount} pending`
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
      <div className={`${styles.wfhLayout} wfh-layout`}>
        <Card className="wfh-request-card">
          <CardHeading title="Plan a remote day" />
          {loading ? (
            <div className="employee-page-loading" role="status">
              <Spinner />
              <span>Checking eligibility…</span>
            </div>
          ) : loadError ? (
            <div className="employee-page-error-inline">
              <CircleAlert size={16} />
              <span>Remote-work access could not be verified.</span>
              <button type="button" className="text-button" onClick={() => void load()}>
                Retry
              </button>
            </div>
          ) : data.enabled ? (
            <ValidatedForm className="form-stack" onSubmit={submit}>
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
              <div className="request-kind-toggle">
                <button
                  type="button"
                  className={kind === 'PLANNED' ? 'kind-selected' : ''}
                  onClick={() => setKind('PLANNED')}
                >
                  <CalendarDays size={16} />
                  <span>
                    <b>Planned</b>
                    <small>Ask at least 24 hours ahead</small>
                  </span>
                </button>
                <button
                  type="button"
                  className={kind === 'EMERGENCY' ? 'kind-selected' : ''}
                  onClick={() => setKind('EMERGENCY')}
                >
                  <CircleAlert size={16} />
                  <span>
                    <b>Unexpected</b>
                    <small>Same-day emergency request</small>
                  </span>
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
            <div className="wfh-disabled">
              <LockIcon />
              <h3>Not enabled for this account</h3>
              <p>
                WFH currently applies to one employee and can be configured by an administrator.
              </p>
            </div>
          )}
        </Card>
        <Card className={styles.rules}>
          <h3>Remote work rules</h3>
          <ul>
            <li>
              <b>Planned</b> Ask at least 24 hours ahead. Up to {data.monthlyCap} approved days a
              month.
            </li>
            <li>
              <b>Unexpected</b> Same-day requests, for today only.
            </li>
            <li>
              <b>Check in</b> A remote day without a check-in counts as absent.
            </li>
            <li>
              <b>Same hours</b> 9 AM–6 PM, reachable on Slack, email and calls.
            </li>
            <li>
              <b>Stay secure</b> Use a private workspace, not public Wi-Fi.
            </li>
            <li>No activity tracking. Work is measured by delivery, not online presence.</li>
          </ul>
        </Card>
      </div>
      <div className="section-head">
        <div>
          <h2>Your WFH requests</h2>
        </div>
      </div>
      <Card className={`${styles.wfhTableCard} table-card`}>
        <div className="table-scroll">
          <table aria-label="Your work from home requests">
            <thead>
              <tr>
                <th scope="col">DATE</th>
                <th scope="col">REQUEST TYPE</th>
                <th scope="col">CONTEXT</th>
                <th scope="col">STATUS</th>
                <th scope="col">NOTE</th>
                <th scope="col">ACTION</th>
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
                    <td>{r.request_kind === 'EMERGENCY' ? 'Emergency' : 'Planned'}</td>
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
                  <b>{r.request_kind === 'EMERGENCY' ? 'Emergency WFH' : 'Planned WFH'}</b>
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
    </>
  );
}

function LockIcon() {
  return <ShieldCheck size={25} />;
}
