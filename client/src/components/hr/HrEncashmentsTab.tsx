'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { formatDate, get, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { DeclineModal, LoadError, SectionHead, Status } from './EnterpriseShared';
import styles from './hr.module.css';

export function AdminLeaveEncashmentsTab({
  runAction,
}: {
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const after: number = useApp().rules.today.encashAfterMonths;
  const [encashments, setEncashments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rejectionModal, setRejectionModal] = useState<any>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await get('/leave/admin/encashments');
      setEncashments(res.encashments || []);
    } catch (e: any) {
      setError(e.message || 'The requests could not be loaded.');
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
    });
  };

  return (
    <>
      <section className={`card ${styles.card}`}>
        <SectionHead
          title="Leave encashment"
          note={`Requests to be paid for unused earned leave${after ? `, from people with ${after === 12 ? 'a year' : `${after} months`} or more of service` : ''}.`}
        >
          <button
            className="refresh-button button button-soft button-small"
            type="button"
            onClick={() => void load()}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </SectionHead>
        {loading ? (
          <div className="loading-panel">
            <span className="spinner" /> Loading requests…
          </div>
        ) : error ? (
          <LoadError message={error} retry={() => void load()} />
        ) : encashments.length === 0 ? (
          <p className={styles.empty}>No one has asked for an encashment yet.</p>
        ) : (
          <ul
            className={styles.rows}
            style={
              {
                '--columns': 'minmax(0, 1fr) 90px minmax(0, 1.4fr) 190px',
                '--columns-phone': 'minmax(0, 1fr) auto',
              } as React.CSSProperties
            }
          >
            {encashments.map((e) => (
              <li key={e.id} className={styles.row}>
                <span>
                  <b>{e.full_name}</b>
                  <small>Sent {formatDate(e.created_at)}</small>
                </span>
                <span className={styles.amount}>
                  {Number(e.days)} {Number(e.days) === 1 ? 'day' : 'days'}
                </span>
                <span className={`${styles.muted} ${styles.wide}`}>
                  {e.reason || 'No reason given'}
                </span>
                {e.status === 'PENDING' ? (
                  <span className={`${styles.actions} ${styles.end} ${styles.wide}`}>
                    <button
                      className="button button-soft button-small"
                      type="button"
                      aria-label={`Decline ${e.full_name}’s encashment`}
                      onClick={() => setRejectionModal(e)}
                    >
                      Decline
                    </button>
                    <button
                      className="button button-primary button-small"
                      type="button"
                      aria-label={`Approve ${e.full_name}’s encashment`}
                      onClick={() => void review(e.id, 'APPROVED')}
                    >
                      Approve
                    </button>
                  </span>
                ) : (
                  <span className={styles.wide}>
                    <Status value={e.status} />
                    <small>
                      {e.status === 'APPROVED' ? formatDate(e.reviewed_at) : e.rejection_reason}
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
          title="Decline this encashment?"
          subtitle={`${Number(rejectionModal.days)} ${Number(rejectionModal.days) === 1 ? 'day' : 'days'}, for ${rejectionModal.full_name}`}
          placeholder="e.g. Not enough earned leave left."
          close={() => setRejectionModal(null)}
          confirm={(reason) => review(rejectionModal.id, 'REJECTED', reason)}
        />
      )}
    </>
  );
}

export default AdminLeaveEncashmentsTab;
