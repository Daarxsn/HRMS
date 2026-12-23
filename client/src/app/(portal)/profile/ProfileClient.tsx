'use client';

import React, { useState, useEffect } from 'react';
import { Send, CircleAlert, RefreshCw } from 'lucide-react';
import { get, post, patch, del, formatDate, initials, assetUrl } from '@/lib/api';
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
  return (
    <>
      <PageTitle eyebrow="YOUR PROFILE" title="My profile" />

      {profileLoading && (
        <div className="profile-loading-strip" role="status">
          <Spinner />
          <span>Syncing your work details…</span>
        </div>
      )}
      {loadError && (
        <div className="profile-load-error" role="alert">
          <span>
            <CircleAlert size={17} />
          </span>
          <div>
            <b>We couldn’t refresh your profile.</b>
            <p>{loadError}</p>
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
        </div>
      )}
      {error && <InlineError>{error}</InlineError>}

      <div className={`${styles.profilePage} profile-page`} aria-busy={profileLoading}>
        <Card className={`${styles.identity} profile-identity-card`}>
          <div className="profile-identity">
            <div className={`${styles.avatar} profile-identity-avatar`}>
              {photoSrc ? (
                <img src={photoSrc} alt={profile.full_name || 'Profile photo'} decoding="async" />
              ) : (
                initials(profile.full_name)
              )}
            </div>
            <div className="profile-identity-copy">
              <h2>{profile.full_name || 'Your profile'}</h2>
              <p>
                {profile.position || profile.title || 'Team member'} · {displayRole}
              </p>
              <div
                className={`${styles.photoActions} profile-photo-actions profile-photo-actions-clean`}
              >
                <label className={'photo-button' + (photoBusy ? ' photo-button-busy' : '')}>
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
                    className="photo-remove-button"
                    type="button"
                    onClick={removePhoto}
                    disabled={photoBusy}
                  >
                    {photoBusy ? 'Please wait…' : 'Remove photo'}
                  </button>
                )}
                <span className={`${styles.photoHint} profile-photo-hint`}>
                  JPG, PNG or WebP · Up to 4 MB
                </span>
              </div>
            </div>
            <StatusPill value={profile.status} />
          </div>
        </Card>

        <Card className="profile-info-card">
          <CardHeading title="Work information" />
          <div className="profile-info-grid">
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
              <b>{profile.branch || 'Pune'}</b>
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
              <b>{profile.manager || 'Falchion Xeniaa administrator'}</b>
            </div>
            <div>
              <span>WFH access</span>
              <b>{profile.wfh_enabled ? 'Enabled' : 'Not enabled'}</b>
            </div>
          </div>
        </Card>

        <Card className="profile-info-card profile-contact-card">
          <CardHeading title="Personal details" />
          <form className={`${styles.contact} profile-contact-form`} onSubmit={save}>
            <label className="form-field">
              <span>Mobile number</span>
              <input
                aria-label="Mobile number"
                type="tel"
                value={phone}
                maxLength={32}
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
              Name, work email, role, branch, department and position are managed by administrators.
            </p>
          </form>
        </Card>

        <Card className={`${styles.appearance} profile-preferences-card`}>
          <div className="preference-row">
            <b>Appearance</b>
            <div className="preference-segment" role="group" aria-label="Appearance">
              <button
                className={theme === 'light' ? 'active' : ''}
                aria-pressed={theme === 'light'}
                onClick={() => setTheme('light')}
                type="button"
              >
                Light
              </button>
              <button
                className={theme === 'dark' ? 'active' : ''}
                aria-pressed={theme === 'dark'}
                onClick={() => setTheme('dark')}
                type="button"
              >
                Dark
              </button>
            </div>
          </div>
        </Card>

        <LearningAllowanceSection notify={notify} />

        <ActiveDevicesCard notify={notify} />

        <p className={styles.footnote}>
          Falchion Xeniaa does not use spyware, screen recording, webcam watching or keyboard
          tracking. Location is requested only when you choose an attendance action.
        </p>
      </div>
    </>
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
      setError(e.message || 'Could not load active sessions.');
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
      notify('Device session was disconnected.');
      await loadSessions();
    } catch (e: any) {
      notify(e.message || 'Could not revoke device session.', 'error');
    } finally {
      setRevokingId(null);
    }
  };

  const revokeAllOther = async () => {
    setRevokingAll(true);
    try {
      const res = await del('/auth/sessions');
      notify(`Disconnected ${res.revokedCount || 'all'} other device session(s).`);
      await loadSessions();
    } catch (e: any) {
      notify(e.message || 'Could not disconnect other sessions.', 'error');
    } finally {
      setRevokingAll(false);
    }
  };

  const otherSessions = sessions.filter((s) => !s.isCurrent);

  return (
    <Card className="profile-preferences-card profile-sessions-card">
      <CardHeading
        title="Active devices & sessions"
        action={
          otherSessions.length > 0 ? (
            <Button variant="soft" size="small" onClick={revokeAllOther} loading={revokingAll}>
              Sign out other devices
            </Button>
          ) : undefined
        }
      />

      {loading ? (
        <div className={`${styles.sessionsLoading} table-message`}>
          <Spinner /> Loading authorized devices…
        </div>
      ) : error ? (
        <div className={`${styles.sessionsError} inline-alert alert-error`}>
          <CircleAlert size={16} />
          {error}
        </div>
      ) : (
        <div className={`${styles.sessionsList} device-sessions-list`}>
          {sessions.map((session) => (
            <div key={session.id} className={`${styles.sessionItem} device-session-item`}>
              <div>
                <div className={styles.sessionTitleRow}>
                  <b className={styles.sessionTitle}>{session.deviceName || 'Web Device'}</b>
                  {session.isCurrent ? (
                    <span className={`${styles.sessionCurrentPill} status-pill status-pill-active`}>
                      This device
                    </span>
                  ) : (
                    <span className={styles.sessionSubMeta}>
                      {session.isRememberMe ? 'Remembered · 30d' : 'Standard session'}
                    </span>
                  )}
                </div>
                <small className={styles.sessionMetaLine}>
                  {session.ipAddress ? `IP: ${session.ipAddress} · ` : ''}
                  {session.isCurrent
                    ? 'Active now'
                    : `Last active ${formatDate(session.lastActiveAt)}`}
                </small>
              </div>
              {!session.isCurrent && (
                <button
                  type="button"
                  className={`${styles.revokeButton} button button-soft button-small`}
                  onClick={() => revokeSession(session.id)}
                  disabled={revokingId === session.id}
                >
                  {revokingId === session.id ? 'Revoking…' : 'Revoke'}
                </button>
              )}
            </div>
          ))}
        </div>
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
      setError(e.message || 'Could not load Learning & Development allowance.');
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
      notify(`L&D claim for ₹${amountVal} submitted for admin review.`);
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

  const spentOrCommitted = (data?.approved_amount || 0) + (data?.pending_amount || 0);
  const percentUsed = data?.annual_allowance
    ? Math.min(100, Math.round((spentOrCommitted / data.annual_allowance) * 100))
    : 0;

  return (
    <Card className="profile-info-card learning-allowance-card">
      <CardHeading
        title="Learning & Development Allowance"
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
        <div className={styles.learningLoading}>
          <Spinner />
        </div>
      ) : data ? (
        <div>
          <p className={styles.learningSummary}>
            <b>₹{data.remaining_balance.toLocaleString('en-IN')}</b> left of ₹
            {data.annual_allowance.toLocaleString('en-IN')} · ₹
            {data.approved_amount.toLocaleString('en-IN')} approved · ₹
            {data.pending_amount.toLocaleString('en-IN')} pending review
          </p>
          <div className={`${styles.learningProgress} leave-progress`}>
            <span style={{ width: `${percentUsed}%` }} />
          </div>

          {showForm && (
            <ValidatedForm onSubmit={handleSubmit} className={`${styles.learningForm} form-stack`}>
              <div className="form-two">
                <label className="form-field">
                  <span>Course / Certification Title</span>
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
                  <span>Platform / Provider</span>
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
                  <span>Reimbursement Amount (₹)</span>
                  <input
                    type="number"
                    required
                    min="1"
                    max={data.remaining_balance}
                    placeholder={`Max ₹${data.remaining_balance}`}
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  />
                </label>
                <label className="form-field">
                  <span>Receipt / Invoice (PDF, JPG, PNG)</span>
                  <input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
              <label className="form-field">
                <span>Learning context / Relevance</span>
                <textarea
                  rows={2}
                  maxLength={1000}
                  placeholder="How does this course enhance your role at Falchion Xeniaa?"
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
            <div className="table-scroll">
              <table aria-label="Learning allowance claims">
                <thead>
                  <tr>
                    <th scope="col">COURSE / CERTIFICATION</th>
                    <th scope="col">PROVIDER</th>
                    <th scope="col">AMOUNT</th>
                    <th scope="col">DATE</th>
                    <th scope="col">STATUS</th>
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
                        {formatDate(String(c.created_at).slice(0, 10), {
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
            <p className={styles.emptyClaimsText}>No claims submitted for this fiscal year yet.</p>
          )}
        </div>
      ) : null}
    </Card>
  );
}
