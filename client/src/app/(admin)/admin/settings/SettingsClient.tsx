'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  RefreshCw,
  CircleAlert,
  Clock3,
  ShieldCheck,
  House,
  MapPin,
  ArrowRight,
} from 'lucide-react';
import Link from 'next/link';
import { get, put, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card, CardHeading } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { InlineError } from '@/components/ui/InlineError';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './settings.module.css';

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
        eyebrow="ONE OFFICE · CLEAR RULES"
        title="Office settings"
        description="Manage Pune HQ verification and the current WFH limit."
        action={
          <button
            type="button"
            className="button button-soft"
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
        <Card className="settings-loading">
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
        <div className={`${styles.layout} settings-layout`}>
          <div className={`${styles.main} settings-main`}>
            <Card className="settings-card">
              <CardHeading
                title="Pune HQ attendance"
                subtitle="GPS check-in requires both the office geofence and approved office network; the network can also serve as the fallback when GPS is inaccurate."
              />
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
                    <span>
                      Geofence radius <small>(metres)</small>
                    </span>
                    <input
                      type="number"
                      min="20"
                      max="1000"
                      value={form.geofence_meters ?? ''}
                      onChange={(e) => set('geofence_meters', e.target.value)}
                      required
                    />
                  </label>
                  <label className="form-field">
                    <span>
                      Maximum GPS accuracy <small>(metres)</small>
                    </span>
                    <input
                      type="number"
                      min="20"
                      max="250"
                      value={form.gps_max_accuracy_meters ?? ''}
                      onChange={(e) => set('gps_max_accuracy_meters', e.target.value)}
                      required
                    />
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
                <div className="locked-policy">
                  <span>
                    <Clock3 size={16} />
                  </span>
                  <div>
                    <b>Attendance rules</b>
                    <small>
                      9:00 AM–6:00 PM · Monday–Saturday · late at 9:30 AM · fixed 30-minute lunch
                    </small>
                  </div>
                  <span className="locked-badge">
                    <ShieldCheck size={12} /> CURRENT POLICY
                  </span>
                </div>
                <Button type="submit" loading={busy}>
                  Save office settings
                </Button>
              </ValidatedForm>
            </Card>

            <Card className="settings-card">
              <CardHeading
                title="Office network verification"
                subtitle="When GPS is inaccurate, HRMS falls back to the public IP seen by the API and checks it against OFFICE_NETWORK_IPS—not the Wi-Fi name or connection icon."
              />
              {healthLoading ? (
                <div className="settings-loading">
                  <Spinner />
                </div>
              ) : network ? (
                <div className="settings-health-grid">
                  <div>
                    <small>Configuration</small>
                    <b>{network.configured ? 'Ready' : 'Not configured'}</b>
                  </div>
                  <div>
                    <small>Public IP match</small>
                    <b>
                      {network.matchedCurrentRequest ? 'Matches allow-list' : 'No allow-list match'}
                    </b>
                  </div>
                  <div>
                    <small>IP seen by API</small>
                    <b>{network.currentClientIp || '—'}</b>
                  </div>
                  <div>
                    <small>Allow-listed IPs</small>
                    <b>{network.configuredIpCount}</b>
                  </div>
                  <div>
                    <small>Attendance gate</small>
                    <b>
                      {network.configured
                        ? 'GPS or Wi-Fi'
                        : 'GPS geofence · Wi-Fi fallback needs setup'}
                    </b>
                  </div>
                  <div>
                    <small>Tracking</small>
                    <b>One-time check only</b>
                  </div>
                </div>
              ) : (
                <InlineError>
                  {healthError || 'Network verification status is unavailable.'}
                </InlineError>
              )}
              <div className="privacy-promise">
                <ShieldCheck size={16} />
                <span>
                  For anti-spoof protection, GPS check-in requires both an in-office GPS fix and a
                  matching approved office public egress IP. If GPS is inaccurate, HRMS can fall
                  back to the same approved office network. Browsers cannot expose the Wi-Fi name;
                  if the office public IP changes, update OFFICE_NETWORK_IPS in the production
                  environment and redeploy. Never add a home or hotspot IP to bypass verification.
                </span>
              </div>
            </Card>

            <Card className="settings-card">
              <CardHeading
                title="System health"
                subtitle="Runtime and database diagnostics for administrators."
                action={
                  <span className="live-tag">
                    <i /> OPERATIONAL VIEW
                  </span>
                }
              />
              {healthLoading ? (
                <div className="settings-loading">
                  <Spinner />
                </div>
              ) : health ? (
                <div className="settings-health-grid">
                  <div>
                    <small>API status</small>
                    <b>{health.status === 'ok' ? 'Operational' : 'Unavailable'}</b>
                  </div>
                  <div>
                    <small>Database</small>
                    <b>{health.mysqlVersion || 'Connected'}</b>
                  </div>
                  <div>
                    <small>DB latency</small>
                    <b>{health.databaseLatencyMs} ms</b>
                  </div>
                  <div>
                    <small>Runtime</small>
                    <b>{health.nodeVersion}</b>
                  </div>
                  <div>
                    <small>Release</small>
                    <b>{health.version}</b>
                  </div>
                  <div>
                    <small>Build</small>
                    <b>{String(health.build).slice(0, 12)}</b>
                  </div>
                </div>
              ) : (
                <InlineError>{healthError || 'System health is unavailable.'}</InlineError>
              )}
            </Card>

            <Card className="settings-card">
              <CardHeading
                title="Email notifications"
                subtitle="All HR request emails are sent to one designated HR mailbox for a durable record."
                action={
                  <span
                    className={`live-tag ${emailStatus?.configured ? '' : 'settings-email-off'}`}
                  >
                    <i /> {emailStatus?.configured ? 'SMTP READY' : 'SMTP NOT CONFIGURED'}
                  </span>
                }
              />
              {emailError ? (
                <div className="settings-inline-error" role="alert">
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
                <div className="settings-health-grid">
                  <div>
                    <small>SMTP host</small>
                    <b>{emailStatus.host || 'Configured'}</b>
                  </div>
                  <div>
                    <small>Port</small>
                    <b>{emailStatus.port}</b>
                  </div>
                  <div>
                    <small>Transport</small>
                    <b>{emailStatus.secure ? 'Direct TLS' : 'STARTTLS'}</b>
                  </div>
                  <div>
                    <small>Sender</small>
                    <b>{emailStatus.from || '—'}</b>
                  </div>
                  <div>
                    <small>HR mailbox</small>
                    <b>{emailStatus.hrNotificationEmail || 'Not configured'}</b>
                  </div>
                </div>
              ) : (
                <div className="privacy-promise">
                  <ShieldCheck size={16} />
                  <span>
                    Configure the SMTP settings and HR_NOTIFICATION_EMAIL in the production
                    environment, then redeploy.
                  </span>
                </div>
              )}
              <div className="settings-email-actions">
                <button
                  type="button"
                  className="button button-soft"
                  disabled={
                    !emailStatus?.configured || !emailStatus?.hrNotificationEmail || emailBusy
                  }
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
                  {emailBusy ? 'Sending…' : 'Send test email to HR mailbox'}
                </button>
              </div>
            </Card>

            <Card className="settings-card">
              <CardHeading
                title="Remote work"
                subtitle="The usual guideline is up to 4 days per month, with manager approval."
              />
              <div className="wfh-cap-row">
                <div className="wfh-cap-icon">
                  <House size={18} />
                </div>
                <div>
                  <b>Typical monthly limit</b>
                  <small>Only employees with WFH enabled can request a day.</small>
                </div>
                <div className="cap-input">
                  <input
                    type="number"
                    min="1"
                    max="15"
                    aria-label="Typical monthly limit"
                    value={form.wfh_monthly_cap ?? 4}
                    onChange={(e) => set('wfh_monthly_cap', e.target.value)}
                  />
                  <span>days / month</span>
                </div>
              </div>
              <div className="settings-remote-save">
                <Button
                  type="button"
                  variant="soft"
                  loading={busy}
                  onClick={() => void save({ preventDefault: () => {} })}
                >
                  Save remote-work limit
                </Button>
                <small>This saves the current office and WFH settings together.</small>
              </div>
              <div className="privacy-promise">
                <ShieldCheck size={16} />
                <span>
                  No spyware, screen recording, webcam watching or keyboard tracking. WFH is
                  trust-based; performance is measured through delivery.
                </span>
              </div>
            </Card>
          </div>
          <div className={`${styles.side} settings-side`}>
            <Card className="office-map-card">
              <div className="map-drawing">
                <div className="map-grid-lines" />
                <div className="map-ring map-ring-one" />
                <div className="map-ring map-ring-two" />
                <span className="map-pin">
                  <MapPin size={20} fill="currentColor" />
                </span>
                <span className="map-label">PUNE HQ</span>
              </div>
              <div className="map-caption">
                <span className="office-live">
                  <i /> OFFICE GEOGRAPHY
                </span>
                <b>{form.office_name}</b>
                <small>
                  {Number(form.office_latitude).toFixed(6)}° N ·{' '}
                  {Number(form.office_longitude).toFixed(6)}° E
                </small>
                <span className="radius-label">
                  <i /> {form.geofence_meters} m geofence
                </span>
              </div>
            </Card>
            <Card className="settings-note">
              <span className="note-shield">
                <ShieldCheck size={18} />
              </span>
              <h3>Respect is built in.</h3>
              <p>
                Location is sampled only for an attendance action and stored as a verification
                record. The app has no background location or continuous tracking.
              </p>
              <Link className="text-link" href="/admin/attendance">
                Review the attendance data <ArrowRight size={14} />
              </Link>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
