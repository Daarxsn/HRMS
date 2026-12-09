'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { formatDate, get, patch, post } from '@/lib/api';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { Metric, today } from './EnterpriseShared';
import styles from './HrOnboardingTab.module.css';

export function Onboarding({
  people,
  reload,
  runAction,
}: {
  people: any[];
  reload?: () => Promise<void>;
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const [employeeId, setEmployeeId] = useState(people[0]?.id || ''),
    [tasks, setTasks] = useState<any[]>([]),
    [title, setTitle] = useState(''),
    [category, setCategory] = useState('GENERAL'),
    [due, setDue] = useState(''),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState('');
  const [taskLoading, setTaskLoading] = useState(false),
    [taskError, setTaskError] = useState('');

  const overdueCount = tasks.filter(
    (t) => t.due_date && String(t.due_date).slice(0, 10) < today() && t.status !== 'COMPLETED',
  ).length;
  const blockedCount = tasks.filter((t) => t.status === 'BLOCKED').length;
  const completedCount = tasks.filter((t) => t.status === 'COMPLETED').length;
  const filteredTasks = tasks.filter((t) =>
    (String(t.title || '') + ' ' + String(t.category || '') + ' ' + String(t.status || ''))
      .toLowerCase()
      .includes(query.toLowerCase()),
  );

  const taskRequest = useRef(0);
  const load = async () => {
    const requestId = ++taskRequest.current;
    if (!employeeId) {
      setTasks([]);
      setTaskError('Select an employee to view onboarding tasks.');
      setTaskLoading(false);
      return;
    }
    setTasks([]);
    setTaskLoading(true);
    setTaskError('');
    try {
      const r = await get('/enterprise/admin/employees/' + employeeId + '/lifecycle');
      if (requestId === taskRequest.current) setTasks(r.tasks || []);
    } catch (e: any) {
      if (requestId === taskRequest.current)
        setTaskError(e.message || 'Could not load onboarding tasks.');
    } finally {
      if (requestId === taskRequest.current) setTaskLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [employeeId]);

  const add = async () => {
    if (!employeeId) {
      setTaskError('Select an employee first.');
      return;
    }
    if (!title.trim()) return;
    setBusy(true);
    setTaskError('');
    try {
      await runAction(async () => {
        await post('/enterprise/admin/employees/' + employeeId + '/onboarding', {
          title: title.trim(),
          category: category.trim() || 'GENERAL',
          dueDate: due || null,
        });
        setTitle('');
        setDue('');
      });
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${styles.card} card`}>
      <div className="card-heading">
        <div>
          <h2>Onboarding command</h2>
          <p>
            Build a clear checklist for every joiner, track progress and surface tasks that need
            attention.
          </p>
        </div>
      </div>
      <div className="enterprise-toolbar">
        <label className="enterprise-field-label">
          Employee
          <select
            aria-label="Select employee for onboarding"
            className="input"
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
          >
            {people.length ? (
              people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} · {p.employee_code}
                </option>
              ))
            ) : (
              <option value="">No employees available</option>
            )}
          </select>
        </label>
        <span className="enterprise-heading-actions">{tasks.length} total tasks</span>
      </div>
      <div className="enterprise-metrics onboarding-metrics">
        <Metric
          label="Completed"
          value={completedCount}
          detail={
            tasks.length
              ? Math.round((completedCount * 100) / tasks.length) + '% of checklist'
              : 'No tasks yet'
          }
        />
        <Metric
          label="In progress"
          value={tasks.filter((t) => t.status === 'IN_PROGRESS').length}
        />
        <Metric label="Overdue" value={overdueCount} detail="Past due and not completed" />
        <Metric label="Blocked" value={blockedCount} detail="Needs HR follow-up" />
      </div>
      <ValidatedForm
        className="enterprise-inline-form"
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          add();
        }}
      >
        <label className="enterprise-field-label">
          Task title
          <input
            className="input"
            aria-label="New onboarding task title"
            placeholder="Task title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="enterprise-field-label">
          Category
          <input
            className="input"
            aria-label="New onboarding task category"
            placeholder="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
        </label>
        <label className="enterprise-field-label">
          Due date
          <input
            className="input"
            aria-label="Onboarding task due date"
            type="date"
            min={today()}
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </label>
        <button className="button button-primary" type="submit" disabled={busy}>
          <Plus size={16} /> Add task
        </button>
      </ValidatedForm>
      {taskError && (
        <p className="muted-copy" role="alert">
          {taskError}{' '}
          <button
            className="button button-secondary button-sm"
            type="button"
            onClick={load}
            disabled={taskLoading}
          >
            {taskLoading ? 'Retrying…' : 'Retry'}
          </button>
        </p>
      )}
      <div className="enterprise-toolbar">
        <input
          className="input"
          aria-label="Search onboarding tasks"
          placeholder="Search tasks by title, category or status"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="enterprise-heading-actions">{filteredTasks.length} shown</span>
      </div>
      {taskLoading ? (
        <div className="loading-panel" role="status">
          <span className="spinner" />
          <p>Loading onboarding tasks…</p>
        </div>
      ) : (
        <div className={`${styles.checklist} enterprise-checklist`}>
          {filteredTasks.map((t) => {
            const overdue = Boolean(
              t.due_date && String(t.due_date).slice(0, 10) < today() && t.status !== 'COMPLETED',
            );
            return (
              <div className={'check-row ' + (overdue ? 'check-row-overdue' : '')} key={t.id}>
                <span className={'check-circle ' + (t.status === 'COMPLETED' ? 'done' : '')}>
                  {t.status === 'COMPLETED' ? <Check size={13} /> : null}
                </span>
                <div>
                  <b>{t.title}</b>
                  <small>
                    {t.category}
                    {t.due_date ? ' · Due ' + formatDate(t.due_date) : ''}
                  </small>
                  {overdue && <span className="onboarding-overdue-label">Overdue</span>}
                </div>
                <select
                  aria-label={'Status for onboarding task ' + t.title}
                  className="enterprise-select"
                  value={t.status}
                  onChange={async (e) => {
                    const status = e.target.value;
                    await runAction(() =>
                      patch('/enterprise/admin/onboarding/' + t.id, { status }),
                    );
                    await load();
                  }}
                >
                  <option value="PENDING">Pending</option>
                  <option value="IN_PROGRESS">In progress</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="BLOCKED">Blocked</option>
                </select>
              </div>
            );
          })}
          {!filteredTasks.length && (
            <div className="enterprise-empty-row">
              {tasks.length
                ? 'No tasks match your search.'
                : 'No onboarding tasks yet. Add the first task above.'}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default Onboarding;
