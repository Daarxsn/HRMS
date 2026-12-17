'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  House,
  CircleAlert,
  RefreshCw,
  CircleCheck,
  LogIn,
  CalendarDays,
  ShieldCheck,
  Check,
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

  return (
    <>
      <PageTitle
        eyebrow="FLEXIBILITY, WITH ALIGNMENT"
        title="Work from home"
        description="Occasional remote days are available by approval."
        action={
          <span className="policy-chip">
            <House size={14} /> No activity tracking
          </span>
        }
      />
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
      {!loading && !loadError && data.enabled && data.approvedToday && (
        <div className="inline-alert alert-success wfh-approved-today" role="status">
          <CircleCheck size={17} />
          <span>
            <b>Your WFH is approved for today.</b> You can check in remotely without GPS or office
            Wi-Fi.
          </span>
          <Link className="button button-primary button-small" href="/attendance">
            <LogIn size={14} /> Check in remotely
          </Link>
        </div>
      )}
      {!loading && !loadError && data.enabled && !data.approvedToday && (
        <div className="inline-alert alert-neutral wfh-not-approved-today" role="status">
          <House size={17} />
          <span>
            WFH access is enabled. You can check in remotely without GPS or office Wi-Fi; same-day
            attendance does not require a WFH request approval.
          </span>
        </div>
      )}
      {data.enabled && !loadError && !loading && (
        <div className={`${styles.wfhUsageGrid} wfh-usage-grid`}>
          <div className="wfh-usage-main">
            <span className="eyebrow">THIS MONTH</span>
            <b>
              {approvedThisMonth} <em>/ {data.monthlyCap}</em>
            </b>
            <small>approved remote days</small>
            <div className="wfh-usage-bar">
              <i
                style={{
                  width:
                    (data.monthlyCap
                      ? Math.min(100, (approvedThisMonth / data.monthlyCap) * 100)
                      : 0) + '%',
                }}
              />
            </div>
          </div>
          <div>
            <span className="eyebrow">AVAILABLE</span>
            <b>{remainingWfhDays}</b>
            <small>days remaining</small>
          </div>
          <div>
            <span className="eyebrow">PENDING</span>
            <b>{pendingWfhCount}</b>
            <small>awaiting approval</small>
          </div>
        </div>
      )}
      <section className={`${styles.wfhBanner} wfh-banner`}>
        <div className="wfh-banner-icon">
          <House size={21} />
        </div>
        <div>
          <span className="hero-kicker">FLEXIBILITY IS BUILT ON TRUST</span>
          <h2>
            {loading
              ? 'Checking your remote-work access…'
              : loadError
                ? 'Remote-work status is temporarily unavailable.'
                : data.enabled
                  ? 'A remote day, with a little planning.'
                  : 'WFH isn’t enabled for your account yet.'}
          </h2>
          <p>
            {loading
              ? 'We’re checking your current eligibility and request history.'
              : loadError
                ? 'Retry the access check. We won’t treat a connection failure as a disabled account.'
                : data.enabled
                  ? `WFH is available for you by approval, typically up to ${data.monthlyCap} days per month.`
                  : 'Ask an administrator if your role should be included in the current WFH arrangement.'}
          </p>
        </div>
        <div className="wfh-banner-art">
          <div />
          <House size={42} />
          <span />
        </div>
      </section>
      <div className={`${styles.wfhLayout} wfh-layout`}>
        <Card className="wfh-request-card">
          <CardHeading
            title="Plan a remote day"
            subtitle="Submit planned dates for manager review. Enabled employees can check in remotely without same-day approval."
          />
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
              <div className="wfh-policy-note">
                <ShieldCheck size={15} />
                <span>
                  Remote work follows the same 9 AM–6 PM schedule. Performance is measured through
                  delivery, not online presence.
                </span>
              </div>
              {(date || reason) && (
                <div className="wfh-request-preview">
                  <div className="wfh-request-preview-head">
                    <span className="eyebrow">REQUEST PREVIEW</span>
                    <Check size={15} />
                  </div>
                  <div className="wfh-request-preview-grid">
                    <span>
                      <CalendarDays size={16} />
                      <b>
                        {date
                          ? formatDate(date, {
                              weekday: 'short',
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })
                          : 'Choose a date'}
                      </b>
                    </span>
                    <span>
                      <House size={16} />
                      <b>{kind === 'EMERGENCY' ? 'Unexpected' : 'Planned'}</b>
                      <small>
                        {reason ? reason.length + ' characters added' : 'Add a little context'}
                      </small>
                    </span>
                  </div>
                </div>
              )}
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
        <div className="wfh-side">
          <Card className="wfh-guidelines">
            <CardHeading title="Working remotely" subtitle="Simple expectations for a good day." />
            <div className="guideline-row">
              <span className="guideline-number">01</span>
              <div>
                <b>Keep your team aligned</b>
                <p>Availability on Slack, email and calls during regular working hours.</p>
              </div>
            </div>
            <div className="guideline-row">
              <span className="guideline-number">02</span>
              <div>
                <b>Protect company information</b>
                <p>Use a private workspace and avoid unsecured public Wi-Fi.</p>
              </div>
            </div>
            <div className="guideline-row">
              <span className="guideline-number">03</span>
              <div>
                <b>Trust over tracking</b>
                <p>No spyware, screen recording, webcam watching or keyboard tracking.</p>
              </div>
            </div>
          </Card>
          <div className="wfh-quote">
            “We measure contribution through delivery, not online presence.”
            <small>REMOTE WORK POLICY</small>
          </div>
        </div>
      </div>
      <div className="section-head">
        <div>
          <h2>Your WFH requests</h2>
          <p>Planned and emergency requests for this year.</p>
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
