'use client';

import React, { useEffect, useState } from 'react';
import { assetUrl, formatDate, get, post } from '@/lib/api';
import { EnterpriseModal, Status } from './EnterpriseShared';
import styles from './HrLearningTab.module.css';

export function AdminLearningClaimsTab({
  runAction,
}: {
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const [claims, setClaims] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');
  const [rejectionModal, setRejectionModal] = useState<any>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await get(
        '/enterprise/admin/learning/claims' + (filter !== 'ALL' ? `?status=${filter}` : ''),
      );
      setClaims(res.claims || []);
    } catch {
    } finally {
      setLoading(false);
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
      setRejectionReason('');
    });
  };

  return (
    <div className={`${styles.grid} enterprise-grid`}>
      <section className="card enterprise-wide">
        <div className="card-heading">
          <div>
            <h2>Learning & Development Reimbursement Claims</h2>
            <p>
              Review course, certification, and workshop claims against the ₹24,000/yr annual
              allowance.
            </p>
          </div>
          <div
            className={`${styles.chips} enterprise-toolbar-chips`}
            style={{ display: 'flex', gap: '8px' }}
          >
            {['ALL', 'PENDING', 'APPROVED', 'REJECTED'].map((s) => (
              <button
                key={s}
                type="button"
                className={`button button-small ${filter === s ? 'button-primary' : 'button-soft'}`}
                onClick={() => setFilter(s)}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
        {loading ? (
          <div className="loading-panel">
            <span className="spinner" /> Loading claims…
          </div>
        ) : claims.length === 0 ? (
          <div className="enterprise-empty-row">No learning reimbursement claims found.</div>
        ) : (
          <div className="table-scroll">
            <table aria-label="Learning reimbursement claims queue">
              <thead>
                <tr>
                  <th scope="col">Employee</th>
                  <th scope="col">Title & Provider</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Invoice</th>
                  <th scope="col">Status</th>
                  <th scope="col">Submitted</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {claims.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <b>{c.full_name}</b>
                      <div className="table-subline">
                        {c.employee_code} · {c.department || 'General'}
                      </div>
                    </td>
                    <td>
                      <b>{c.title}</b>
                      <div className="table-subline">
                        {c.provider}
                        {c.notes ? ` · Note: ${c.notes}` : ''}
                      </div>
                    </td>
                    <td>
                      <b style={{ color: 'var(--fx-gold, #DAAF51)' }}>
                        ₹{Number(c.amount_inr).toLocaleString('en-IN')}
                      </b>
                    </td>
                    <td>
                      {c.invoice_attachment_id ? (
                        <a
                          className="button button-soft button-small"
                          href={assetUrl(`/workplace/files/${c.invoice_attachment_id}`)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          View receipt
                        </a>
                      ) : (
                        <span className="table-subline">None attached</span>
                      )}
                    </td>
                    <td>
                      <Status value={c.status} />
                    </td>
                    <td>{formatDate(c.created_at)}</td>
                    <td>
                      {c.status === 'PENDING' ? (
                        <div className={styles.actionRow} style={{ display: 'flex', gap: '6px' }}>
                          <button
                            className="button button-primary button-small"
                            type="button"
                            onClick={() => void review(c.id, 'APPROVED')}
                          >
                            Approve
                          </button>
                          <button
                            className="button button-secondary button-small"
                            type="button"
                            onClick={() => {
                              setRejectionModal(c);
                              setRejectionReason('');
                            }}
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="table-subline">
                          {c.status === 'APPROVED'
                            ? `Reviewed ${formatDate(c.reviewed_at)}`
                            : c.rejection_reason || 'Rejected'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {rejectionModal && (
        <EnterpriseModal
          title={`Reject L&D Claim · ${rejectionModal.title}`}
          close={() => setRejectionModal(null)}
        >
          <div className="form-stack">
            <p>
              Provide a rejection reason so <b>{rejectionModal.full_name}</b> understands why the
              claim could not be processed:
            </p>
            <textarea
              className="input"
              aria-label="Rejection reason"
              placeholder="e.g. Receipt unreadable, non-accredited provider, or beyond eligible scope."
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
            />
            <div
              className={styles.modalFooter}
              style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}
            >
              <button
                className="button button-soft"
                type="button"
                onClick={() => setRejectionModal(null)}
              >
                Cancel
              </button>
              <button
                className="button button-danger"
                type="button"
                onClick={() => void review(rejectionModal.id, 'REJECTED', rejectionReason)}
              >
                Confirm rejection
              </button>
            </div>
          </div>
        </EnterpriseModal>
      )}
    </div>
  );
}

export default AdminLearningClaimsTab;
