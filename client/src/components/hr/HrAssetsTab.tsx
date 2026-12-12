'use client';

import React, { useState } from 'react';
import { patch, post } from '@/lib/api';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { Metric } from './EnterpriseShared';
import styles from './HrAssetsTab.module.css';

export function Assets({
  assets,
  people,
  reload,
  runAction,
}: {
  assets: any[];
  people: any[];
  reload?: () => Promise<void>;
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
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${styles.grid} enterprise-grid`}>
      <section className="card enterprise-wide">
        <div className="card-heading">
          <div>
            <h2>Asset register</h2>
            <p>Track equipment from available → assigned → repair → retired.</p>
          </div>
        </div>
        <div className="enterprise-metrics">
          <Metric label="Available" value={assets.filter((a) => a.status === 'AVAILABLE').length} />
          <Metric label="Assigned" value={assets.filter((a) => a.status === 'ASSIGNED').length} />
          <Metric label="Repair" value={assets.filter((a) => a.status === 'REPAIR').length} />
          <Metric label="Retired" value={assets.filter((a) => a.status === 'RETIRED').length} />
        </div>
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>Register asset</h2>
            <p>Create the asset before handing it over.</p>
          </div>
        </div>
        <ValidatedForm
          className="form-stack"
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            save();
          }}
        >
          <label className="enterprise-field-label">
            Asset tag
            <input
              className="input"
              aria-label="Asset tag"
              placeholder="Asset tag"
              required
              value={form.tag}
              onChange={(e) => setForm({ ...form, tag: e.target.value })}
            />
          </label>
          <label className="enterprise-field-label">
            Name
            <input
              className="input"
              aria-label="Asset name"
              placeholder="Name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>
          <label className="enterprise-field-label">
            Category
            <input
              className="input"
              aria-label="Asset category"
              placeholder="Category"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
          </label>
          <label className="enterprise-field-label">
            Serial number (optional)
            <input
              className="input"
              aria-label="Serial number"
              placeholder="Serial number (optional)"
              value={form.serial}
              onChange={(e) => setForm({ ...form, serial: e.target.value })}
            />
          </label>
          <label className="enterprise-field-label">
            Notes (optional)
            <textarea
              className="input enterprise-textarea"
              aria-label="Asset notes"
              placeholder="Notes (optional: condition, accessories, warranty)"
              maxLength={1000}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </label>
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? 'Registering…' : 'Register asset'}
          </button>
        </ValidatedForm>
      </section>
      <section className="card enterprise-wide">
        <div className="card-heading">
          <div>
            <h2>Inventory</h2>
            <p>
              {filteredAssets.length} of {assets.length} registered assets · assignment and
              condition are tracked separately.
            </p>
          </div>
          <span className="enterprise-heading-actions">Asset register</span>
        </div>
        <div className="enterprise-toolbar">
          <input
            className="input"
            aria-label="Search assets"
            placeholder="Search asset tag, name, serial or status"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className={`${styles.table} enterprise-table`}>
          <div className="enterprise-tr enterprise-th">
            <span>Asset</span>
            <span>Category</span>
            <span>Assignee</span>
            <span>Status</span>
          </div>
          {filteredAssets.map((a) => (
            <div className="enterprise-tr enterprise-row" key={a.id}>
              <span>
                <b>{a.name}</b>
                <small>
                  {a.asset_tag} · {a.serial_number || 'No serial'}
                </small>
              </span>
              <span>{a.category}</span>
              <span>
                <select
                  aria-label={'Assignee for ' + a.name}
                  className="enterprise-select"
                  value={a.assigned_employee_id || ''}
                  onChange={async (e) => {
                    const assignedEmployeeId = e.target.value || null;
                    await runAction(() =>
                      patch('/enterprise/admin/assets/' + a.id, { assignedEmployeeId }),
                    );
                  }}
                >
                  <option value="">Unassigned</option>
                  {people
                    .filter((p) => p.status === 'ACTIVE' && p.role === 'EMPLOYEE')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                </select>
              </span>
              <span>
                <select
                  aria-label={'Status for ' + a.name}
                  className="enterprise-select"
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
              </span>
            </div>
          ))}
          {!filteredAssets.length && (
            <div className="enterprise-empty-row">
              {assets.length
                ? 'No assets match your search.'
                : 'No assets have been registered yet.'}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default Assets;
