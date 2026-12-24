'use client';

import React, { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { formatDate, patch, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { sentence } from '@/lib/words';
import { Modal } from '@/components/ui/Modal';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { today } from './EnterpriseShared';
import styles from './hr.module.css';

export function Offboarding({
  rows,
  people,
  runAction,
}: {
  rows: any[];
  people: any[];
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const [employeeId, setEmployeeId] = useState(''),
    [type, setType] = useState('RESIGNATION'),
    [date, setDate] = useState(today()),
    [reason, setReason] = useState(''),
    [query, setQuery] = useState(''),
    [open, setOpen] = useState(false);

  const { user } = useApp();
  const leaving = new Set(
    rows.filter((r) => ['OPEN', 'IN_PROGRESS'].includes(r.status)).map((r) => r.employee_id),
  );
  // Nobody starts their own exit, or a second one for the same person.
  const choices = people.filter(
    (p) => p.status === 'ACTIVE' && p.id !== user?.id && !leaving.has(p.id),
  );
  const closeForm = () => {
    setOpen(false);
    setEmployeeId('');
    setType('RESIGNATION');
    setDate(today());
    setReason('');
  };

  const filteredRows = rows.filter((r) =>
    (
      String(r.full_name || '') +
      ' ' +
      String(r.employee_code || '') +
      ' ' +
      String(r.separation_type || '') +
      ' ' +
      String(r.status || '')
    )
      .toLowerCase()
      .includes(query.toLowerCase()),
  );

  const create = async () => {
    if (!employeeId || !date) return;
    await runAction(async () => {
      await post('/enterprise/admin/separations', {
        employeeId,
        separationType: type,
        lastWorkingDate: date,
        reason: reason.trim(),
      });
      closeForm();
    });
  };

  return (
    <>
      <section className={`card ${styles.card}`}>
        <div className="fx-toolbar">
          <div className="search-box">
            <Search size={16} />
            <input
              aria-label="Search exits"
              placeholder="Search name, ID or status"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="fx-toolbar-end">
            <button className="button button-primary" type="button" onClick={() => setOpen(true)}>
              <Plus size={16} /> Start an exit
            </button>
          </div>
        </div>
        {filteredRows.length ? (
          <ul
            className={styles.rows}
            style={
              {
                '--columns': 'minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) 240px',
                '--columns-phone': 'minmax(0, 1fr)',
              } as React.CSSProperties
            }
          >
            {filteredRows.map((r) => (
              <li key={r.id} className={styles.row}>
                <span>
                  <b>{r.full_name}</b>
                  <small>{r.employee_code}</small>
                </span>
                <span className={styles.muted}>{sentence(r.separation_type)}</span>
                <span className={styles.muted}>Last day {formatDate(r.last_working_date)}</span>
                <select
                  aria-label={'Status of the exit for ' + r.full_name}
                  className="input"
                  value={r.status}
                  onChange={async (e) => {
                    const status = e.target.value;
                    if (
                      status === 'COMPLETED' &&
                      !window.confirm(
                        'Complete the exit for ' +
                          r.full_name +
                          '? Their account closes now and they are signed out everywhere. Do this only after the exit checks are finished.',
                      )
                    ) {
                      e.target.value = r.status;
                      return;
                    }
                    if (
                      status === 'CANCELLED' &&
                      !window.confirm('Cancel the exit for ' + r.full_name + '?')
                    ) {
                      e.target.value = r.status;
                      return;
                    }
                    await runAction(() =>
                      patch('/enterprise/admin/separations/' + r.id, { status }),
                    );
                  }}
                >
                  <option value="OPEN">Open</option>
                  <option value="IN_PROGRESS">In progress</option>
                  <option value="COMPLETED">Completed, account closed</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>
            {rows.length ? 'No exits match your search.' : 'No one is leaving right now.'}
          </p>
        )}
      </section>
      {open && (
        <Modal
          title="Start an exit"
          subtitle="Their account stays open until you mark the exit completed."
          close={closeForm}
        >
          <ValidatedForm
            className="form-stack"
            onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              create();
            }}
          >
            <label className="form-field">
              <span>Employee</span>
              <select
                className="input"
                required
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
              >
                <option value="">Choose a person</option>
                {choices.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}, {p.employee_code}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Why they are leaving</span>
              <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
                <option value="RESIGNATION">Resignation</option>
                <option value="TERMINATION">Termination</option>
                <option value="CONTRACT_END">Contract end</option>
                <option value="RETIREMENT">Retirement</option>
                <option value="OTHER">Other</option>
              </select>
            </label>
            <label className="form-field">
              <span>Last working day</span>
              <input
                className="input"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label className="form-field">
              <span>Notes (optional)</span>
              <textarea
                className="input"
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <div className="form-modal-actions">
              <button className="button button-soft" type="button" onClick={closeForm}>
                Cancel
              </button>
              <button className="button button-primary" type="submit">
                Start the exit
              </button>
            </div>
          </ValidatedForm>
        </Modal>
      )}
    </>
  );
}

export default Offboarding;
