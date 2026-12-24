'use client';

import React, { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { patch, post } from '@/lib/api';
import { sentence } from '@/lib/words';
import { Modal } from '@/components/ui/Modal';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { Status } from './EnterpriseShared';
import styles from './hr.module.css';

export function Policies({
  policies,
  runAction,
}: {
  policies: any[];
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const emptyForm = { title: '', category: 'People', version: '1.0', body: '' };
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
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
    setOpen(false);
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
    setOpen(true);
  };

  return (
    <>
      <section className={`card ${styles.card}`}>
        <div className="fx-toolbar">
          <div className="search-box">
            <Search size={16} />
            <input
              aria-label="Search policies"
              placeholder="Search title, category or status"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="fx-toolbar-end">
            <button
              className="button button-primary"
              type="button"
              onClick={() => {
                setForm(emptyForm);
                setEditingId('');
                setOpen(true);
              }}
            >
              <Plus size={16} /> Write a policy
            </button>
          </div>
        </div>
        {filteredPolicies.length ? (
          <ul
            className={styles.rows}
            style={
              {
                '--columns': 'minmax(0, 1.6fr) minmax(0, 1fr) 120px 190px',
                '--columns-phone': 'minmax(0, 1fr) auto',
              } as React.CSSProperties
            }
          >
            {filteredPolicies.map((p) => {
              const read = Number(p.acknowledgements || 0);
              const locked = p.status === 'PUBLISHED' || read > 0;
              return (
                <li key={p.id} className={styles.row}>
                  <span>
                    <b>{p.title}</b>
                    <small>
                      {sentence(p.category)}, version {p.version}
                    </small>
                  </span>
                  <span className={`${styles.muted} ${styles.wide}`}>
                    {p.status === 'DRAFT' && !read
                      ? 'Not published yet'
                      : `Signed by ${read} of ${Number(p.active_people || 0)}`}
                  </span>
                  <span>
                    <Status value={p.status} />
                  </span>
                  <span className={`${styles.actions} ${styles.end} ${styles.wide}`}>
                    {!locked && (
                      <button
                        className="button button-soft button-small"
                        type="button"
                        aria-label={'Edit ' + p.title}
                        onClick={() => edit(p)}
                      >
                        Edit
                      </button>
                    )}
                    <button
                      className="button button-soft button-small"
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
                          ? 'Publish again'
                          : 'Publish'}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.empty}>
            {policies.length
              ? 'No policies match your search.'
              : 'No policies yet. Write the first one as a draft.'}
          </p>
        )}
        <p className="fx-foot">
          A published policy cannot be edited. To change it, write a new version and archive the old
          one.
        </p>
      </section>
      {open && (
        <Modal
          title={editingId ? 'Edit this draft' : 'Write a policy'}
          subtitle="Staff see it only after you publish it."
          close={reset}
        >
          <ValidatedForm
            className="form-stack"
            onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              save();
            }}
          >
            <label className="form-field">
              <span>Policy title</span>
              <input
                className="input"
                required
                placeholder="e.g. Information Security Policy"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </label>
            <div className="form-two">
              <label className="form-field">
                <span>Category</span>
                <input
                  className="input"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                />
              </label>
              <label className="form-field">
                <span>Version</span>
                <input
                  className="input"
                  value={form.version}
                  onChange={(e) => setForm({ ...form, version: e.target.value })}
                />
              </label>
            </div>
            <label className="form-field">
              <span>Policy content</span>
              <textarea
                className="input"
                required
                minLength={20}
                placeholder="What people need to know, in plain words."
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
              />
              <small>{form.body.length} of 20,000 characters. At least 20.</small>
            </label>
            <div className="form-modal-actions">
              <button className="button button-soft" type="button" onClick={reset}>
                Cancel
              </button>
              <button className="button button-primary" type="submit" disabled={busy}>
                {busy ? 'Saving…' : editingId ? 'Save changes' : 'Save as draft'}
              </button>
            </div>
          </ValidatedForm>
        </Modal>
      )}
    </>
  );
}

export default Policies;
