'use client';

import React, { useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { assetUrl, formatDate } from '@/lib/api';
import { sentence } from '@/lib/words';
import { useIsPhone } from '@/lib/phone';
import { DetailList, LoadError, SectionHead, Status, documentExpiry } from './EnterpriseShared';
import styles from './hr.module.css';

const list = (...parts: any[]) => parts.filter(Boolean).join(', ');

export function People({
  people,
  selectedId,
  setSelectedId,
  lifecycle,
  error,
  retry,
  openHistory,
  openContact,
  openDocument,
}: {
  people: any[];
  selectedId: string;
  setSelectedId: (id: string) => void;
  lifecycle: any;
  error: string;
  retry: () => void;
  openHistory: () => void;
  openContact: () => void;
  openDocument: () => void;
}) {
  const [q, setQ] = useState('');
  const record = useRef<HTMLElement>(null);
  const isPhone = useIsPhone();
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

  const open = (id: string) => {
    setSelectedId(id);
    // On a narrow screen the record sits below the list, so bring it into view.
    if (window.matchMedia('(max-width: 1080px)').matches)
      record.current?.scrollIntoView({ block: 'start' });
  };

  return (
    <div className={styles.records}>
      <section className={`card ${styles.card}`} aria-label="Choose a person">
        {/* One box to pick from, so the record is not below a list as long as the company. */}
        {isPhone && (
          <div className={styles.search}>
            <div className="select-wrap">
              <select
                aria-label="Choose a person"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}, {p.employee_code}
                    {p.status !== 'ACTIVE' && ' (left)'}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
        {!isPhone && (
          <div className={styles.search}>
            <div className="search-box">
              <Search size={16} />
              <input
                aria-label="Search people by name, ID or email"
                placeholder="Search name, ID or email"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          </div>
        )}
        {isPhone ? null : filtered.length ? (
          <ul className={`${styles.rows} ${styles.people}`}>
            {filtered.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={styles.row}
                  aria-current={selectedId === p.id}
                  onClick={() => open(p.id)}
                >
                  <span>
                    <b>{p.full_name}</b>
                    <small>{p.employee_code}</small>
                  </span>
                  {p.status !== 'ACTIVE' && <Status value={p.status} />}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>No one matches your search.</p>
        )}
      </section>
      <section className={`card ${styles.card} ${styles.record}`} ref={record} aria-live="polite">
        {error ? (
          <LoadError message={error} retry={retry} />
        ) : !employee ? (
          <div className="loading-panel">
            <span className="spinner" /> Opening the record…
          </div>
        ) : (
          <>
            <SectionHead
              title={employee.full_name}
              note={list(
                employee.position || employee.title || 'Employee',
                employee.department,
                employee.branch,
              )}
            >
              <Status value={employee.status} />
            </SectionHead>
            <dl className={styles.facts}>
              <div>
                <dt>Employee ID</dt>
                <dd>{employee.employee_code}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{employee.email}</dd>
              </div>
              <div>
                <dt>Joined</dt>
                <dd>{employee.joined_on ? formatDate(employee.joined_on) : 'Not set'}</dd>
              </div>
              <div>
                <dt>Probation ends</dt>
                <dd>
                  {employee.probation_end_date
                    ? formatDate(employee.probation_end_date)
                    : 'Not set'}
                </dd>
              </div>
              <div>
                <dt>Onboarding</dt>
                <dd>{lifecycle.onboardingProgress?.percent || 0}% done</dd>
              </div>
            </dl>
            <div className={styles.files}>
              <DetailList
                title="Employment history"
                rows={lifecycle.history || []}
                empty="Nothing recorded yet."
                add={openHistory}
                addLabel="Add to employment history"
                render={(r) => (
                  <>
                    <b>{sentence(r.event_type)}</b>
                    <small>{list(formatDate(r.effective_date), r.title, r.department)}</small>
                    {r.notes && <p>{r.notes}</p>}
                  </>
                )}
              />
              <DetailList
                title="Emergency contacts"
                rows={lifecycle.contacts || []}
                empty="No contact yet."
                add={openContact}
                addLabel="Add an emergency contact"
                render={(r) => (
                  <>
                    <b>{r.contact_name}</b>
                    <small>{list(r.relationship, r.is_primary && 'primary contact')}</small>
                    <small>{list(r.phone, r.email)}</small>
                  </>
                )}
              />
              <DetailList
                title="HR documents"
                rows={lifecycle.documents || []}
                empty="No documents yet."
                add={openDocument}
                addLabel="Add an HR document"
                render={(r) => {
                  const expiry = documentExpiry(r.expires_on);
                  return (
                    <>
                      <b>{r.title}</b>
                      <small>
                        {sentence(r.document_type)}.{' '}
                        <span
                          className={
                            ['expired', 'urgent'].includes(expiry.state) ? styles.overdue : ''
                          }
                        >
                          {expiry.label}
                        </span>
                      </small>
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
                empty="Nothing assigned."
                render={(r) => (
                  <>
                    <b>{r.name}</b>
                    <small>
                      {list(
                        r.asset_tag,
                        r.category,
                        r.serial_number && 'serial ' + r.serial_number,
                      )}
                    </small>
                  </>
                )}
              />
            </div>
          </>
        )}
      </section>
    </div>
  );
}

export default People;
