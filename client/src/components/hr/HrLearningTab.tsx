'use client';

import React, { useEffect, useRef, useState } from 'react';
import { assetUrl, formatDate, get, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { rupees } from '@/lib/rule-words';
import { DeclineModal, LoadError, SectionHead, Status } from './EnterpriseShared';
import styles from './hr.module.css';

const FILTERS = [
  ['ALL', 'All'],
  ['PENDING', 'Waiting'],
  ['APPROVED', 'Approved'],
  ['REJECTED', 'Declined'],
];

export function AdminLearningClaimsTab({
  runAction,
}: {
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const budget: number = useApp().rules.today.learningBudget;
  const [claims, setClaims] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [rejectionModal, setRejectionModal] = useState<any>(null);

  const request = useRef(0);
  const load = async () => {
    const requestId = ++request.current;
    setLoading(true);
    setError('');
    try {
      const res = await get(
        '/enterprise/admin/learning/claims' + (filter !== 'ALL' ? `?status=${filter}` : ''),
      );
      if (requestId === request.current) setClaims(res.claims || []);
    } catch (e: any) {
      if (requestId === request.current) setError(e.message || 'The claims could not be loaded.');
    } finally {
      if (requestId === request.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [filter]);

  const review = async (id: string, status: 'APPROVED' | 'REJECTED', reason?: string) => {
    await runAction(async () => {
      await post(`/enterprise/admin/learning/claims/${id}/review`, {
        status,
        rejection_reason: reason,
      });
      await load();
      setRejectionModal(null);
    });
  };

  return (
    <>
      <section className={`card ${styles.card}`}>
        <SectionHead
          title="Learning claims"
          note={`Courses, certificates and workshops${budget ? `, up to ${rupees(budget)} a person each year` : ''}.`}
        >
          <div className="fx-segments" role="group" aria-label="Show claims">
            {FILTERS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </SectionHead>
        {loading ? (
          <div className="loading-panel">
            <span className="spinner" /> Loading claims…
          </div>
        ) : error ? (
          <LoadError message={error} retry={() => void load()} />
        ) : claims.length === 0 ? (
          <p className={styles.empty}>
            {filter === 'ALL' ? 'No one has sent a claim yet.' : 'No claims here.'}
          </p>
        ) : (
          <ul
            className={styles.rows}
            style={
              {
                '--columns': 'minmax(0, 1fr) minmax(0, 1.6fr) 100px 190px',
                '--columns-phone': 'minmax(0, 1fr) auto',
              } as React.CSSProperties
            }
          >
            {claims.map((c) => (
              <li key={c.id} className={styles.row}>
                <span>
                  <b>{c.full_name}</b>
                  <small>Sent {formatDate(c.created_at)}</small>
                </span>
                <span className={styles.wide}>
                  {c.title}
                  <small>
                    {c.provider}
                    {c.notes && `. ${c.notes}`}
                  </small>
                  {c.invoice_attachment_id ? (
                    <a
                      className="table-action"
                      href={assetUrl(`/files/${c.invoice_attachment_id}`)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open the receipt for ${c.title}`}
                    >
                      Open receipt
                    </a>
                  ) : (
                    <small>No receipt attached</small>
                  )}
                </span>
                <span className={styles.amount}>
                  ₹{Number(c.amount_inr).toLocaleString('en-IN')}
                </span>
                {c.status === 'PENDING' ? (
                  <span className={`${styles.actions} ${styles.end} ${styles.wide}`}>
                    <button
                      className="button button-soft button-small"
                      type="button"
                      aria-label={`Decline ${c.full_name}’s claim`}
                      onClick={() => setRejectionModal(c)}
                    >
                      Decline
                    </button>
                    <button
                      className="button button-primary button-small"
                      type="button"
                      aria-label={`Approve ${c.full_name}’s claim`}
                      onClick={() => void review(c.id, 'APPROVED')}
                    >
                      Approve
                    </button>
                  </span>
                ) : (
                  <span className={styles.wide}>
                    <Status value={c.status} />
                    <small>
                      {c.status === 'APPROVED' ? formatDate(c.reviewed_at) : c.rejection_reason}
                    </small>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {rejectionModal && (
        <DeclineModal
          title="Decline this claim?"
          subtitle={`${rejectionModal.title}, from ${rejectionModal.full_name}`}
          placeholder="e.g. The receipt cannot be read."
          close={() => setRejectionModal(null)}
          confirm={(reason) => review(rejectionModal.id, 'REJECTED', reason)}
        />
      )}
    </>
  );
}

export default AdminLearningClaimsTab;
