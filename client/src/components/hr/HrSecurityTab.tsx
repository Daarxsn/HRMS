'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { formatDate, post } from '@/lib/api';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { useApp } from '@/lib/app-context';
import { isSuperAdminUser } from '@/lib/auth-utils';
import { eventLabel } from '@/lib/words';
import { Metric, SectionHead, SystemChecks } from './EnterpriseShared';
import styles from './hr.module.css';

export function Security({
  security,
  people,
  readiness,
  runAction,
}: {
  security: any;
  people: any[];
  readiness: any;
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const { user } = useApp();
  const [employeeId, setEmployeeId] = useState('');
  const target = people.find((p) => p.id === employeeId);

  const revoke = () => {
    if (!target || target.status !== 'ACTIVE') return;
    if (
      window.confirm(
        'Sign ' +
          target.full_name +
          ' out on every device? They can sign in again. The account stays active.',
      )
    )
      void runAction(() => post('/enterprise/admin/security/revoke/' + target.id));
  };

  const accounts = security?.accountSummary || {};

  return (
    <>
      <section
        className="fx-cluster"
        aria-label="Accounts"
        style={{ '--cols': 3, '--cols-phone': 2 } as React.CSSProperties}
      >
        <Metric label="Active accounts" value={accounts.active || 0} />
        <Metric label="Inactive accounts" value={accounts.inactive || 0} />
        <Metric label="Administrators" value={accounts.activeAdmins || 0} />
      </section>
      <div className="fx-split">
        <section className={`card ${styles.card}`}>
          <SectionHead title="What happened this week" note="Counted from the audit trail.">
            <Link className="button button-soft button-small" href="/admin/audit">
              Open the audit trail
            </Link>
          </SectionHead>
          {(security?.recentActions || []).length ? (
            <ul className={styles.rows}>
              {security.recentActions.map((r: any) => (
                <li key={r.action} className={styles.row}>
                  <span>
                    <b>{eventLabel(r.action)}</b>
                    <small>Last on {formatDate(r.last_at)}</small>
                  </span>
                  <span className={styles.amount}>{r.total}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.empty}>Nothing recorded in the last seven days.</p>
          )}
        </section>
        <section className="card fx-panel">
          <div className="card-heading">
            <div>
              <h2>Sign someone out</h2>
              <p>
                They are signed out on every device and can sign in again. Nothing else changes.
              </p>
            </div>
          </div>
          <ValidatedForm
            className="form-stack"
            onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              revoke();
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
                {people
                  .filter(
                    (p) => p.id !== user?.id && (isSuperAdminUser(user) || !isSuperAdminUser(p)),
                  )
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}, {p.employee_code}
                    </option>
                  ))}
              </select>
            </label>
            {target && target.status !== 'ACTIVE' && (
              <small role="status">
                This account is not active, so there is nothing to sign out.
              </small>
            )}
            <button
              className="button button-soft"
              type="submit"
              disabled={Boolean(target) && target.status !== 'ACTIVE'}
            >
              Sign them out
            </button>
          </ValidatedForm>
        </section>
      </div>
      <SystemChecks readiness={readiness} />
    </>
  );
}

export default Security;
