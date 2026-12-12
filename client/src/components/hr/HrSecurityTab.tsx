'use client';

import React, { useState } from 'react';
import { formatDate, post } from '@/lib/api';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { Metric, Status } from './EnterpriseShared';
import styles from './HrSecurityTab.module.css';

export function Security({
  security,
  people,
  readiness,
  reload,
  runAction,
}: {
  security: any;
  people: any[];
  readiness: any;
  reload?: () => Promise<void>;
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const [employeeId, setEmployeeId] = useState('');
  const target = people.find((p) => p.id === employeeId);

  const revoke = () => {
    if (!target || target.status !== 'ACTIVE') return;
    if (
      window.confirm(
        'Revoke the active session for ' +
          target.full_name +
          '? They will need to sign in again. This does not deactivate the account.',
      )
    )
      void runAction(() => post('/enterprise/admin/security/revoke/' + target.id));
  };

  return (
    <div className={`${styles.grid} enterprise-grid`}>
      <section className="card enterprise-wide">
        <div className="card-heading">
          <div>
            <h2>Security control plane</h2>
            <p>Session revocation and production readiness in one view.</p>
          </div>
          <Status value="PROTECTED" />
        </div>
        <div className="enterprise-metrics">
          <Metric label="Active accounts" value={security?.accountSummary?.active || 0} />
          <Metric label="Inactive accounts" value={security?.accountSummary?.inactive || 0} />
          <Metric label="Active admins" value={security?.accountSummary?.activeAdmins || 0} />
          <Metric label="Readiness" value={readiness?.status || '—'} />
        </div>
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>Revoke session</h2>
            <p>Force an employee to authenticate again.</p>
          </div>
        </div>
        <ValidatedForm
          className="form-stack"
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            revoke();
          }}
        >
          <label className="enterprise-field-label">
            Employee
            <select
              aria-label="Employee to sign out"
              className="input"
              required
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
            >
              <option value="">Choose employee</option>
              {people
                .filter((p) => p.role !== 'ADMIN')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} · {p.employee_code}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="button button-secondary"
            type="submit"
            disabled={Boolean(target) && target.status !== 'ACTIVE'}
          >
            Revoke active session
          </button>
          {target && target.status !== 'ACTIVE' && (
            <small className="security-action-note" role="status">
              This account is not active, so it has no session to revoke.
            </small>
          )}
          <small className="security-action-note">
            This invalidates the selected employee’s existing session. It does not change their
            employment status or permissions.
          </small>
        </ValidatedForm>
      </section>
      <section className="card enterprise-wide">
        <div className="card-heading">
          <div>
            <h2>Recent security activity</h2>
            <p>Top audit actions over seven days.</p>
          </div>
        </div>
        <div className={`${styles.readinessList} readiness-list`}>
          {(security?.recentActions || []).map((r: any) => (
            <div key={r.action}>
              <b>{r.action.replaceAll('_', ' ')}</b>
              <span>{r.total}</span>
              <small>{formatDate(r.last_at)}</small>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default Security;
