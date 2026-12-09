'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { formatDate, get, post } from '@/lib/api';
import { EnterpriseModal, Status } from './EnterpriseShared';
import styles from './HrEncashmentsTab.module.css';

export function AdminLeaveEncashmentsTab({
  runAction,
}: {
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const [encashments, setEncashments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [rejectionModal, setRejectionModal] = useState<any>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await get('/leave/admin/encashments');
      setEncashments(res.encashments || []);
    } catch {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const review = async (id: string, status: 'APPROVED' | 'REJECTED', reason?: string) => {
    await runAction(async () => {
      await post(`/leave/admin/encashments/${id}/review`, { status, rejection_reason: reason });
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
            <h2>Earned Leave (EL) Encashment Applications</h2>
            <p>Annual encashment applications for confirmed employees with 12+ months service.</p>
          </div>
          <button
            className="button button-soft button-small"
            type="button"
            onClick={() => void load()}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        {loading ? (
          <div className="loading-panel">
            <span className="spinner" /> Loading applications…
          </div>
        ) : encashments.length === 0 ? (
          <div className="enterprise-empty-row">No leave encashment requests found.</div>
        ) : (
          <div className="table-scroll">
            <table aria-label="Leave encashment review queue">
              <thead>
                <tr>
                  <th scope="col">Employee</th>
                  <th scope="col">Days Requested</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Status</th>
                  <th scope="col">Submitted</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {encashments.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <b>{e.full_name}</b>
                      <div className="table-subline">
                        {e.employee_code} · {e.department || 'General'}
                      </div>
                    </td>
                    <td>
                      <b style={{ fontSize: '15px', color: 'var(--fx-gold, #DAAF51)' }}>
                        {e.days} day(s)
                      </b>
                    </td>
                    <td>{e.reason || <span className="table-subline">None specified</span>}</td>
                    <td>
                      <Status value={e.status} />
                    </td>
                    <td>{formatDate(e.created_at)}</td>
                    <td>
                      {e.status === 'PENDING' ? (
                        <div className={styles.actionRow} style={{ display: 'flex', gap: '6px' }}>
                          <button
                            className="button button-primary button-small"
                            type="button"
                            onClick={() => void review(e.id, 'APPROVED')}
                          >
                            Approve
                          </button>
                          <button
                            className="button button-secondary button-small"
                            type="button"
                            onClick={() => {
                              setRejectionModal(e);
                              setRejectionReason('');
                            }}
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="table-subline">
                          {e.status === 'APPROVED'
                            ? `Approved ${formatDate(e.reviewed_at)}`
                            : e.rejection_reason || 'Rejected'}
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
          title={`Reject Encashment · ${rejectionModal.full_name}`}
          close={() => setRejectionModal(null)}
        >
          <div className="form-stack">
            <p>
              Provide a reason for rejecting the encashment request for{' '}
              <b>{rejectionModal.days} day(s)</b>:
            </p>
            <textarea
              className="input"
              aria-label="Rejection reason"
              placeholder="e.g. Encashment quota exceeded, or insufficient earned balance."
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

export default AdminLeaveEncashmentsTab;
