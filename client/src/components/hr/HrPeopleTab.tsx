'use client';

import React, { useMemo, useState } from 'react';
import { FileText, Plus, UserPlus } from 'lucide-react';
import { assetUrl, formatDate } from '@/lib/api';
import { DetailList, Metric, Status, documentExpiry } from './EnterpriseShared';
import styles from './HrPeopleTab.module.css';

export function People({
  people,
  selectedId,
  setSelectedId,
  lifecycle,
  openHistory,
  openContact,
  openDocument,
}: {
  people: any[];
  selectedId: string;
  setSelectedId: (id: string) => void;
  lifecycle: any;
  openHistory: () => void;
  openContact: () => void;
  openDocument: () => void;
}) {
  const [q, setQ] = useState('');
  const filtered = useMemo(
    () =>
      people.filter((p) =>
        (p.full_name + ' ' + p.employee_code + ' ' + p.email)
          .toLowerCase()
          .includes(q.toLowerCase()),
      ),
    [people, q],
  );
  const employee = lifecycle?.employee;

  return (
    <div className={`${styles.grid} enterprise-grid`}>
      <section className="card enterprise-wide">
        <div className="card-heading">
          <div>
            <h2>Employee lifecycle</h2>
            <p>Durable people records beyond the basic directory.</p>
          </div>
          <div className="enterprise-heading-actions">
            <span>{filtered.length} people</span>
          </div>
        </div>
        <div className="enterprise-toolbar">
          <input
            className="input"
            aria-label="Search people by name, ID or email"
            placeholder="Search name, ID or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className={`${styles.table} enterprise-table`}>
          <div className="enterprise-tr enterprise-th">
            <span>Person</span>
            <span>Position</span>
            <span>Status</span>
            <span>Joined</span>
          </div>
          {filtered.map((p) => (
            <button
              key={p.id}
              className={'enterprise-tr enterprise-row ' + (selectedId === p.id ? 'selected' : '')}
              onClick={() => setSelectedId(p.id)}
            >
              <span>
                <b>{p.full_name}</b>
                <small>
                  {p.employee_code} · {p.email}
                </small>
              </span>
              <span>{p.position || p.title || 'Employee'}</span>
              <span>
                <Status value={p.status} />
              </span>
              <span>{formatDate(p.joined_on)}</span>
            </button>
          ))}
        </div>
      </section>
      {employee && (
        <section className="card enterprise-wide">
          <div className="lifecycle-profile-head">
            <div>
              <div className="eyebrow">EMPLOYEE RECORD · {employee.employee_code}</div>
              <h2>{employee.full_name}</h2>
              <p>
                {employee.position || employee.title || 'Employee'} ·{' '}
                {employee.department || 'Unassigned'} · {employee.branch || 'Unassigned'}
              </p>
            </div>
            <Status value={employee.status} />
          </div>
          <div className="enterprise-metrics lifecycle-metrics">
            <Metric label="Email" value={employee.email} />
            <Metric label="Joined" value={formatDate(employee.joined_on)} />
            <Metric
              label="Probation"
              value={employee.probation_end_date ? formatDate(employee.probation_end_date) : '—'}
            />
            <Metric label="Onboarding" value={(lifecycle.onboardingProgress?.percent || 0) + '%'} />
          </div>
          <div className="enterprise-action-grid">
            <button className="button button-secondary" onClick={openHistory}>
              <Plus size={16} /> Lifecycle event
            </button>
            <button className="button button-secondary" onClick={openContact}>
              <UserPlus size={16} /> Emergency contact
            </button>
            <button className="button button-secondary" onClick={openDocument}>
              <FileText size={16} /> HR document
            </button>
          </div>
          <div className={`${styles.detailGrid} enterprise-detail-grid`}>
            <DetailList
              title="Employment history"
              rows={lifecycle.history || []}
              empty="No lifecycle events recorded."
              render={(r) => (
                <>
                  <b>{r.event_type.replaceAll('_', ' ')}</b>
                  <small>
                    {formatDate(r.effective_date)} · {r.title || '—'}{' '}
                    {r.department ? '· ' + r.department : ''}
                  </small>
                  {r.notes && <p>{r.notes}</p>}
                </>
              )}
            />
            <DetailList
              title="Emergency contacts"
              rows={lifecycle.contacts || []}
              empty="No emergency contacts."
              render={(r) => (
                <>
                  <b>
                    {r.contact_name} · {r.relationship}
                  </b>
                  <small>
                    {r.phone}
                    {r.email ? ' · ' + r.email : ''}
                    {r.is_primary ? ' · Primary' : ''}
                  </small>
                </>
              )}
            />
            <DetailList
              title="HR documents"
              rows={lifecycle.documents || []}
              empty="No HR documents uploaded."
              render={(r) => {
                const expiry = documentExpiry(r.expires_on);
                return (
                  <>
                    <b>{r.title}</b>
                    <small>
                      {r.document_type} · {expiry.label}
                    </small>
                    {expiry.state !== 'none' && (
                      <span className={'document-expiry document-expiry-' + expiry.state}>
                        {expiry.state === 'expired'
                          ? 'Expired'
                          : expiry.state === 'urgent'
                            ? 'Action needed'
                            : expiry.state === 'soon'
                              ? 'Expiring soon'
                              : 'In date'}
                      </span>
                    )}
                    {r.original_filename && (
                      <a
                        href={assetUrl('/enterprise/admin/documents/' + r.id)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open document
                      </a>
                    )}
                  </>
                );
              }}
            />
            <DetailList
              title="Assigned assets"
              rows={lifecycle.assets || []}
              empty="No assigned assets."
              render={(r) => (
                <>
                  <b>{r.name}</b>
                  <small>
                    {r.asset_tag} · {r.category} · {r.serial_number || 'No serial'}
                  </small>
                </>
              )}
            />
          </div>
        </section>
      )}
    </div>
  );
}

export default People;
