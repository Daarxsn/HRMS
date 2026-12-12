'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin,
  CircleAlert,
  RefreshCw,
  Sun,
  Check,
  ArrowUpRight,
  ShieldCheck,
} from 'lucide-react';
import { get, post, patch, formatTime } from '@/lib/api';
import { useApp, today } from '@/lib/app-context';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { InlineError } from '@/components/ui/InlineError';
import styles from './out.module.css';

export default function OutClient() {
  const { notify } = useApp();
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
  }, []);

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
    <>
      <PageTitle
        eyebrow="A LIGHTWEIGHT RECORD"
        title="Out of office"
        description="Let your team know when you step out and when you’re back."
        action={
          <span className="policy-chip">
            <MapPin size={14} /> No location tracking
          </span>
        }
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
      <div className={`${styles.outLayout} out-layout`} aria-busy={loading}>
        <Card className={`${styles.outMainCard} out-main-card`}>
          <div className={`out-state-illustration${exit ? ' out-state-active' : ''}`}>
            <div className="out-sun">
              <Sun size={25} />
            </div>
            <div className="out-path path-one" />
            <div className="out-path path-two" />
            <div className="out-person">
              <span />
              <i />
            </div>
          </div>
          <div className="out-card-content">
            {loading && (
              <div className="employee-page-loading" role="status">
                <Spinner />
                <span>Checking today’s attendance and exit status…</span>
              </div>
            )}
            <span className={`out-state-label${exit ? ' is-out' : ''}`}>
              <i className="pulse-dot" />
              {exit ? 'CURRENTLY AWAY' : 'ON YOUR WORKDAY'}
            </span>
            <h2>{exit ? 'We’ll see you back soon.' : 'Stepping out for a bit?'}</h2>
            <p>
              {exit
                ? `You stepped out at ${formatTime(exit.left_at)}. When you return, close this record so your day stays clear.`
                : 'Record a short exit for appointments or errands. This does not pause attendance or collect your location.'}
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
                <label className="form-field out-reason">
                  <span>Optional note for your team</span>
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
                {!attendance?.check_in_at && (
                  <small className="out-hint">
                    Check in for today before creating an out record.
                  </small>
                )}
              </>
            )}
          </div>
        </Card>
        <Card className={`${styles.outExplainer} out-explainer`}>
          <span className="side-card-icon">
            <ShieldCheck size={18} />
          </span>
          <h3>A record, not a tracker.</h3>
          <p>
            We keep just the time you left and returned. No continuous location checks, no
            background monitoring, and no effect on your attendance totals.
          </p>
          <div className="exit-timeline">
            {exit ? (
              <>
                <div className="exit-time-row">
                  <i className="exit-timeline-dot dot-exit" />
                  <span>Stepped out</span>
                  <b>{formatTime(exit.left_at)}</b>
                </div>
                <div className="exit-time-row">
                  <i className="exit-timeline-dot dot-return" />
                  <span>Return</span>
                  <b>Waiting for you</b>
                </div>
              </>
            ) : (
              <>
                <div className="exit-time-row">
                  <i className="exit-timeline-dot dot-exit" />
                  <span>Temporary exit</span>
                  <b>Not started</b>
                </div>
                <div className="exit-time-row">
                  <i className="exit-timeline-dot dot-return" />
                  <span>Return</span>
                  <b>Recorded when you’re back</b>
                </div>
              </>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
