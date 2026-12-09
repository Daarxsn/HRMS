'use client';

import React, { useState } from 'react';
import { patch, post } from '@/lib/api';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { Status } from './EnterpriseShared';
import styles from './HrPoliciesTab.module.css';

export function Policies({
  policies,
  reload,
  runAction,
}: {
  policies: any[];
  reload?: () => Promise<void>;
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const emptyForm = { title: '', category: 'People', version: '1.0', body: '' };
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  const filteredPolicies = policies.filter((p) =>
    (
      String(p.title || '') +
      ' ' +
      String(p.category || '') +
      ' ' +
      String(p.version || '') +
      ' ' +
      String(p.status || '')
    )
      .toLowerCase()
      .includes(query.toLowerCase()),
  );

  const reset = () => {
    setForm(emptyForm);
    setEditingId('');
  };

  const save = async () => {
    if (!form.title.trim() || form.body.trim().length < 20 || busy) return;
    setBusy(true);
    try {
      await runAction(async () => {
        const payload = {
          ...form,
          title: form.title.trim(),
          category: form.category.trim() || 'People',
          version: form.version.trim() || '1.0',
          body: form.body.trim(),
        };
        if (editingId) await patch('/enterprise/admin/policies/' + editingId, payload);
        else await post('/enterprise/admin/policies', payload);
        reset();
      });
    } finally {
      setBusy(false);
    }
  };

  const edit = (p: any) => {
    setEditingId(p.id);
    setForm({
      title: p.title || '',
      category: p.category || 'People',
      version: p.version || '1.0',
      body: p.body || '',
    });
  };

  return (
    <div className={`${styles.grid} enterprise-grid`}>
      <section className="card enterprise-wide">
        <div className="card-heading">
          <div>
            <h2>Policy library</h2>
            <p>Versioned policies with publication and acknowledgement coverage.</p>
          </div>
          <span className="enterprise-heading-actions">{filteredPolicies.length} policies</span>
        </div>
        <div className="enterprise-toolbar">
          <input
            className="input"
            aria-label="Search policies"
            placeholder="Search title, category, version or status"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className={`${styles.policyList} policy-list`}>
          {filteredPolicies.map((p) => (
            <div className="policy-row" key={p.id}>
              <div>
                <b>{p.title}</b>
                <small>
                  {p.category} · v{p.version} · {Number(p.acknowledgements || 0)}/
                  {Number(p.active_people || 0)} acknowledged
                </small>
              </div>
              <Status value={p.status} />
              <div className="policy-row-actions">
                <button
                  className="button button-secondary button-sm"
                  type="button"
                  disabled={p.status === 'PUBLISHED' || Number(p.acknowledgements || 0) > 0}
                  title={
                    p.status === 'PUBLISHED' || Number(p.acknowledgements || 0) > 0
                      ? 'Published or acknowledged policies are immutable; create a new version instead.'
                      : 'Edit draft policy'
                  }
                  onClick={() => edit(p)}
                >
                  Edit
                </button>
                <button
                  className="button button-secondary button-sm"
                  type="button"
                  onClick={() =>
                    runAction(() =>
                      patch('/enterprise/admin/policies/' + p.id, {
                        status: p.status === 'PUBLISHED' ? 'ARCHIVED' : 'PUBLISHED',
                      }),
                    )
                  }
                >
                  {p.status === 'PUBLISHED'
                    ? 'Archive'
                    : p.status === 'ARCHIVED'
                      ? 'Republish'
                      : 'Publish'}
                </button>
              </div>
            </div>
          ))}
          {!filteredPolicies.length && (
            <div className="enterprise-empty-row">
              {policies.length
                ? 'No policies match your search.'
                : 'No policies yet. Create a draft to start the policy library.'}
            </div>
          )}
        </div>
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>{editingId ? 'Edit policy' : 'Create policy'}</h2>
            <p>
              {editingId
                ? 'Update the selected policy while preserving its publication state.'
                : 'Create a draft. Publish only after the content has been reviewed.'}
            </p>
          </div>
          {editingId && (
            <button className="button button-secondary button-sm" type="button" onClick={reset}>
              Cancel
            </button>
          )}
        </div>
        <ValidatedForm
          className="form-stack"
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            save();
          }}
        >
          <label className="enterprise-field-label">
            Policy title
            <input
              aria-label="Policy title"
              className="input"
              required
              placeholder="e.g. Information Security Policy"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </label>
          <div className="enterprise-form-pair">
            <label className="enterprise-field-label">
              Category
              <input
                aria-label="Category"
                className="input"
                placeholder="People"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              />
            </label>
            <label className="enterprise-field-label">
              Version
              <input
                aria-label="Version"
                className="input"
                placeholder="1.0"
                value={form.version}
                onChange={(e) => setForm({ ...form, version: e.target.value })}
              />
            </label>
          </div>
          <label className="enterprise-field-label">
            Policy content
            <textarea
              aria-label="Policy content"
              className="input enterprise-textarea"
              required
              minLength={20}
              placeholder="Write clear policy guidance (at least 20 characters)."
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
            />
            <small>{form.body.length}/20,000 characters · minimum 20</small>
          </label>
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : editingId ? 'Save changes' : 'Create draft'}
          </button>
        </ValidatedForm>
      </section>
    </div>
  );
}

export default Policies;
