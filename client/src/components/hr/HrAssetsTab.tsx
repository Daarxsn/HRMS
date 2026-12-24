'use client';

import React, { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { patch, post } from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { Metric } from './EnterpriseShared';
import styles from './hr.module.css';

export function Assets({
  assets,
  people,
  runAction,
}: {
  assets: any[];
  people: any[];
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const [form, setForm] = useState({
    tag: '',
    name: '',
    category: 'Laptop',
    serial: '',
    notes: '',
  });
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);

  const filteredAssets = assets.filter((a) =>
    (
      String(a.name || '') +
      ' ' +
      String(a.asset_tag || '') +
      ' ' +
      String(a.serial_number || '') +
      ' ' +
      String(a.category || '') +
      ' ' +
      String(a.status || '')
    )
      .toLowerCase()
      .includes(query.toLowerCase()),
  );

  const save = async () => {
    if (!form.tag.trim() || !form.name.trim()) return;
    setBusy(true);
    try {
      await runAction(async () => {
        await post('/enterprise/admin/assets', {
          assetTag: form.tag.trim(),
          name: form.name.trim(),
          category: form.category.trim() || 'General',
          serialNumber: form.serial.trim(),
          notes: form.notes.trim(),
        });
        setForm({ tag: '', name: '', category: 'Laptop', serial: '', notes: '' });
        setAdding(false);
      });
    } finally {
      setBusy(false);
    }
  };

  const count = (status: string) => assets.filter((a) => a.status === status).length;

  return (
    <>
      <section
        className="fx-cluster"
        aria-label="Assets by status"
        style={{ '--cols': 4, '--cols-phone': 2 } as React.CSSProperties}
      >
        <Metric label="Available" tone="var(--status-green)" value={count('AVAILABLE')} />
        <Metric label="Assigned" value={count('ASSIGNED')} />
        <Metric label="In repair" tone="var(--status-yellow)" value={count('REPAIR')} />
        <Metric label="Retired" value={count('RETIRED')} />
      </section>
      <section className={`card ${styles.card}`}>
        <div className="fx-toolbar">
          <div className="search-box">
            <Search size={16} />
            <input
              aria-label="Search assets"
              placeholder="Search name, tag, serial or status"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="fx-toolbar-end">
            <button className="button button-primary" type="button" onClick={() => setAdding(true)}>
              <Plus size={16} /> Add an asset
            </button>
          </div>
        </div>
        {filteredAssets.length ? (
          <ul
            className={styles.rows}
            style={
              {
                '--columns': 'minmax(0, 1.6fr) minmax(0, 1fr) 220px 160px',
                '--columns-phone': '1fr 1fr',
              } as React.CSSProperties
            }
          >
            {filteredAssets.map((a) => (
              <li key={a.id} className={styles.row}>
                <span className={styles.wide}>
                  <b>{a.name}</b>
                  <small>
                    {a.asset_tag}
                    {a.serial_number && ', serial ' + a.serial_number}
                  </small>
                </span>
                <span className={`${styles.muted} ${styles.wide}`}>{a.category}</span>
                <select
                  aria-label={'Who has ' + a.name}
                  className="input"
                  value={a.assigned_employee_id || ''}
                  onChange={async (e) => {
                    const assignedEmployeeId = e.target.value || null;
                    await runAction(() =>
                      patch('/enterprise/admin/assets/' + a.id, { assignedEmployeeId }),
                    );
                  }}
                >
                  <option value="">No one</option>
                  {people
                    .filter(
                      (p) =>
                        p.id === a.assigned_employee_id ||
                        (p.status === 'ACTIVE' &&
                          (['EMPLOYEE', 'INTERN'].includes(p.role) || p.works_as)),
                    )
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                </select>
                <select
                  aria-label={'Status of ' + a.name}
                  className="input"
                  value={a.status}
                  onChange={async (e) => {
                    const status = e.target.value;
                    const isAssigned = Boolean(a.assigned_employee_id);
                    if (status === 'ASSIGNED') return;
                    if (
                      isAssigned &&
                      ['AVAILABLE', 'REPAIR', 'RETIRED'].includes(status) &&
                      !window.confirm(
                        'Changing ' +
                          a.name +
                          ' to ' +
                          status.toLowerCase().replace('_', ' ') +
                          ' will unassign it from the current employee and record its return. Continue?',
                      )
                    ) {
                      e.target.value = a.status;
                      return;
                    }
                    await runAction(() =>
                      patch(
                        '/enterprise/admin/assets/' + a.id,
                        isAssigned ? { status, assignedEmployeeId: null } : { status },
                      ),
                    );
                  }}
                >
                  {a.status === 'ASSIGNED' && <option value="ASSIGNED">Assigned</option>}
                  <option value="AVAILABLE">Available</option>
                  <option value="REPAIR">In repair</option>
                  <option value="RETIRED">Retired</option>
                </select>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>
            {assets.length ? 'No assets match your search.' : 'No assets yet. Add the first one.'}
          </p>
        )}
      </section>
      {adding && (
        <Modal
          title="Add an asset"
          subtitle="Add it here first, then choose who has it."
          close={() => setAdding(false)}
        >
          <ValidatedForm
            className="form-stack"
            onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              save();
            }}
          >
            <label className="form-field">
              <span>Asset tag</span>
              <input
                className="input"
                required
                minLength={2}
                maxLength={80}
                value={form.tag}
                onChange={(e) => setForm({ ...form, tag: e.target.value })}
              />
            </label>
            <label className="form-field">
              <span>Name</span>
              <input
                className="input"
                required
                minLength={2}
                maxLength={180}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label className="form-field">
              <span>Category</span>
              <input
                className="input"
                minLength={2}
                maxLength={80}
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              />
            </label>
            <label className="form-field">
              <span>Serial number (optional)</span>
              <input
                className="input"
                maxLength={160}
                value={form.serial}
                onChange={(e) => setForm({ ...form, serial: e.target.value })}
              />
            </label>
            <label className="form-field">
              <span>Notes (optional)</span>
              <textarea
                className="input"
                placeholder="Condition, accessories, warranty"
                maxLength={1000}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </label>
            <div className="form-modal-actions">
              <button className="button button-soft" type="button" onClick={() => setAdding(false)}>
                Cancel
              </button>
              <button className="button button-primary" type="submit" disabled={busy}>
                {busy ? 'Adding…' : 'Add asset'}
              </button>
            </div>
          </ValidatedForm>
        </Modal>
      )}
    </>
  );
}

export default Assets;
