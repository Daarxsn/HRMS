'use client';

import React, { useState, useEffect, useRef } from 'react';
import { CircleAlert, RefreshCw, Check, ArrowUpRight } from 'lucide-react';
import { get, post, patch, formatTime } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card, CardHeading } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { InlineError } from '@/components/ui/InlineError';
import styles from './out.module.css';

export default function OutClient() {
  const { notify, today } = useApp();
  const [exit, setExit] = useState<any>(null);
  const [attendance, setAttendance] = useState<any>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const outRequest = useRef(0);

  const load = async () => {
    const requestId = ++outRequest.current;
    setLoading(true);
    setLoadError('');
    const results = await Promise.allSettled([
      get('/attendance/exits/current'),
      get(`/attendance?from=${today}&to=${today}`),
    ]);
    if (requestId !== outRequest.current) return;
    const [exitResult, attendanceResult] = results;
    const unavailable: string[] = [];
    if (exitResult.status === 'fulfilled') setExit(exitResult.value.exit);
    else unavailable.push('temporary-exit status');
    if (attendanceResult.status === 'fulfilled')
      setAttendance(attendanceResult.value.records?.[0] || null);
    else unavailable.push('today attendance');
    setLoadError(unavailable.length ? `Could not refresh ${unavailable.join(' and ')}.` : '');
    setLoading(false);
  };

  useEffect(() => {
    void load();
    return () => {
      outRequest.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today]);

  const start = async () => {
    if (
      busy ||
      loading ||
      loadError ||
      exit ||
      !attendance?.check_in_at ||
      attendance?.check_out_at
    )
      return;
    setBusy(true);
    setError('');
    try {
      await post('/attendance/exits', { reason });
      setReason('');
      notify('Your temporary exit is recorded.');
      await load();
    } catch (e: any) {
      setError(e.message || 'Your temporary exit could not be recorded.');
    } finally {
      setBusy(false);
    }
  };

  const back = async () => {
    if (busy || loading || loadError || !exit?.id) return;
    setBusy(true);
    setError('');
    try {
      await patch(`/attendance/exits/${exit.id}/return`, {});
      notify('Welcome back. Your return is recorded.');
      await load();
    } catch (e: any) {
      setError(e.message || 'Your return could not be recorded.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fx-stack">
      <PageTitle
        title="Out of office"
        description="Let your team know when you step out and when you’re back."
      />
      {error && <InlineError>{error}</InlineError>}
      {loadError && (
        <div className="employee-page-error" role="alert">
          <CircleAlert size={16} />
          <span>{loadError} Existing records are retained.</span>
          <button
            type="button"
            className="button button-soft button-small"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={14} />
            {loading ? 'Refreshing…' : 'Retry status'}
          </button>
        </div>
      )}
      <div className="fx-split out-layout" aria-busy={loading}>
        <section className={`${styles.main} fx-hero`}>
          {loading ? (
            <div className="employee-page-loading" role="status">
              <Spinner />
              <span>Checking today’s attendance and exit status…</span>
            </div>
          ) : (
            <span className={`status ${exit ? 'status-warning' : 'status-success'}`}>
              <i className="status-dot" aria-hidden="true" />
              {exit ? 'Away' : 'At work'}
            </span>
          )}
          <h2>
            {exit ? `You stepped out at ${formatTime(exit.left_at)}` : 'Stepping out for a bit?'}
          </h2>
          <p>
            {exit
              ? 'Tap “I’m back” when you return, so your day stays clear.'
              : 'Record a short exit for an appointment or errand. Your attendance keeps running.'}
          </p>
          {exit ? (
            <Button
              onClick={back}
              loading={busy}
              disabled={loading || Boolean(loadError)}
              icon={Check}
            >
              I’m back
            </Button>
          ) : (
            <>
              <label className="form-field">
                <span>
                  Note for your team <small>(optional)</small>
                </span>
                <input
                  type="text"
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="For example: appointment, lunch, quick errand"
                />
              </label>
              <Button
                onClick={start}
                loading={busy}
                disabled={
                  loading ||
                  Boolean(loadError) ||
                  !attendance?.check_in_at ||
                  Boolean(attendance?.check_out_at) ||
                  Boolean(exit)
                }
                icon={ArrowUpRight}
              >
                Record a temporary exit
              </Button>
              {!loading && !attendance?.check_in_at && (
                <small>Check in for today before you record an exit.</small>
              )}
            </>
          )}
        </section>
        <Card className="fx-panel">
          <CardHeading title="What is recorded" />
          <dl className="fx-rules">
            <div>
              <dt>Two times</dt>
              <dd>When you left and when you came back. Nothing else.</dd>
            </div>
            <div>
              <dt>No location tracking</dt>
              <dd>Your location is not checked while you are out.</dd>
            </div>
            <div>
              <dt>No effect on your hours</dt>
              <dd>An exit does not change your attendance totals.</dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}
