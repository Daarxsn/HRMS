'use client';

import React, { useState } from 'react';
import { formatDate, patch, post } from '@/lib/api';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { today } from './EnterpriseShared';
import styles from './HrOffboardingTab.module.css';

export function Offboarding({
  rows,
  people,
  reload,
  runAction,
}: {
  rows: any[];
  people: any[];
  reload?: () => Promise<void>;
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const [employeeId, setEmployeeId] = useState(people.find((p) => p.role !== 'ADMIN')?.id || ''),
    [type, setType] = useState('RESIGNATION'),
    [date, setDate] = useState(today()),
    [reason, setReason] = useState(''),
    [query, setQuery] = useState('');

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
      setReason('');
    });
  };

  return (
    <div className={`${styles.grid} enterprise-grid`}>
      <section className="card enterprise-wide">
        <div className="card-heading">
          <div>
            <h2>Offboarding</h2>
            <p>Controlled separation cases with status and last-working-day visibility.</p>
          </div>
        </div>
        <div className="enterprise-toolbar">
          <input
            className="input"
            aria-label="Search separation cases"
            placeholder="Search employee, ID, case type or status"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className={`${styles.table} enterprise-table`}>
          <div className="enterprise-tr enterprise-th">
            <span>Employee</span>
            <span>Type</span>
            <span>Last working day</span>
            <span>Status</span>
          </div>
          {filteredRows.map((r) => (
            <div className="enterprise-tr enterprise-row" key={r.id}>
              <span>
                <b>{r.full_name}</b>
                <small>{r.employee_code}</small>
              </span>
              <span>{String(r.separation_type || '').replaceAll('_', ' ')}</span>
              <span>{formatDate(r.last_working_date)}</span>
              <span>
                <select
                  aria-label={'Status for ' + r.full_name}
                  className="enterprise-select"
                  value={r.status}
                  onChange={async (e) => {
                    const status = e.target.value;
                    if (
                      status === 'COMPLETED' &&
                      !window.confirm(
                        'Complete offboarding for ' +
                          r.full_name +
                          '? This immediately deactivates the employee account and revokes existing sessions. Confirm only after HR has completed the exit checks.',
                      )
                    ) {
                      e.target.value = r.status;
                      return;
                    }
                    if (
                      status === 'CANCELLED' &&
                      !window.confirm('Cancel the separation case for ' + r.full_name + '?')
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
                  <option value="COMPLETED">Complete · deactivate account</option>
                  <option value="CANCELLED">Cancel case</option>
                </select>
              </span>
            </div>
          ))}
          {!filteredRows.length && (
            <div className="enterprise-empty-row">
              {rows.length
                ? 'No cases match your search.'
                : 'No separation cases have been started.'}
            </div>
          )}
        </div>
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>Start separation</h2>
            <p>Create the HR case before deactivating an account.</p>
          </div>
        </div>
        <ValidatedForm
          className="form-stack"
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            create();
          }}
        >
          <label className="enterprise-field-label">
            Employee
            <select
              aria-label="Select employee for offboarding"
              className="input"
              required
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
            >
              {people
                .filter((p) => p.role !== 'ADMIN')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} · {p.employee_code}
                  </option>
                ))}
            </select>
          </label>
          <label className="enterprise-field-label">
            Separation type
            <select
              aria-label="Separation type"
              className="input"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option>RESIGNATION</option>
              <option>TERMINATION</option>
              <option>CONTRACT_END</option>
              <option>RETIREMENT</option>
              <option>OTHER</option>
            </select>
          </label>
          <label className="enterprise-field-label">
            Last working day
            <input
              className="input"
              aria-label="Last working day"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label className="enterprise-field-label">
            Reason (optional)
            <textarea
              className="input"
              aria-label="Separation reason (optional)"
              placeholder="Reason (optional)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <button className="button button-primary" type="submit">
            Start offboarding
          </button>
        </ValidatedForm>
      </section>
    </div>
  );
}

export default Offboarding;
