'use client';

import React, { useState, useEffect } from 'react';
import { Send, CircleAlert, RefreshCw } from 'lucide-react';
import { company } from '@/lib/company';
import { get, post, patch, del, formatDate, initials, assetUrl } from '@/lib/api';
import { readableIp } from '@/lib/words';
import { useApp } from '@/lib/app-context';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card, CardHeading } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { InlineError } from '@/components/ui/InlineError';
import { StatusPill } from '@/components/ui/StatusPill';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './profile.module.css';

export default function ProfileClient() {
  const { user, setUser, notify, theme, setTheme } = useApp();
  const [profile, setProfile] = useState<any>(user);
  const [phone, setPhone] = useState(user.phone || '');
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileRetry, setProfileRetry] = useState(0);
  const [photoVersion, setPhotoVersion] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    setProfileLoading(true);
    setLoadError('');
    get('/account/profile')
      .then((r) => {
        if (!active) return;
        setProfile(r.profile);
        setPhone(r.profile.phone || '');
        setPhotoVersion(Date.now());
      })
      .catch((e) => {
        if (active) setLoadError(e.message || 'Your profile details could not be loaded.');
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profileRetry]);

  const normalizedPhone = phone.trim() || null;
  const phoneChanged = normalizedPhone !== (profile.phone || null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneChanged || busy) return;
    setBusy(true);
    setError('');
    try {
      await patch('/account/profile', { phone: normalizedPhone });
      setProfile((current: any) => ({ ...current, phone: normalizedPhone }));
      setUser((current: any) => ({ ...current, phone: normalizedPhone }));
      setPhone(normalizedPhone || '');
      notify('Your contact details were saved.');
    } catch (e: any) {
      setError(e.message || 'Your mobile number could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const uploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setError('Profile photos must be 4 MB or smaller.');
      return;
    }
    setPhotoBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('photo', file);
      await post('/account/profile/photo', form);
      setProfile((p: any) => ({ ...p, profile_photo_available: true }));
      setUser((u: any) => ({ ...u, profile_photo_available: true, photo_version: Date.now() }));
      setPhotoVersion(Date.now());
      notify('Profile photo updated.');
    } catch (e: any) {
      setError(e.message || 'The profile photo could not be updated.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const removePhoto = async () => {
    if (photoBusy) return;
    setPhotoBusy(true);
    setError('');
    try {
      await del('/account/profile/photo');
      setProfile((p: any) => ({ ...p, profile_photo_available: false }));
      setUser((u: any) => ({ ...u, profile_photo_available: false, photo_version: Date.now() }));
      setPhotoVersion(Date.now());
      notify('Profile photo removed.');
    } catch (e: any) {
      setError(e.message || 'The profile photo could not be removed.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const photoSrc = profile.profile_photo_available
    ? assetUrl('/account/profile/photo') + '?v=' + photoVersion
    : null;
  const displayRole =
    profile.role === 'SUPER_ADMIN'
      ? 'Super Admin'
      : profile.role === 'ADMIN'
        ? 'Administrator'
        : profile.user_type === 'INTERN'
          ? 'Intern'
          : 'Employee';
  const jobTitle = profile.position || profile.title || 'Team member';
  return (
    <div className="fx-stack">
      <PageTitle title="My profile" />

      {loadError && (
        <div className="profile-load-error" role="alert">
          <CircleAlert size={16} />
          <span>
            <b>We couldn’t refresh your profile.</b> {loadError}
          </span>
          <Button
            variant="soft"
            size="small"
            icon={RefreshCw}
            onClick={() => setProfileRetry((v) => v + 1)}
            disabled={profileLoading}
          >
            Retry profile details
          </Button>
        </div>
      )}
      {error && <InlineError>{error}</InlineError>}

      <section className={`${styles.identity} fx-hero`} aria-busy={profileLoading}>
        <div className={styles.photo}>
          {photoSrc ? (
            <img src={photoSrc} alt={profile.full_name || 'Profile photo'} decoding="async" />
          ) : (
            initials(profile.full_name)
          )}
        </div>
        <div className={styles.who}>
          <h2>{profile.full_name || 'Your profile'}</h2>
          <p>{jobTitle === displayRole ? jobTitle : `${jobTitle}, ${displayRole.toLowerCase()}`}</p>
          <div className={styles.photoActions}>
            <label
              className={`${styles.photoButton} button button-soft button-small`}
              title="JPG, PNG or WebP, up to 4 MB"
            >
              {photoBusy
                ? 'Updating…'
                : profile.profile_photo_available
                  ? 'Change photo'
                  : 'Add photo'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={uploadPhoto}
                disabled={photoBusy}
              />
            </label>
            {profile.profile_photo_available && (
              <button
                className="text-button"
                type="button"
                onClick={removePhoto}
                disabled={photoBusy}
              >
                {photoBusy ? 'Please wait…' : 'Remove photo'}
              </button>
            )}
          </div>
        </div>
        <StatusPill value={profile.status} />
      </section>

      <div className="fx-split">
        <div className="fx-stack">
          <Card className="fx-panel">
            <CardHeading title="Work information" />
            <div className={`${styles.facts} profile-info-grid`}>
              <div>
                <span>Employee ID</span>
                <b>{profile.employee_code || '—'}</b>
              </div>
              <div>
                <span>Work email</span>
                <b className="profile-value-wrap">{profile.email || '—'}</b>
              </div>
              <div>
                <span>Department</span>
                <b>{profile.department || 'General'}</b>
              </div>
              <div>
                <span>Branch</span>
                <b>{profile.branch || company.city}</b>
              </div>
              <div>
                <span>Employment type</span>
                <b>
                  {profile.worksAs
                    ? profile.worksAs === 'INTERN'
                      ? 'Intern'
                      : 'Employee'
                    : 'Administrator'}
                </b>
              </div>
              <div>
                <span>Joining date</span>
                <b>{formatDate(profile.joined_on)}</b>
              </div>
              <div>
                <span>Probation ends</span>
                <b>
                  {profile.probation_end_date ? formatDate(profile.probation_end_date) : 'Not set'}
                </b>
              </div>
              <div>
                <span>Reports to</span>
                <b>{profile.manager || `${company.name} administrator`}</b>
              </div>
              <div>
                <span>WFH access</span>
                <b>{profile.wfh_enabled ? 'Enabled' : 'Not enabled'}</b>
              </div>
            </div>
          </Card>

          <LearningAllowanceSection notify={notify} />
        </div>

        <div className="fx-stack">
          <Card className="fx-panel">
            <CardHeading title="Personal details" />
            <form className={styles.contact} onSubmit={save}>
              <label className="form-field">
                <span>Mobile number</span>
                <input
                  aria-label="Mobile number"
                  type="tel"
                  value={phone}
                  maxLength={32}
                  required={Boolean(user?.worksAs)}
                  autoComplete="tel"
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 …"
                  aria-describedby="profile-phone-help"
                />
              </label>
              <Button type="submit" loading={busy} disabled={!phoneChanged || profileLoading}>
                Save mobile number
              </Button>
              <p id="profile-phone-help" className={styles.help}>
                An administrator manages your name, email, role, branch, department and position.
              </p>
            </form>
          </Card>

          <ActiveDevicesCard notify={notify} />

          <Card className={`${styles.appearance} fx-panel`}>
            <CardHeading title="Appearance" />
            <div className="fx-segments" role="group" aria-label="Appearance">
              <button
                aria-pressed={theme === 'light'}
                onClick={() => setTheme('light')}
                type="button"
              >
                Light
              </button>
              <button
                aria-pressed={theme === 'dark'}
                onClick={() => setTheme('dark')}
                type="button"
              >
                Dark
              </button>
            </div>
          </Card>

          <p className={styles.footnote}>
            {company.name} does not use spyware, screen recording, webcam watching or keyboard
            tracking. Location is requested only when you choose an attendance action.
          </p>
        </div>
      </div>
    </div>
  );
}

function ActiveDevicesCard({ notify }: { notify: (message: string, type?: string) => void }) {
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revokingId, setRevokingId] = useState<string | number | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);

  const loadSessions = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await get('/auth/sessions');
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
    } catch (e: any) {
      setError(e.message || 'Your devices could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const revokeSession = async (id: string | number) => {
    setRevokingId(id);
    try {
      const res = await del('/auth/sessions/' + id);
      if (res.signedOut) {
        window.location.reload();
        return;
      }
      notify('That device was signed out.');
      await loadSessions();
    } catch (e: any) {
      notify(e.message || 'That device could not be signed out.', 'error');
    } finally {
      setRevokingId(null);
    }
  };

  const revokeAllOther = async () => {
    setRevokingAll(true);
    try {
      const res = await del('/auth/sessions');
      notify('Your other devices were signed out.');
      await loadSessions();
    } catch (e: any) {
      notify(e.message || 'Your other devices could not be signed out.', 'error');
    } finally {
      setRevokingAll(false);
    }
  };

  const [showAll, setShowAll] = useState(false);
  const otherSessions = sessions.filter((s) => !s.isCurrent);

  return (
    <Card className="fx-panel">
      <CardHeading
        title="Signed-in devices"
        action={
          otherSessions.length > 0 ? (
            <Button variant="soft" size="small" onClick={revokeAllOther} loading={revokingAll}>
              Sign out others
            </Button>
          ) : undefined
        }
      />

      {loading ? (
        <div className="loading-panel" role="status">
          <Spinner /> Loading your devices…
        </div>
      ) : error ? (
        <InlineError>{error}</InlineError>
      ) : (
        <ul className={styles.devices}>
          {(showAll ? sessions : sessions.slice(0, 3)).map((session) => (
            <li key={session.id}>
              <div>
                <b>{session.deviceName || 'Web device'}</b>
                <small>
                  {session.isCurrent
                    ? 'This device, active now'
                    : `Last active ${formatDate(session.lastActiveAt)}${session.isRememberMe ? ', remembered for 30 days' : ''}`}
                  {session.ipAddress ? `, from ${readableIp(session.ipAddress)}` : ''}
                </small>
              </div>
              {!session.isCurrent && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => revokeSession(session.id)}
                  disabled={revokingId === session.id}
                >
                  {revokingId === session.id ? 'Signing out…' : 'Sign out'}
                </button>
              )}
            </li>
          ))}
          {!showAll && sessions.length > 3 && (
            <li>
              <button type="button" className="text-button" onClick={() => setShowAll(true)}>
                Show {sessions.length - 3} more
              </button>
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}

function LearningAllowanceSection({
  notify,
}: {
  notify: (message: string, type?: string) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({ title: '', provider: '', amount: '', notes: '' });
  const [file, setFile] = useState<File | null>(null);

  const loadBudget = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await get('/enterprise/learning/budget');
      setData(res);
    } catch (e: any) {
      setError(e.message || 'Your learning allowance could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBudget();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !form.title.trim() || !form.provider.trim() || !form.amount) return;
    const amountVal = Number(form.amount);
    if (amountVal <= 0 || (data && amountVal > data.remaining_balance)) {
      setError(`Claim amount cannot exceed remaining balance (₹${data?.remaining_balance || 0}).`);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      let attachmentId = null;
      if (file) {
        const formData = new FormData();
        formData.append('file', file);
        const up = await post('/files', formData);
        attachmentId = up.id;
      }
      await post('/enterprise/learning/claims', {
        title: form.title.trim(),
        provider: form.provider.trim(),
        amount_inr: amountVal,
        invoice_attachment_id: attachmentId,
        notes: form.notes.trim() || undefined,
      });
      notify(`Your claim for ₹${amountVal} was sent for review.`);
      setForm({ title: '', provider: '', amount: '', notes: '' });
      setFile(null);
      setShowForm(false);
      await loadBudget();
    } catch (err: any) {
      setError(err.message || 'Could not submit learning claim.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="fx-panel">
      <CardHeading
        title="Learning allowance"
        subtitle="For books, courses, certifications and conferences."
        action={
          !showForm && data && data.remaining_balance > 0 ? (
            <button
              type="button"
              className="button button-soft button-small"
              onClick={() => setShowForm(true)}
            >
              New claim
            </button>
          ) : undefined
        }
      />

      {error && <InlineError>{error}</InlineError>}

      {loading ? (
        <div className="loading-panel">
          <Spinner />
        </div>
      ) : data ? (
        <div>
          <div className={styles.allowance}>
            <b>
              ₹{data.remaining_balance.toLocaleString('en-IN')}{' '}
              <small>left of ₹{data.annual_allowance.toLocaleString('en-IN')}</small>
            </b>
            <span>
              ₹{data.approved_amount.toLocaleString('en-IN')} approved, ₹
              {data.pending_amount.toLocaleString('en-IN')} waiting for review
            </span>
          </div>
          <span className="fx-meter" aria-hidden="true">
            <i
              style={{
                transform: `scaleX(${data.annual_allowance ? Math.min(1, Math.max(0, data.remaining_balance / data.annual_allowance)) : 0})`,
              }}
            />
          </span>

          {showForm && (
            <ValidatedForm onSubmit={handleSubmit} className={`${styles.learningForm} form-stack`}>
              <div className="form-two">
                <label className="form-field">
                  <span>Course or certificate</span>
                  <input
                    type="text"
                    required
                    maxLength={180}
                    placeholder="e.g. AWS Certified Solutions Architect"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                  />
                </label>
                <label className="form-field">
                  <span>Provider</span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    placeholder="e.g. Udemy, Coursera, Pearson"
                    value={form.provider}
                    onChange={(e) => setForm({ ...form, provider: e.target.value })}
                  />
                </label>
              </div>
              <div className="form-two">
                <label className="form-field">
                  <span>Amount (₹)</span>
                  <input
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    max={data.remaining_balance}
                    placeholder={`Max ₹${data.remaining_balance}`}
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  />
                </label>
                <label className="form-field">
                  <span>Receipt (PDF, JPG or PNG)</span>
                  <input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
              <label className="form-field">
                <span>How it helps your work</span>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </label>
              <div className={styles.learningFormActions}>
                <button
                  type="button"
                  className="button button-soft button-small"
                  onClick={() => setShowForm(false)}
                >
                  Cancel
                </button>
                <Button type="submit" loading={submitting} size="small" icon={Send}>
                  Submit claim
                </Button>
              </div>
            </ValidatedForm>
          )}

          {data.claims && data.claims.length > 0 ? (
            <div className={`${styles.claims} table-scroll`}>
              <table aria-label="Learning allowance claims">
                <thead>
                  <tr>
                    <th scope="col">Course or certificate</th>
                    <th scope="col">Provider</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Date</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.claims.map((c: any) => (
                    <tr key={c.id}>
                      <td>
                        <b>{c.title}</b>
                        {c.attachment_name && (
                          <small className="table-subline">{c.attachment_name}</small>
                        )}
                        {c.rejection_reason && (
                          <small className={styles.rejectionNote}>Note: {c.rejection_reason}</small>
                        )}
                      </td>
                      <td>{c.provider}</td>
                      <td>
                        <b>₹{Number(c.amount_inr).toLocaleString('en-IN')}</b>
                      </td>
                      <td>
                        {formatDate(c.created_at, {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </td>
                      <td>
                        <StatusPill value={c.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={styles.emptyClaimsText}>No claims this financial year.</p>
          )}
        </div>
      ) : null}
    </Card>
  );
}
