'use client';

import React, { useState } from 'react';
import { TIME_ZONE } from '@/lib/zone';
import { formatDate } from '@/lib/api';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { Modal } from '@/components/ui/Modal';
import { sentence } from '@/lib/words';
import styles from './hr.module.css';

/** One figure in a row of figures (.fx-cluster). */
export function Metric({
  label,
  value,
  detail,
  tone,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  detail?: React.ReactNode;
  tone?: string;
}) {
  return (
    <div className="fx-reading">
      <span>
        {tone && <i style={{ '--tone': tone } as React.CSSProperties} aria-hidden="true" />}
        {label}
      </span>
      <b>{value}</b>
      {detail && <small>{detail}</small>}
    </div>
  );
}

const GOOD = ['ACTIVE', 'APPROVED', 'COMPLETED', 'PUBLISHED', 'RESOLVED', 'AVAILABLE'];
const WAITING = ['PENDING', 'IN_PROGRESS', 'UNDER_INVESTIGATION', 'EXPIRING', 'OPEN', 'REPAIR'];
const BAD = ['REJECTED', 'BLOCKED', 'EXPIRED', 'INACTIVE', 'FAIL', 'DEGRADED'];

/** A stored status in words, with a dot in its colour. */
export function Status({ value }: { value: any }) {
  const code = String(value || '').toUpperCase();
  const tone = GOOD.includes(code)
    ? ' status-success'
    : WAITING.includes(code)
      ? ' status-warning'
      : BAD.includes(code)
        ? ' status-danger'
        : '';
  return (
    <span className={'status' + tone}>
      <i className="status-dot" aria-hidden="true" />
      {code === 'REJECTED' ? 'Declined' : sentence(code) || '—'}
    </span>
  );
}

/** The title row of a section: what it is, one line if it needs one, and its one action. */
export function SectionHead({
  title,
  note,
  children,
}: {
  title: string;
  note?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className={styles.head}>
      <div>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </div>
      {children}
    </header>
  );
}

/** Says a list could not load, so a failure never looks like an empty list. */
export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="admin-empty-recovery" role="alert">
      <b>{message}</b>
      <button className="button button-soft button-small" type="button" onClick={retry}>
        Try again
      </button>
    </div>
  );
}

const CHECK_NAMES: Record<string, string> = {
  database: 'Database',
  employee_directory: 'Employee list',
  audit_trail: 'Audit trail',
  hr_documents: 'HR documents',
  policy_center: 'Policies',
  asset_register: 'Assets',
  private_object_storage: 'File storage',
};

/** The system checks: one line when all is well, opened by itself when something is not. */
export function SystemChecks({ readiness }: { readiness: any }) {
  const checks: any[] = readiness?.checks || [];
  const failing = checks.filter((c) => c.status !== 'PASS');
  if (!checks.length) return null;
  return (
    <details className={`card ${styles.checks}`} open={failing.length > 0}>
      <summary>
        {failing.length
          ? `${failing.length} of ${checks.length} system checks failed`
          : `All ${checks.length} system checks passed`}
      </summary>
      <ul>
        {checks.map((c) => {
          const ok = c.status === 'PASS';
          return (
            <li key={c.key}>
              <i
                style={
                  {
                    '--tone': ok ? 'var(--status-green)' : 'var(--status-red)',
                  } as React.CSSProperties
                }
                aria-hidden="true"
              />
              <span>
                {CHECK_NAMES[c.key] || sentence(c.key)}: {ok ? 'working' : c.detail}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/** Asks for a reason before a claim is declined. */
export function DeclineModal({
  title,
  subtitle,
  placeholder,
  confirm,
  close,
}: {
  title: string;
  subtitle: string;
  placeholder: string;
  confirm: (reason: string) => Promise<void>;
  close: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} subtitle={subtitle} close={close}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          await confirm(reason);
          setBusy(false);
        }}
      >
        <label className="form-field">
          <span>Reason they will see</span>
          <textarea
            className="input"
            placeholder={placeholder}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <div className="form-modal-actions">
          <button className="button button-soft" type="button" onClick={close}>
            Cancel
          </button>
          <button className="button button-danger" type="submit" disabled={busy}>
            {busy ? 'Declining…' : 'Decline'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function documentExpiry(value: any) {
  if (!value) return { label: 'No expiry date', state: 'none' };
  const date = String(value).slice(0, 10);
  const days = Math.ceil(
    (Date.parse(date + 'T00:00:00Z') - Date.parse(today() + 'T00:00:00Z')) / 86400000,
  );
  if (days < 0)
    return {
      label: 'Expired ' + Math.abs(days) + (days === -1 ? ' day ago' : ' days ago'),
      state: 'expired',
    };
  if (days === 0) return { label: 'Expires today', state: 'urgent' };
  if (days <= 30)
    return { label: 'Expires in ' + days + (days === 1 ? ' day' : ' days'), state: 'urgent' };
  if (days <= 90)
    return { label: 'Expires in ' + days + (days === 1 ? ' day' : ' days'), state: 'soon' };
  return { label: 'Expires ' + formatDate(value), state: 'valid' };
}

/** One part of a person's file: its entries, and the button that adds one. */
export function DetailList({
  title,
  rows,
  empty,
  add,
  addLabel,
  render,
}: {
  title: string;
  rows: any[];
  empty: string;
  add?: () => void;
  addLabel?: string;
  render: (r: any) => React.ReactNode;
}) {
  return (
    <section className={styles.file}>
      <header>
        <h3>{title}</h3>
        {add && (
          <button
            className="button button-soft button-small"
            type="button"
            onClick={add}
            aria-label={addLabel}
          >
            Add
          </button>
        )}
      </header>
      {rows.length ? (
        <ul>
          {rows.map((r) => (
            <li key={r.id}>{render(r)}</li>
          ))}
        </ul>
      ) : (
        <span className={styles.muted}>{empty}</span>
      )}
    </section>
  );
}

export function HistoryModal({
  employee,
  save,
  busy,
  close,
}: {
  employee?: any;
  save: (body: any) => void;
  busy: boolean;
  close: () => void;
}) {
  const [type, setType] = useState('PROMOTED'),
    [date, setDate] = useState(today()),
    [title, setTitle] = useState(employee?.title || ''),
    [department, setDepartment] = useState(employee?.department || ''),
    [branch, setBranch] = useState(employee?.branch || ''),
    [notes, setNotes] = useState('');

  return (
    <Modal title="Add to employment history" subtitle={employee?.full_name} close={close}>
      <ValidatedForm
        className="form-stack"
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          save({ eventType: type, effectiveDate: date, title, department, branch, notes });
        }}
      >
        <label className="form-field">
          <span>Event type</span>
          <select
            aria-label="Lifecycle event type"
            className="input"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="PROMOTED">Promoted</option>
            <option value="TRANSFERRED">Transferred</option>
            <option value="ROLE_CHANGED">Role changed</option>
            <option value="PROBATION_COMPLETED">Probation completed</option>
            <option value="STATUS_CHANGED">Status changed</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label className="form-field">
          <span>Effective date</span>
          <input
            className="input"
            aria-label="Effective date"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Job title</span>
          <input
            className="input"
            aria-label="Job title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Department</span>
          <input
            className="input"
            aria-label="Department"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Branch</span>
          <input
            className="input"
            aria-label="Branch"
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Notes</span>
          <textarea
            className="input"
            aria-label="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        <div className="form-modal-actions">
          <button className="button button-soft" type="button" onClick={close}>
            Cancel
          </button>
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save event'}
          </button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}

export function ContactModal({
  save,
  busy,
  close,
}: {
  save: (body: any) => void;
  busy: boolean;
  close: () => void;
}) {
  const [name, setName] = useState(''),
    [relationship, setRelationship] = useState(''),
    [phone, setPhone] = useState(''),
    [email, setEmail] = useState(''),
    [primary, setPrimary] = useState(false);

  return (
    <Modal title="Add an emergency contact" close={close}>
      <ValidatedForm
        className="form-stack"
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          save({
            contactName: name.trim(),
            relationship: relationship.trim(),
            phone: phone.trim(),
            email: email.trim() || null,
            isPrimary: primary,
          });
        }}
      >
        <label className="form-field">
          <span>Contact name</span>
          <input
            className="input"
            aria-label="Contact name"
            required
            minLength={2}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Relationship</span>
          <input
            className="input"
            aria-label="Relationship"
            required
            minLength={2}
            maxLength={80}
            value={relationship}
            onChange={(e) => setRelationship(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Phone</span>
          <input
            className="input"
            aria-label="Contact phone"
            type="tel"
            required
            minLength={5}
            maxLength={32}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Email (optional)</span>
          <input
            className="input"
            aria-label="Contact email (optional)"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="check-label">
          <input type="checkbox" checked={primary} onChange={(e) => setPrimary(e.target.checked)} />{' '}
          Primary contact
        </label>
        <div className="form-modal-actions">
          <button className="button button-soft" type="button" onClick={close}>
            Cancel
          </button>
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save contact'}
          </button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}

export function DocumentModal({
  save,
  busy,
  close,
}: {
  save: (form: FormData) => void;
  busy: boolean;
  close: () => void;
}) {
  const [file, setFile] = useState<File | null>(null),
    [type, setType] = useState('ID_PROOF'),
    [title, setTitle] = useState(''),
    [issued, setIssued] = useState(''),
    [expires, setExpires] = useState('');
  const invalidDates = Boolean(issued && expires && expires < issued);
  const oversize = Boolean(file && file.size > 10 * 1024 * 1024);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !title.trim() || invalidDates || oversize) return;
    const form = new FormData();
    form.append('document', file);
    form.append('documentType', type);
    form.append('title', title.trim());
    if (issued) form.append('issuedOn', issued);
    if (expires) form.append('expiresOn', expires);
    save(form);
  };

  return (
    <Modal
      title="Add an HR document"
      subtitle="Only HR and the employee can open it."
      close={close}
    >
      <ValidatedForm className="form-stack" onSubmit={submit}>
        <label className="form-field">
          <span>Document title</span>
          <input
            aria-label="Document title"
            className="input"
            required
            minLength={2}
            placeholder="e.g. Employment agreement"
            maxLength={180}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Document type</span>
          <select
            aria-label="Document type"
            className="input"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="ID_PROOF">Identity proof</option>
            <option value="CONTRACT">Employment contract</option>
            <option value="OFFER_LETTER">Offer letter</option>
            <option value="CERTIFICATE">Certificate</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <div className="form-two">
          <label className="form-field">
            <span>Issue date</span>
            <input
              aria-label="Issue date"
              className="input"
              type="date"
              max={expires || undefined}
              value={issued}
              onChange={(e) => setIssued(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span>Expiry date</span>
            <input
              aria-label="Expiry date"
              className="input"
              type="date"
              min={issued || undefined}
              value={expires}
              onChange={(e) => setExpires(e.target.value)}
            />
          </label>
        </div>
        {invalidDates && (
          <p className="form-error" role="alert">
            Expiry date cannot be earlier than the issue date.
          </p>
        )}
        <label className="form-field">
          <span>File (PDF, JPG, PNG or WebP; max 10 MB)</span>
          <input
            aria-label="File (PDF, JPG, PNG or WebP; max 10 MB)"
            className="input"
            type="file"
            required
            accept=".pdf,image/jpeg,image/png,image/webp"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
          {file && (
            <small>
              {file.name}, {(file.size / 1024 / 1024).toFixed(2)} MB
            </small>
          )}
          {oversize && (
            <small className="form-error" role="alert">
              This file is larger than 10 MB. Choose a smaller one.
            </small>
          )}
        </label>
        <div className="form-modal-actions">
          <button className="button button-soft" type="button" onClick={close}>
            Cancel
          </button>
          <button
            className="button button-primary"
            type="submit"
            disabled={invalidDates || oversize || busy}
          >
            {busy ? 'Uploading…' : 'Upload document'}
          </button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}
