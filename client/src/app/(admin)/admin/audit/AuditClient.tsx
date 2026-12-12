'use client';

import React, { useState, useEffect, useRef } from 'react';
import { RefreshCw, CircleAlert, ShieldCheck, Search, ChevronDown, FileClock } from 'lucide-react';
import { get, formatDate, formatTime, initials } from '@/lib/api';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Spinner } from '@/components/ui/Spinner';
import styles from './audit.module.css';

export default function AuditClient() {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [eventFilter, setEventFilter] = useState('ALL');
  const auditRequest = useRef(0);
  const auditLoaded = useRef(false);

  const load = async () => {
    const requestId = ++auditRequest.current;
    if (!auditLoaded.current) setLoading(true);
    setError('');
    setLoadFailed(false);
    try {
      const r = await get('/admin/audit');
      if (requestId !== auditRequest.current) return;
      setLogs(Array.isArray(r.logs) ? r.logs : []);
      auditLoaded.current = true;
    } catch (e: any) {
      if (requestId === auditRequest.current) {
        setError(e.message || 'The audit trail could not be loaded.');
        setLoadFailed(true);
      }
    } finally {
      if (requestId === auditRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    return () => {
      auditRequest.current += 1;
    };
  }, []);

  const events = [...new Set(logs.map((l) => l.action).filter(Boolean))];
  const visible = logs.filter((row) => {
    const q = (search || '').toLowerCase();
    const hay = (
      (row.action || '') +
      ' ' +
      (row.actor_name || '') +
      ' ' +
      (row.employee_code || '') +
      ' ' +
      (row.entity_type || '') +
      ' ' +
      JSON.stringify(row.details || {})
    ).toLowerCase();
    return (eventFilter === 'ALL' || row.action === eventFilter) && hay.includes(q);
  });

  return (
    <div className={styles.auditPage}>
      <PageTitle
        eyebrow="A CLEAR ACCOUNT OF CHANGES"
        title="Audit trail"
        description="A searchable, append-only account of important workspace changes."
        action={
          <button
            type="button"
            className="button button-soft"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={15} />
            {loading ? ' Refreshing…' : ' Refresh'}
          </button>
        }
      />
      {error && (
        <div className="admin-page-error" role="alert">
          <CircleAlert size={16} />
          <span>{error}</span>
          <button
            type="button"
            className="button button-soft button-small"
            onClick={() => void load()}
            disabled={loading}
          >
            Retry audit trail
          </button>
        </div>
      )}
      <div className={`${styles.banner} audit-banner`}>
        <div className="audit-banner-icon">
          <ShieldCheck size={19} />
        </div>
        <div>
          <b>Trust, with a record.</b>
          <p>
            Sign-ins, approvals, attendance and settings changes are recorded. Private attachment
            contents and exact locations are not copied into this log.
          </p>
        </div>
        <span>
          {visible.length} of {logs.length} events
        </span>
      </div>
      <Card className={`${styles.tableCard} audit-table-card`}>
        <div className="table-toolbar audit-toolbar">
          <div className="search-box">
            <Search size={15} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search person, event or detail…"
              aria-label="Search audit trail"
            />
          </div>
          <div className="toolbar-right">
            <div className="select-wrap select-small">
              <select
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                aria-label="Filter audit logs by event type"
              >
                <option value="ALL">All events</option>
                {events.map((event) => (
                  <option value={event} key={event}>
                    {String(event).replaceAll('_', ' ')}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} />
            </div>
            <span className="audit-retention">
              <FileClock size={14} /> Append-only
            </span>
          </div>
        </div>
        <div className="table-scroll">
          <table aria-label="System audit logs">
            <thead>
              <tr>
                <th scope="col">EVENT</th>
                <th scope="col">WHO</th>
                <th scope="col">WHAT CHANGED</th>
                <th scope="col">NETWORK</th>
                <th scope="col">WHEN</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="table-message">
                    <Spinner />
                  </td>
                </tr>
              ) : loadFailed ? (
                <tr>
                  <td colSpan={5}>
                    <div className="admin-empty-recovery">
                      <CircleAlert size={18} />
                      <b>Audit trail unavailable</b>
                      <span>
                        We could not verify the latest recorded events. Refresh to try again.
                      </span>
                    </div>
                  </td>
                </tr>
              ) : visible.length ? (
                visible.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <span className="audit-event">
                        <i />
                        {String(row.action || 'event')
                          .replaceAll('_', ' ')
                          .toLowerCase()}
                      </span>
                      <small className="table-subline">{row.entity_type}</small>
                    </td>
                    <td>
                      <div className="person-cell">
                        <span className="avatar avatar-table avatar-audit">
                          {initials(row.actor_name || 'System')}
                        </span>
                        <span>
                          <b>{row.actor_name || 'System'}</b>
                          <small>{row.employee_code || 'Automated'}</small>
                        </span>
                      </div>
                    </td>
                    <td className="audit-details">
                      {row.details && Object.keys(row.details).length
                        ? Object.entries(row.details)
                            .map(
                              ([key, value]) =>
                                String(key).replaceAll('_', ' ') +
                                ': ' +
                                (typeof value === 'object' ? JSON.stringify(value) : String(value)),
                            )
                            .join(' · ')
                        : row.entity_id || '—'}
                    </td>
                    <td className="audit-ip">{row.ip_address || '—'}</td>
                    <td>
                      <b>
                        {formatDate(String(row.created_at).slice(0, 10), {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </b>
                      <small className="table-subline">{formatTime(row.created_at)}</small>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5}>
                    <div className="table-message">No audit events match this view.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
