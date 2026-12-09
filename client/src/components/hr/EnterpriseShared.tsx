'use client';

import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { formatDate } from '@/lib/api';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './EnterpriseShared.module.css';

export function EnterpriseModal({
  title,
  children,
  close,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    const scrollY = window.scrollY;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => {
      const focusable = modalRef.current?.querySelectorAll(
        'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) as NodeListOf<HTMLElement> | undefined;
      if (focusable && focusable.length > 1) {
        focusable[1].focus();
      } else {
        closeRef.current?.focus();
      }
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key === 'Tab' && modalRef.current) {
        const focusable = Array.from(
          modalRef.current.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
          ),
        ) as HTMLElement[];
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      if (previous instanceof HTMLElement) previous.focus();
      window.scrollTo(0, scrollY);
    };
  }, [close]);

  // .modal-overlay / .modal-card / .modal-heading are the styled dialog classes shared with App.tsx. The old
  // .modal-backdrop / .modal markup had no base CSS, so these dialogs rendered in-flow below the page, off-screen (audit T-40).
  return (
    <div
      className={`${styles.modalOverlay} modal-overlay`}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div
        ref={modalRef}
        className={`${styles.modalCard} modal-card enterprise-modal`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-heading">
          <div>
            <div className="eyebrow">PEOPLE OPERATIONS</div>
            <h2>{title}</h2>
          </div>
          <button ref={closeRef} className="icon-button" onClick={close} aria-label="Close dialog">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Bar width as a share of the busiest single value across all months, so a small team still gets readable bars
// (the old fixed multipliers, present x4 % and late/absent x10 %, left every bar a stub). Zero stays empty.
export function trendWidth(value: any, trend: any[]) {
  const n = Number(value) || 0;
  if (n <= 0) return '0%';
  const peak = Math.max(
    1,
    ...trend.map((m) =>
      Math.max(Number(m.present) || 0, Number(m.late) || 0, Number(m.absent) || 0),
    ),
  );
  return Math.max(4, Math.round((n / peak) * 100)) + '%';
}

export function Metric({
  label,
  value,
  detail,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  detail?: React.ReactNode;
}) {
  return (
    <div className={`${styles.metric} enterprise-metric`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </div>
  );
}

export function Status({ value }: { value: any }) {
  const v = String(value || '—')
    .toLowerCase()
    .replaceAll('_', '-');
  return (
    <span className={`${styles.status} mini-status mini-${v}`}>
      {String(value || '—').replaceAll('_', ' ')}
    </span>
  );
}

export function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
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
  if (days < 0) return { label: 'Expired ' + Math.abs(days) + 'd ago', state: 'expired' };
  if (days === 0) return { label: 'Expires today', state: 'urgent' };
  if (days <= 30) return { label: 'Expires in ' + days + 'd', state: 'urgent' };
  if (days <= 90) return { label: 'Expires in ' + days + 'd', state: 'soon' };
  return { label: 'Expires ' + formatDate(value), state: 'valid' };
}

export function DetailList({
  title,
  rows,
  empty,
  render,
}: {
  title: string;
  rows: any[];
  empty: string;
  render: (r: any) => React.ReactNode;
}) {
  return (
    <section className={`${styles.detailList} enterprise-detail`}>
      <h3>{title}</h3>
      {rows.length ? (
        rows.map((r) => (
          <div className={`${styles.detailRow} enterprise-detail-row`} key={r.id}>
            {render(r)}
          </div>
        ))
      ) : (
        <p className="muted-copy">{empty}</p>
      )}
    </section>
  );
}

export function HistoryModal({
  employee,
  save,
  close,
}: {
  employee?: any;
  save: (body: any) => void;
  close: () => void;
}) {
  const [type, setType] = useState('PROMOTED'),
    [date, setDate] = useState(today()),
    [title, setTitle] = useState(employee?.title || ''),
    [department, setDepartment] = useState(employee?.department || ''),
    [branch, setBranch] = useState(employee?.branch || ''),
    [notes, setNotes] = useState('');

  return (
    <EnterpriseModal
      title={'Lifecycle event · ' + (employee?.full_name || 'Employee')}
      close={close}
    >
      <ValidatedForm
        className="form-stack"
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          save({ eventType: type, effectiveDate: date, title, department, branch, notes });
        }}
      >
        <label className="enterprise-field-label">
          Event type
          <select
            aria-label="Lifecycle event type"
            className="input"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option>PROMOTED</option>
            <option>TRANSFERRED</option>
            <option>ROLE_CHANGED</option>
            <option>PROBATION_COMPLETED</option>
            <option>STATUS_CHANGED</option>
            <option>OTHER</option>
          </select>
        </label>
        <label className="enterprise-field-label">
          Effective date
          <input
            className="input"
            aria-label="Effective date"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label className="enterprise-field-label">
          Job title
          <input
            className="input"
            aria-label="Job title"
            placeholder="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="enterprise-field-label">
          Department
          <input
            className="input"
            aria-label="Department"
            placeholder="Department"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
          />
        </label>
        <label className="enterprise-field-label">
          Branch
          <input
            className="input"
            aria-label="Branch"
            placeholder="Branch"
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
          />
        </label>
        <label className="enterprise-field-label">
          Notes
          <textarea
            className="input"
            aria-label="Notes"
            placeholder="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        <button className="button button-primary" type="submit">
          Save event
        </button>
      </ValidatedForm>
    </EnterpriseModal>
  );
}

export function ContactModal({ save, close }: { save: (body: any) => void; close: () => void }) {
  const [name, setName] = useState(''),
    [relationship, setRelationship] = useState(''),
    [phone, setPhone] = useState(''),
    [email, setEmail] = useState(''),
    [primary, setPrimary] = useState(false);

  return (
    <EnterpriseModal title="Emergency contact" close={close}>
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
        <label className="enterprise-field-label">
          Contact name
          <input
            className="input"
            aria-label="Contact name"
            placeholder="Contact name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="enterprise-field-label">
          Relationship
          <input
            className="input"
            aria-label="Relationship"
            placeholder="Relationship"
            required
            value={relationship}
            onChange={(e) => setRelationship(e.target.value)}
          />
        </label>
        <label className="enterprise-field-label">
          Phone
          <input
            className="input"
            aria-label="Contact phone"
            placeholder="Phone"
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        <label className="enterprise-field-label">
          Email (optional)
          <input
            className="input"
            aria-label="Contact email (optional)"
            placeholder="Email (optional)"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="check-label">
          <input type="checkbox" checked={primary} onChange={(e) => setPrimary(e.target.checked)} />{' '}
          Primary contact
        </label>
        <button className="button button-primary" type="submit">
          Save contact
        </button>
      </ValidatedForm>
    </EnterpriseModal>
  );
}

export function DocumentModal({
  save,
  close,
}: {
  save: (form: FormData) => void;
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
    <EnterpriseModal title="Upload HR document" close={close}>
      <ValidatedForm className="form-stack" onSubmit={submit}>
        <label className="enterprise-field-label">
          Document title
          <input
            aria-label="Document title"
            className="input"
            required
            placeholder="e.g. Employment agreement"
            maxLength={180}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="enterprise-field-label">
          Document type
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
        <div className="enterprise-form-pair">
          <label className="enterprise-field-label">
            Issue date
            <input
              aria-label="Issue date"
              className="input"
              type="date"
              max={expires || undefined}
              value={issued}
              onChange={(e) => setIssued(e.target.value)}
            />
          </label>
          <label className="enterprise-field-label">
            Expiry date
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
        <label className="enterprise-field-label">
          File (PDF, JPG, PNG or WebP; max 10 MB)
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
              {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB
            </small>
          )}
          {oversize && (
            <small className="form-error" role="alert">
              This file is larger than 10 MB. Choose a smaller one.
            </small>
          )}
        </label>
        <button className="button button-primary" type="submit" disabled={invalidDates || oversize}>
          Upload securely
        </button>
      </ValidatedForm>
    </EnterpriseModal>
  );
}
