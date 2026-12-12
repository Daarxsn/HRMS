'use client';

import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { formatDate, get, patch } from '@/lib/api';
import { EnterpriseModal, Status } from './EnterpriseShared';
import styles from './HrGrievancesTab.module.css';

export function AdminGrievancesTab({
  runAction,
}: {
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const [grievances, setGrievances] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<any>(null);
  const [statusVal, setStatusVal] = useState('OPEN');
  const [notesVal, setNotesVal] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await get('/enterprise/admin/grievances');
      setGrievances(res.grievances || []);
    } catch {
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
    <div className={`${styles.grid} enterprise-grid`}>
      <section className="card enterprise-wide">
        <div className="card-heading">
          <div>
            <h2>Confidential Grievance & PoSH Incident Desk</h2>
            <p>
              Protected investigation console for PoSH, Good Samaritan whistleblowing, and workplace
              integrity complaints.
            </p>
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
            <span className="spinner" /> Loading reports…
          </div>
        ) : grievances.length === 0 ? (
          <div className="enterprise-empty-row">No confidential grievances recorded.</div>
        ) : (
          <div className="table-scroll">
            <table aria-label="Confidential grievances investigation log">
              <thead>
                <tr>
                  <th scope="col">Ref Code</th>
                  <th scope="col">Category</th>
                  <th scope="col">Reporter</th>
                  <th scope="col">Subject</th>
                  <th scope="col">ICC Routing</th>
                  <th scope="col">Status</th>
                  <th scope="col">Filed</th>
                  <th scope="col">Review</th>
                </tr>
              </thead>
              <tbody>
                {grievances.map((g) => (
                  <tr key={g.id}>
                    <td>
                      <code style={{ fontWeight: 700, color: 'var(--fx-gold, #DAAF51)' }}>
                        {g.reference_code}
                      </code>
                    </td>
                    <td>
                      <span
                        style={{
                          display: 'inline-flex',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '11px',
                          fontWeight: 700,
                          background:
                            g.category === 'POSH'
                              ? 'rgba(147, 19, 20, 0.15)'
                              : 'rgba(218, 175, 81, 0.15)',
                          color:
                            g.category === 'POSH'
                              ? 'var(--fx-red, #931314)'
                              : 'var(--fx-gold, #DAAF51)',
                        }}
                      >
                        {g.category.replaceAll('_', ' ')}
                      </span>
                    </td>
                    <td>{g.is_anonymous ? <i>Anonymous</i> : <b>{g.reporter_name}</b>}</td>
                    <td>
                      <b>{g.subject}</b>
                      <div className="table-subline">{g.description.slice(0, 60)}…</div>
                    </td>
                    <td>
                      {g.assigned_to_icc ? (
                        <span style={{ color: 'var(--fx-red, #931314)', fontWeight: 700 }}>
                          Assigned to ICC
                        </span>
                      ) : (
                        'HR General'
                      )}
                    </td>
                    <td>
                      <Status value={g.status} />
                    </td>
                    <td>{formatDate(g.created_at)}</td>
                    <td>
                      <button
                        className="button button-soft button-small"
                        type="button"
                        onClick={() => openReview(g)}
                      >
                        Inspect & update
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && (
        <EnterpriseModal
          title={`Confidential Case · ${selected.reference_code}`}
          close={() => setSelected(null)}
        >
          <div className="form-stack">
            <div
              className={styles.caseMeta}
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '12px',
                background: 'var(--color-surface-2, rgba(0,0,0,0.03))',
                padding: '12px',
                borderRadius: '8px',
              }}
            >
              <div>
                <small>Category</small>
                <br />
                <b>{selected.category}</b>
              </div>
              <div>
                <small>Reporter</small>
                <br />
                <b>
                  {selected.is_anonymous
                    ? 'Protected Anonymous'
                    : `${selected.reporter_name} (${selected.reporter_email})`}
                </b>
              </div>
              <div>
                <small>Date Submitted</small>
                <br />
                <b>{formatDate(selected.created_at)}</b>
              </div>
              <div>
                <small>Routing</small>
                <br />
                <b>
                  {selected.assigned_to_icc ? 'Internal Complaints Committee (ICC)' : 'General HR'}
                </b>
              </div>
            </div>

            <div>
              <label className="enterprise-field-label">Subject</label>
              <div style={{ fontWeight: 700, fontSize: '15px' }}>{selected.subject}</div>
            </div>

            <div>
              <label className="enterprise-field-label">Full Report Statement</label>
              <div
                style={{
                  whiteSpace: 'pre-wrap',
                  background: 'var(--color-bg, #fff)',
                  padding: '12px',
                  border: '1px solid var(--color-border, #ddd)',
                  borderRadius: '8px',
                  maxHeight: '180px',
                  overflowY: 'auto',
                }}
              >
                {selected.description}
              </div>
            </div>

            <label className="enterprise-field-label">
              Investigation Status
              <select
                aria-label="Investigation Status"
                className="input"
                value={statusVal}
                onChange={(e) => setStatusVal(e.target.value)}
              >
                <option value="OPEN">OPEN</option>
                <option value="UNDER_INVESTIGATION">UNDER INVESTIGATION</option>
                <option value="RESOLVED">RESOLVED</option>
                <option value="CLOSED">CLOSED</option>
              </select>
            </label>

            <label className="enterprise-field-label">
              Confidential Investigation Notes / Resolution
              <textarea
                className="input enterprise-textarea"
                placeholder="Record findings, witness consultations, or resolution measures (visible to reporter via tracker)."
                value={notesVal}
                onChange={(e) => setNotesVal(e.target.value)}
              />
            </label>

            <div
              className={styles.modalFooter}
              style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}
            >
              <button
                className="button button-soft"
                type="button"
                onClick={() => setSelected(null)}
              >
                Cancel
              </button>
              <button className="button button-primary" type="button" onClick={() => void update()}>
                Save case progress
              </button>
            </div>
          </div>
        </EnterpriseModal>
      )}
    </div>
  );
}

export default AdminGrievancesTab;
