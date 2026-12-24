'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { formatDate, get, patch, post } from '@/lib/api';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { sentence } from '@/lib/words';
import { today } from './EnterpriseShared';
import styles from './hr.module.css';

export function Onboarding({
  people,
  runAction,
}: {
  people: any[];
  runAction: (fn: () => Promise<any>) => Promise<void>;
}) {
  const [employeeId, setEmployeeId] = useState(people[0]?.id || ''),
    [tasks, setTasks] = useState<any[]>([]),
    [title, setTitle] = useState(''),
    [category, setCategory] = useState('General'),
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
  // The person chosen now, which may not be the one a slow save was started for.
  const chosen = useRef(employeeId);
  useEffect(() => {
    chosen.current = employeeId;
  }, [employeeId]);
  const load = async () => {
    const employeeId = chosen.current;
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
    <div className="fx-split">
      <section className={`card ${styles.card}`}>
        <div className="fx-toolbar">
          <div className="select-wrap">
            <select
              aria-label="Whose onboarding"
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
            >
              {people.length ? (
                people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}, {p.employee_code}
                  </option>
                ))
              ) : (
                <option value="">No one to show</option>
              )}
            </select>
          </div>
          {tasks.length > 0 && (
            <div className="fx-toolbar-end">
              <div className="search-box">
                <Search size={16} />
                <input
                  aria-label="Search onboarding tasks"
                  placeholder="Search tasks"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>
        {taskError ? (
          <div className="admin-empty-recovery" role="alert">
            <b>{taskError}</b>
            <button
              className="button button-soft button-small"
              type="button"
              onClick={load}
              disabled={taskLoading}
            >
              {taskLoading ? 'Retrying…' : 'Try again'}
            </button>
          </div>
        ) : taskLoading ? (
          <div className="loading-panel" role="status">
            <span className="spinner" /> Loading tasks…
          </div>
        ) : filteredTasks.length ? (
          <ul className={styles.rows}>
            {filteredTasks.map((t) => {
              const done = t.status === 'COMPLETED';
              const overdue = Boolean(
                t.due_date && String(t.due_date).slice(0, 10) < today() && !done,
              );
              return (
                <li
                  key={t.id}
                  className={`${styles.row} ${styles.task}`}
                  style={
                    {
                      '--columns': '22px minmax(0, 1fr) 160px',
                      '--columns-phone': '22px minmax(0, 1fr) 132px',
                    } as React.CSSProperties
                  }
                >
                  <span className={styles.tick} data-done={done} aria-hidden="true">
                    {done && <Check size={13} />}
                  </span>
                  <span>
                    <b>{t.title}</b>
                    <small>
                      {sentence(t.category)}
                      {t.due_date && (
                        <span className={overdue ? styles.overdue : ''}>
                          {overdue ? ', was due ' : ', due '}
                          {formatDate(t.due_date)}
                        </span>
                      )}
                    </small>
                  </span>
                  <select
                    aria-label={'Status of ' + t.title}
                    className="input"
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
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.empty}>
            {tasks.length ? 'No tasks match your search.' : 'No tasks yet. Add the first one.'}
          </p>
        )}
        {tasks.length > 0 && !taskLoading && (
          <p className="fx-foot">
            <span>
              {completedCount} of {tasks.length} done
            </span>
            {(overdueCount > 0 || blockedCount > 0) && (
              <span>
                {[
                  overdueCount && overdueCount + ' overdue',
                  blockedCount && blockedCount + ' blocked',
                ]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            )}
          </p>
        )}
      </section>
      <section className="card fx-panel">
        <div className="card-heading">
          <div>
            <h2>Add a task</h2>
          </div>
        </div>
        <ValidatedForm
          className="form-stack"
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            add();
          }}
        >
          <label className="form-field">
            <span>Task</span>
            <input
              className="input"
              placeholder="e.g. Sign the employment contract"
              required
              minLength={2}
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <div className="form-two">
            <label className="form-field">
              <span>Category</span>
              <input
                className="input"
                minLength={2}
                maxLength={80}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
            </label>
            <label className="form-field">
              <span>Due date</span>
              <input
                className="input"
                type="date"
                min={today()}
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </label>
          </div>
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? 'Adding…' : 'Add task'}
          </button>
        </ValidatedForm>
      </section>
    </div>
  );
}

export default Onboarding;
