'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { formatDate, get, patch } from '@/lib/api';
import { sentence } from '@/lib/words';
import { Modal } from '@/components/ui/Modal';
import { LoadError, SectionHead, Status } from './EnterpriseShared';
import styles from './hr.module.css';

const categoryLabel = (code: string) =>
  code === 'POSH' ? 'Sexual harassment (PoSH)' : sentence(code);

export function AdminGrievancesTab({
  runAction,
}: {
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const [grievances, setGrievances] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<any>(null);
  const [statusVal, setStatusVal] = useState('OPEN');
  const [notesVal, setNotesVal] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await get('/enterprise/admin/grievances');
      setGrievances(res.grievances || []);
    } catch (e: any) {
      setError(e.message || 'The reports could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openReview = (g: any) => {
    setSelected(g);
    setStatusVal(g.status || 'OPEN');
    setNotesVal(g.resolution_notes || '');
  };

  const update = async () => {
    if (!selected) return;
    await runAction(async () => {
      await patch(`/enterprise/admin/grievances/${selected.id}`, {
        status: statusVal,
        resolution_notes: notesVal,
      });
      await load();
      setSelected(null);
    });
  };

  return (
    <>
      <section className={`card ${styles.card}`}>
        <SectionHead
          title="Grievances"
          note="Confidential. Open a report only if you are handling it."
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
            <span className="spinner" /> Loading reports…
          </div>
        ) : error ? (
          <LoadError message={error} retry={() => void load()} />
        ) : grievances.length === 0 ? (
          <p className={styles.empty}>No reports have been made.</p>
        ) : (
          <ul
            className={styles.rows}
            style={
              {
                '--columns': 'minmax(0, 1.6fr) minmax(0, 1fr) minmax(0, 1fr) 170px 80px',
                '--columns-phone': 'minmax(0, 1fr) auto',
              } as React.CSSProperties
            }
          >
            {grievances.map((g) => (
              <li key={g.id} className={styles.row}>
                <span className={styles.wide}>
                  <b>{g.subject}</b>
                  <small>
                    <code>{g.reference_code}</code>, {formatDate(g.created_at)}
                  </small>
                </span>
                <span className={`${styles.muted} ${styles.wide}`}>
                  {categoryLabel(g.category)}
                  <small>{g.assigned_to_icc ? 'With the ICC' : 'With HR'}</small>
                </span>
                <span className={`${styles.muted} ${styles.wide}`}>
                  {g.is_anonymous ? 'Anonymous' : 'From ' + g.reporter_name}
                </span>
                <span>
                  <Status value={g.status} />
                </span>
                <button
                  className="button button-soft button-small"
                  type="button"
                  aria-label={'Review ' + g.reference_code}
                  onClick={() => openReview(g)}
                >
                  Review
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {selected && (
        <Modal
          title={selected.subject}
          subtitle={'Report ' + selected.reference_code}
          close={() => setSelected(null)}
        >
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              void update();
            }}
          >
            <dl className="fx-facts">
              <div>
                <dt>About</dt>
                <dd>{categoryLabel(selected.category)}</dd>
              </div>
              <div>
                <dt>From</dt>
                <dd>
                  {selected.is_anonymous
                    ? 'Anonymous'
                    : `${selected.reporter_name} (${selected.reporter_email})`}
                </dd>
              </div>
              <div>
                <dt>Sent</dt>
                <dd>{formatDate(selected.created_at)}</dd>
              </div>
              <div>
                <dt>Handled by</dt>
                <dd>{selected.assigned_to_icc ? 'Internal Complaints Committee (ICC)' : 'HR'}</dd>
              </div>
            </dl>
            <div className="form-field">
              <span>What they wrote</span>
              <p className={styles.statement} tabIndex={0}>
                {selected.description}
              </p>
            </div>
            <label className="form-field">
              <span>Status</span>
              <select
                className="input"
                value={statusVal}
                onChange={(e) => setStatusVal(e.target.value)}
              >
                <option value="OPEN">Open</option>
                <option value="UNDER_INVESTIGATION">Under investigation</option>
                <option value="RESOLVED">Resolved</option>
                <option value="CLOSED">Closed</option>
              </select>
            </label>
            <label className="form-field">
              <span>Notes for the person who reported it</span>
              <textarea
                className="input"
                placeholder="What was found and what happens next. They can read this when they track the report."
                value={notesVal}
                onChange={(e) => setNotesVal(e.target.value)}
              />
            </label>
            <div className="form-modal-actions">
              <button
                className="button button-soft"
                type="button"
                onClick={() => setSelected(null)}
              >
                Cancel
              </button>
              <button className="button button-primary" type="submit">
                Save
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export default AdminGrievancesTab;
