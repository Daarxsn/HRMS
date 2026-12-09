'use client';

import React, { useState } from 'react';
import { Check, ShieldAlert } from 'lucide-react';
import { formatDate, get, post } from '@/lib/api';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { Status } from '@/components/hr/EnterpriseShared';
import styles from './grievance.module.css';

export function GrievancePage() {
  const [category, setCategory] = useState<'POSH' | 'GOOD_SAMARITAN' | 'GENERAL_GRIEVANCE'>('POSH');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  // Tracking
  const [trackCode, setTrackCode] = useState('');
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [trackedRecord, setTrackedRecord] = useState<any>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    // The form already blocks empty fields; these cover text that is long enough only because of spaces.
    if (!subject.trim()) {
      setSubmitError('Add a subject so the committee can triage your report.');
      return;
    }
    if (description.trim().length < 10) {
      setSubmitError('Describe the issue in at least 10 characters (spaces do not count).');
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await post('/enterprise/grievances', {
        category,
        subject: subject.trim(),
        description: description.trim(),
        is_anonymous: isAnonymous,
      });
      setSubmittedRef(res.reference_code);
      setSubject('');
      setDescription('');
    } catch (err: any) {
      setSubmitError(err.message || 'Could not submit report. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackCode.trim() || tracking) return;
    setTracking(true);
    setTrackError('');
    setTrackedRecord(null);
    try {
      const res = await get(`/enterprise/grievances/track/${encodeURIComponent(trackCode.trim())}`);
      setTrackedRecord(res.grievance);
    } catch (err: any) {
      setTrackError(err.message || 'Grievance reference code not found.');
    } finally {
      setTracking(false);
    }
  };

  return (
    <div className={`${styles.page} enterprise-page grievance-page`}>
      <section className="enterprise-hero grievance-hero">
        <div>
          <div className="eyebrow" style={{ color: 'var(--fx-gold, #DAAF51)' }}>
            SECURITY · POSH & WHISTLEBLOWER CHANNELS
          </div>
          <h1>Speak up with cryptographic trust.</h1>
          <p>
            Falchion Xeniaa is committed to an ethical, safe, and transparent workplace. Submit
            confidential concerns directly to the Internal Complaints Committee (ICC) or HR
            leadership with optional end-to-end anonymity.
          </p>
        </div>
        <div className="employee-policy-hero-mark" aria-hidden="true">
          <ShieldAlert size={36} color="var(--fx-red, #931314)" />
          <span>
            ZERO
            <br />
            TOLERANCE
          </span>
        </div>
      </section>

      <div className={`${styles.layout} grievance-layout`}>
        {/* Submission Form */}
        <section className="card">
          <div className="card-heading">
            <div>
              <h2>Submit a Confidential Report</h2>
              <p>
                Protected by the POSH Act 2013 and Falchion Xeniaa Good Samaritan Whistleblower
                safeguards.
              </p>
            </div>
          </div>

          {submittedRef ? (
            <div
              style={{
                padding: '24px',
                background: 'rgba(218, 175, 81, 0.08)',
                borderRadius: '12px',
                border: '1px solid var(--fx-gold, #DAAF51)',
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  display: 'inline-flex',
                  padding: '12px',
                  borderRadius: '50%',
                  background: 'var(--fx-gold, #DAAF51)',
                  color: '#111',
                  marginBottom: '14px',
                }}
              >
                <Check size={28} />
              </div>
              <h3 style={{ fontSize: '20px', marginBottom: '8px' }}>Report Securely Filed</h3>
              <p style={{ color: 'var(--color-text-muted, #666)', marginBottom: '16px' }}>
                Your report has been received. Save this unique reference code to check
                investigation progress anonymously:
              </p>
              <div
                style={{
                  fontSize: '24px',
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                  color: 'var(--fx-red, #931314)',
                  padding: '12px 20px',
                  background: 'var(--color-surface, #fff)',
                  border: '2px dashed var(--fx-gold, #DAAF51)',
                  borderRadius: '8px',
                  display: 'inline-block',
                  marginBottom: '18px',
                }}
              >
                {submittedRef}
              </div>
              <p
                style={{
                  fontSize: '13px',
                  color: 'var(--color-text-muted, #777)',
                  marginBottom: '20px',
                }}
              >
                The ICC and HR leadership review every submission. No metadata tying back to your
                identity is retained when submitted anonymously.
              </p>
              <button
                className="button button-soft"
                type="button"
                onClick={() => setSubmittedRef(null)}
              >
                Submit another report
              </button>
            </div>
          ) : (
            <ValidatedForm onSubmit={handleSubmit} className="form-stack">
              {submitError && (
                <div className="inline-error" role="alert">
                  {submitError}
                </div>
              )}

              <label className="enterprise-field-label">
                Complaint Category
                <select
                  aria-label="Complaint Category"
                  className="input"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as any)}
                >
                  <option value="POSH">
                    Prevention of Sexual Harassment (PoSH) · Routed to ICC
                  </option>
                  <option value="GOOD_SAMARITAN">
                    Good Samaritan · Whistleblower / Financial / Ethical
                  </option>
                  <option value="GENERAL_GRIEVANCE">
                    General Grievance · Workplace Conduct / Management
                  </option>
                </select>
              </label>

              <label className="enterprise-field-label">
                Subject
                <input
                  className="input"
                  aria-label="Subject"
                  placeholder="Brief summary of the issue or incident"
                  maxLength={180}
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </label>

              <label className="enterprise-field-label">
                Detailed Statement & Evidence
                <textarea
                  className="input enterprise-textarea"
                  aria-label="Detailed statement and evidence"
                  placeholder="Describe the incident, dates, locations, persons involved, or any relevant details. (Minimum 10 characters)"
                  rows={6}
                  required
                  minLength={10}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>

              <div
                style={{
                  padding: '14px',
                  background: 'var(--color-surface-2, rgba(0,0,0,0.03))',
                  borderRadius: '8px',
                  border: '1px solid var(--color-border, #eee)',
                }}
              >
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isAnonymous}
                    onChange={(e) => setIsAnonymous(e.target.checked)}
                    style={{ width: '18px', height: '18px' }}
                  />
                  Submit Anonymously
                </label>
                <p
                  style={{
                    fontSize: '12px',
                    color: 'var(--color-text-muted, #666)',
                    margin: '6px 0 0 28px',
                  }}
                >
                  {isAnonymous
                    ? 'Your identity, employee ID, and contact details will NOT be linked to this submission. Keep your tracking reference code to check updates.'
                    : 'Your name and company email will be visible only to the authorized ICC committee / HR leadership.'}
                </p>
              </div>

              <button className="button button-primary" type="submit" disabled={submitting}>
                {submitting ? 'Submitting securely…' : 'Submit Confidential Report'}
              </button>
            </ValidatedForm>
          )}
        </section>

        {/* Tracker Panel */}
        <section className="card">
          <div className="card-heading">
            <div>
              <h2>Track Report Status</h2>
              <p>Check the active status of any previously submitted report.</p>
            </div>
          </div>

          <ValidatedForm
            onSubmit={handleTrack}
            className="form-stack"
            style={{ marginBottom: '20px' }}
          >
            <div className={styles.trackRow} style={{ display: 'flex', gap: '8px' }}>
              <input
                className="input"
                name="reference"
                aria-label="Report reference code"
                autoComplete="off"
                spellCheck={false}
                placeholder="e.g. FX-GRIEV-XXXX-XXXX"
                value={trackCode}
                onChange={(e) => setTrackCode(e.target.value)}
                required
              />
              <button className="button button-primary" type="submit" disabled={tracking}>
                {tracking ? 'Checking…' : 'Track'}
              </button>
            </div>
          </ValidatedForm>

          {trackError && (
            <div className="inline-error" role="alert">
              {trackError}
            </div>
          )}

          {trackedRecord && (
            <div
              style={{
                padding: '18px',
                background: 'var(--color-surface-2, rgba(0,0,0,0.03))',
                borderRadius: '10px',
                border: '1px solid var(--color-border, #ddd)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '12px',
                }}
              >
                <code style={{ fontWeight: 800, color: 'var(--fx-gold, #DAAF51)' }}>
                  {trackedRecord.reference_code}
                </code>
                <Status value={trackedRecord.status} />
              </div>
              <div style={{ marginBottom: '8px' }}>
                <small style={{ color: 'var(--color-text-muted, #666)' }}>Category:</small>{' '}
                <b>{trackedRecord.category.replaceAll('_', ' ')}</b>
              </div>
              <div style={{ marginBottom: '8px' }}>
                <small style={{ color: 'var(--color-text-muted, #666)' }}>Subject:</small>{' '}
                <b>{trackedRecord.subject}</b>
              </div>
              <div style={{ marginBottom: '12px' }}>
                <small style={{ color: 'var(--color-text-muted, #666)' }}>Filed on:</small>{' '}
                {formatDate(trackedRecord.created_at)}
              </div>
              {trackedRecord.resolution_notes ? (
                <div
                  style={{
                    padding: '12px',
                    background: 'var(--color-bg, #fff)',
                    border: '1px solid var(--color-border, #ccc)',
                    borderRadius: '8px',
                  }}
                >
                  <b
                    style={{
                      fontSize: '13px',
                      display: 'block',
                      marginBottom: '4px',
                      color: 'var(--fx-red, #931314)',
                    }}
                  >
                    ICC / HR Case Notes:
                  </b>
                  <p style={{ margin: 0, fontSize: '13px', whiteSpace: 'pre-wrap' }}>
                    {trackedRecord.resolution_notes}
                  </p>
                  {trackedRecord.resolved_at && (
                    <small style={{ color: '#888', display: 'block', marginTop: '6px' }}>
                      Resolved on {formatDate(trackedRecord.resolved_at)}
                    </small>
                  )}
                </div>
              ) : (
                <p
                  style={{
                    fontSize: '13px',
                    color: 'var(--color-text-muted, #777)',
                    fontStyle: 'italic',
                    margin: 0,
                  }}
                >
                  Case is currently under active review. Further updates will be reflected here.
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default GrievancePage;
