'use client';

import React, { useState } from 'react';
import { company } from '@/lib/company';
import { formatDate, get, post } from '@/lib/api';
import { InlineError } from '@/components/ui/InlineError';
import { PageTitle } from '@/components/ui/PageTitle';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { sentence } from '@/lib/words';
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
    <div className="fx-stack">
      <PageTitle
        title="Speak up safely"
        description="Raise a concern in confidence with the Internal Complaints Committee (ICC) or HR leadership. You can stay anonymous."
      />

      <div className="fx-split">
        <section className="card fx-panel">
          {submittedRef ? (
            <div className={styles.filed} role="status">
              <h2>Your report has been received</h2>
              <p>
                Save this code. It is the only way to check progress on an anonymous report, and it
                will not be shown again.
              </p>
              <code>{submittedRef}</code>
              <p>
                The ICC and HR leadership review every report. An anonymous report is stored without
                your name, employee ID or email.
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
            <>
              <div className="card-heading">
                <div>
                  <h2>Submit a confidential report</h2>
                  <p>
                    Protected by the POSH Act 2013 and {company.name}’s Good Samaritan whistleblower
                    safeguards.
                  </p>
                </div>
              </div>
              <ValidatedForm onSubmit={handleSubmit} className={`${styles.form} form-stack`}>
                {submitError && <InlineError>{submitError}</InlineError>}
                <label className="form-field">
                  <span>What is it about?</span>
                  <div className="select-wrap">
                    <select
                      aria-label="What is it about?"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as any)}
                    >
                      <option value="POSH">Sexual harassment (PoSH), goes to the ICC</option>
                      <option value="GOOD_SAMARITAN">
                        Whistleblowing: financial, legal or ethical
                      </option>
                      <option value="GENERAL_GRIEVANCE">
                        General grievance: conduct or management
                      </option>
                    </select>
                  </div>
                </label>
                <label className="form-field">
                  <span>Subject</span>
                  <input
                    aria-label="Subject"
                    placeholder="A short summary"
                    minLength={3}
                    maxLength={180}
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                  />
                </label>
                <label className="form-field">
                  <span>What happened?</span>
                  <textarea
                    aria-label="What happened?"
                    placeholder="Dates, places, people involved and anything else that helps. At least 10 characters."
                    rows={7}
                    required
                    minLength={10}
                    maxLength={5000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
                <label className={styles.anonymous}>
                  <input
                    type="checkbox"
                    checked={isAnonymous}
                    onChange={(e) => setIsAnonymous(e.target.checked)}
                  />
                  <span>
                    <b>Submit anonymously</b>
                    <small>
                      {isAnonymous
                        ? 'Your name, employee ID and email will not be linked to this report. Keep the code you get to follow it.'
                        : 'Your name and company email will be visible only to the ICC and HR leadership.'}
                    </small>
                  </span>
                </label>
                <button className="button button-primary" type="submit" disabled={submitting}>
                  {submitting ? 'Submitting…' : 'Submit report'}
                </button>
              </ValidatedForm>
            </>
          )}
        </section>

        <section className="card fx-panel">
          <div className="card-heading">
            <div>
              <h2>Track a report</h2>
              <p>Enter the code you were given.</p>
            </div>
          </div>
          <ValidatedForm onSubmit={handleTrack} className={styles.trackRow}>
            <input
              className="input"
              name="reference"
              aria-label="Report reference code"
              autoComplete="off"
              spellCheck={false}
              placeholder="FX-GRIEV-XXXX-XXXX"
              value={trackCode}
              onChange={(e) => setTrackCode(e.target.value)}
              required
            />
            <button className="button button-soft" type="submit" disabled={tracking}>
              {tracking ? 'Checking…' : 'Track'}
            </button>
          </ValidatedForm>
          {trackError && <InlineError>{trackError}</InlineError>}
          {trackedRecord && (
            <div className={styles.tracked} role="status">
              <Status value={trackedRecord.status} />
              <h3>{trackedRecord.subject}</h3>
              <dl className="fx-facts">
                <div>
                  <dt>Code</dt>
                  <dd>{trackedRecord.reference_code}</dd>
                </div>
                <div>
                  <dt>Kind</dt>
                  <dd>
                    {trackedRecord.category === 'POSH'
                      ? 'Sexual harassment (PoSH)'
                      : sentence(trackedRecord.category)}
                  </dd>
                </div>
                <div>
                  <dt>Submitted</dt>
                  <dd>{formatDate(trackedRecord.created_at)}</dd>
                </div>
                {trackedRecord.resolved_at && (
                  <div>
                    <dt>Resolved</dt>
                    <dd>{formatDate(trackedRecord.resolved_at)}</dd>
                  </div>
                )}
              </dl>
              {trackedRecord.resolution_notes ? (
                <>
                  <h4>Note from the ICC or HR</h4>
                  <p>{trackedRecord.resolution_notes}</p>
                </>
              ) : (
                <p>Your report is under review. Updates will appear here.</p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default GrievancePage;
