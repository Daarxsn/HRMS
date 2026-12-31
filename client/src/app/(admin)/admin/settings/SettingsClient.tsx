'use client';

import React, { useState, useEffect, useRef } from 'react';
import { RefreshCw, CircleAlert } from 'lucide-react';
import { get, put, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { readableIp } from '@/lib/words';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { InlineError } from '@/components/ui/InlineError';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './settings.module.css';

const OFFICE_HOURS =
  'Working hours are 9:00 am to 6:00 pm, Monday to Saturday, with a fixed 30-minute lunch. A check-in after 9:30 am is late.';

export default function SettingsClient() {
  const { notify } = useApp();
  const [form, setForm] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [health, setHealth] = useState<any>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState('');
  const [emailStatus, setEmailStatus] = useState<any>(null);
  const [emailError, setEmailError] = useState('');
  const [settingsAvailable, setSettingsAvailable] = useState(false);
  const settingsRequest = useRef(0);
  const [emailBusy, setEmailBusy] = useState(false);

  const load = async () => {
    const requestId = ++settingsRequest.current;
    setLoading(true);
    setHealthLoading(true);
    setHealthError('');
    setEmailError('');
    setError('');
    const results = await Promise.allSettled([
      get('/admin/settings'),
      get('/admin/system-health'),
      get('/admin/email-status'),
    ]);
    if (requestId !== settingsRequest.current) return;
    const [settingsResult, healthResult, emailResult] = results;
    if (settingsResult.status === 'fulfilled') {
      const settings = settingsResult.value.settings;
      setForm({
        office_name: settings.office_name,
        office_latitude: settings.office_latitude,
        office_longitude: settings.office_longitude,
        geofence_meters: settings.geofence_meters,
        gps_max_accuracy_meters: settings.gps_max_accuracy_meters,
        wfh_monthly_cap: settings.wfh_monthly_cap,
        attendance_starts_on: settings.attendance_starts_on,
      });
      setSettingsAvailable(true);
    } else {
      setSettingsAvailable(false);
      setError(settingsResult.reason?.message || 'Office settings could not be loaded.');
    }
    if (healthResult.status === 'fulfilled') setHealth(healthResult.value);
    else setHealthError(healthResult.reason?.message || 'System health could not be loaded.');
    if (emailResult.status === 'fulfilled') setEmailStatus(emailResult.value);
    else {
      setEmailStatus(null);
      setEmailError(
        emailResult.reason?.message || 'Email configuration status could not be loaded.',
      );
    }
    setLoading(false);
    setHealthLoading(false);
  };

  useEffect(() => {
    void load();
    return () => {
      settingsRequest.current += 1;
    };
  }, []);

  const save = async (e: React.FormEvent | { preventDefault: () => void }) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const numeric: Record<string, number> = {
        office_latitude: Number(form.office_latitude),
        office_longitude: Number(form.office_longitude),
        geofence_meters: Number(form.geofence_meters),
        gps_max_accuracy_meters: Number(form.gps_max_accuracy_meters),
        wfh_monthly_cap: Number(form.wfh_monthly_cap),
      };
      // The remote-work card saves through a synthesised submit event, which skips the form's
      // native constraints. Without this an emptied latitude posts as 0 and moves the office
      // geofence into the Atlantic, breaking GPS check-in for everyone.
      const bounds: Array<[string, string, number, number]> = [
        ['office_latitude', 'Latitude', -90, 90],
        ['office_longitude', 'Longitude', -180, 180],
        ['geofence_meters', 'Geofence radius', 20, 1000],
        ['gps_max_accuracy_meters', 'Maximum GPS accuracy', 20, 250],
        ['wfh_monthly_cap', 'Remote-work limit', 1, 15],
      ];
      for (const [key, label, min, max] of bounds) {
        const raw = String((form as any)[key] ?? '').trim();
        const value = numeric[key];
        if (raw === '' || !Number.isFinite(value) || value < min || value > max)
          throw new Error(`${label} must be a number between ${min} and ${max}.`);
      }
      const body: Record<string, unknown> = { ...form, ...numeric };
      if (!body.attendance_starts_on) delete body.attendance_starts_on;
      await put('/admin/settings', body);
      notify('Office settings saved.');
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const set = (key: string, value: any) => setForm((f: any) => ({ ...f, [key]: value }));
  const network = health?.officeNetwork;

  return (
    <div className={styles.settingsPage}>
      <PageTitle
        title="Office settings"
        action={
          <button
            type="button"
            className="refresh-button button button-soft"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={15} />
            {loading ? ' Refreshing…' : ' Refresh'}
          </button>
        }
      />
      {error && (
        <div className="admin-page-error" role="alert">
          <CircleAlert size={16} />
          <span>{error}</span>
          {!settingsAvailable && (
            <button
              type="button"
              className="button button-soft button-small"
              onClick={() => void load()}
              disabled={loading}
            >
              Retry settings
            </button>
          )}
        </div>
      )}
      {loading ? (
        <Card className="loading-panel">
          <Spinner />
        </Card>
      ) : !settingsAvailable ? (
        <div className="admin-empty-recovery">
          <CircleAlert size={18} />
          <b>Office settings unavailable</b>
          <span>
            Settings were not changed. Retry the request before editing attendance or WFH
            configuration.
          </span>
          <Button variant="soft" size="small" onClick={() => void load()}>
            Retry settings
          </Button>
        </div>
      ) : (
        <div className="fx-split settings-layout">
          <div className="fx-stack">
            <Card className="fx-panel">
              <h2>Office attendance</h2>
              <p>
                {OFFICE_HOURS} A check-in after 10:30 am waits for HR to decide what the day counts
                as.
              </p>
              <ValidatedForm className="form-stack" onSubmit={save}>
                <label className="form-field">
                  <span>Office name</span>
                  <input
                    aria-label="Office name"
                    value={form.office_name || ''}
                    maxLength={120}
                    onChange={(e) => set('office_name', e.target.value)}
                    required
                  />
                </label>
                <div className="form-two">
                  <label className="form-field">
                    <span>Latitude</span>
                    <input
                      aria-label="Latitude"
                      type="number"
                      step="0.000001"
                      min="-90"
                      max="90"
                      value={form.office_latitude ?? ''}
                      onChange={(e) => set('office_latitude', e.target.value)}
                      required
                    />
                  </label>
                  <label className="form-field">
                    <span>Longitude</span>
                    <input
                      aria-label="Longitude"
                      type="number"
                      step="0.000001"
                      min="-180"
                      max="180"
                      value={form.office_longitude ?? ''}
                      onChange={(e) => set('office_longitude', e.target.value)}
                      required
                    />
                  </label>
                </div>
                <div className="form-two">
                  <label className="form-field">
                    <span>Allowed distance (metres)</span>
                    <input
                      type="number"
                      min="20"
                      max="1000"
                      value={form.geofence_meters ?? ''}
                      onChange={(e) => set('geofence_meters', e.target.value)}
                      aria-describedby="geofence-help"
                      required
                    />
                    <small id="geofence-help">
                      How far from the office a check-in still counts.
                    </small>
                  </label>
                  <label className="form-field">
                    <span>Location accuracy needed (metres)</span>
                    <input
                      type="number"
                      min="20"
                      max="250"
                      value={form.gps_max_accuracy_meters ?? ''}
                      onChange={(e) => set('gps_max_accuracy_meters', e.target.value)}
                      aria-describedby="accuracy-help"
                      required
                    />
                    <small id="accuracy-help">A less exact reading uses the office Wi-Fi.</small>
                  </label>
                </div>
                <label className="form-field">
                  <span>Attendance counts from</span>
                  <input
                    type="date"
                    value={form.attendance_starts_on ?? ''}
                    onChange={(e) => set('attendance_starts_on', e.target.value)}
                    required={Boolean(form.attendance_starts_on)}
                  />
                  <small>The day the HRMS went live. No one is marked absent before it.</small>
                </label>
                <Button type="submit" loading={busy}>
                  Save office settings
                </Button>
              </ValidatedForm>
            </Card>
            <Card className="fx-panel">
              <div className={styles.head}>
                <h2>Office Wi-Fi check</h2>
                {network && (
                  <State ok={network.configured}>
                    {network.configured ? 'Set up' : 'Not set up'}
                  </State>
                )}
              </div>
              {healthLoading ? (
                <div className="loading-panel">
                  <Spinner />
                </div>
              ) : network ? (
                <dl className="fx-facts">
                  <div>
                    <dt>You are on the office network now</dt>
                    <dd>{network.matchedCurrentRequest ? 'Yes' : 'No'}</dd>
                  </div>
                  <div>
                    <dt>Your public IP address</dt>
                    <dd>{readableIp(network.currentClientIp) || '—'}</dd>
                  </div>
                  <div>
                    <dt>Approved office addresses</dt>
                    <dd>{network.configuredIpCount}</dd>
                  </div>
                </dl>
              ) : (
                <InlineError>
                  {healthError || 'Network verification status is unavailable.'}
                </InlineError>
              )}
              <details className={styles.more}>
                <summary>How the check works</summary>
                <p>
                  For anti-spoof protection, GPS check-in requires both an in-office GPS fix and a
                  matching approved office public egress IP. If GPS is inaccurate, HRMS can fall
                  back to the same approved office network. Browsers cannot expose the Wi-Fi name;
                  if the office public IP changes, update OFFICE_NETWORK_IPS in the production
                  environment and redeploy. Never add a home or hotspot IP to bypass verification.
                </p>
              </details>
            </Card>
          </div>
          <div className="fx-stack">
            <Card className="fx-panel">
              <h2>Work from home</h2>
              <p>
                Only people who have it turned on can ask for a day. Nothing on their computer is
                tracked.
              </p>
              <div className="form-stack">
                <label className="form-field">
                  <span>Usual limit (days a month)</span>
                  <input
                    type="number"
                    min="1"
                    max="15"
                    value={form.wfh_monthly_cap ?? 4}
                    onChange={(e) => set('wfh_monthly_cap', e.target.value)}
                    aria-describedby="wfh-help"
                  />
                  <small id="wfh-help">Saving this also saves the office settings.</small>
                </label>
                <Button
                  type="button"
                  variant="soft"
                  loading={busy}
                  onClick={() => void save({ preventDefault: () => {} })}
                >
                  Save remote-work limit
                </Button>
              </div>
            </Card>
            <Card className="fx-panel">
              <div className={styles.head}>
                <h2>Email</h2>
                {!emailError && (
                  <State ok={Boolean(emailStatus?.configured)}>
                    {emailStatus?.configured ? 'Set up' : 'Not set up'}
                  </State>
                )}
              </div>
              {emailError ? (
                <div className={styles.error} role="alert">
                  <span>{emailError}</span>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => void load()}
                    disabled={loading}
                  >
                    Retry email status
                  </button>
                </div>
              ) : emailStatus?.configured ? (
                <dl className="fx-facts">
                  <div>
                    <dt>HR mailbox</dt>
                    <dd>{emailStatus.hrNotificationEmail || 'Not set up'}</dd>
                  </div>
                  <div>
                    <dt>Sent from</dt>
                    <dd>{emailStatus.from || '—'}</dd>
                  </div>
                  <div>
                    <dt>Mail server</dt>
                    <dd>
                      {emailStatus.host || 'Configured'}, port {emailStatus.port} (
                      {emailStatus.secure ? 'Direct TLS' : 'STARTTLS'})
                    </dd>
                  </div>
                </dl>
              ) : (
                <p>
                  Request emails are not being sent. Add the SMTP settings and HR_NOTIFICATION_EMAIL
                  in the production environment, then redeploy.
                </p>
              )}
              <Button
                type="button"
                variant="soft"
                loading={emailBusy}
                disabled={!emailStatus?.configured || !emailStatus?.hrNotificationEmail}
                onClick={async () => {
                  setEmailBusy(true);
                  try {
                    await post('/admin/email-test');
                    notify('SMTP test email sent to the configured HR mailbox.');
                  } catch (e: any) {
                    setError(e.message || 'SMTP test failed.');
                  } finally {
                    setEmailBusy(false);
                  }
                }}
              >
                Send a test email
              </Button>
            </Card>
            <Card className="fx-panel">
              <div className={styles.head}>
                <h2>System health</h2>
                {health && (
                  <State ok={health.status === 'ok'}>
                    {health.status === 'ok' ? 'Working' : 'Unavailable'}
                  </State>
                )}
              </div>
              {healthLoading ? (
                <div className="loading-panel">
                  <Spinner />
                </div>
              ) : health ? (
                <dl className="fx-facts">
                  <div>
                    <dt>Database</dt>
                    <dd>
                      {health.mysqlVersion || 'Connected'}, {Math.round(health.databaseLatencyMs)}{' '}
                      ms
                    </dd>
                  </div>
                  <div>
                    <dt>Runtime</dt>
                    <dd>{health.nodeVersion}</dd>
                  </div>
                  <div>
                    <dt>Release</dt>
                    <dd>
                      {health.version} ({String(health.build).slice(0, 12)})
                    </dd>
                  </div>
                </dl>
              ) : (
                <InlineError>{healthError || 'System health is unavailable.'}</InlineError>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function State({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={`status ${ok ? 'status-success' : 'status-warning'}`}>
      <i className="status-dot" aria-hidden="true" />
      {children}
    </span>
  );
}
