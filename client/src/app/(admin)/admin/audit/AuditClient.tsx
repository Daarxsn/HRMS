'use client';

import React, { useState, useEffect, useRef } from 'react';
import { RefreshCw, CircleAlert, Search, ChevronDown } from 'lucide-react';
import { get, formatDate, formatTime, indiaDay } from '@/lib/api';
import { readableIp, sentence } from '@/lib/words';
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
        title="Audit trail"
        description="Every sign-in, decision and settings change, newest first."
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
      <Card className={`${styles.tableCard} audit-table-card`}>
        <div className="fx-toolbar">
          <div className="search-box">
            <Search size={16} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search person, event or detail"
              aria-label="Search audit trail"
            />
          </div>
          <div className="select-wrap">
            <select
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value)}
              aria-label="Filter audit logs by event type"
            >
              <option value="ALL">All events</option>
              {events.map((event) => (
                <option value={event} key={event}>
                  {eventName(event)}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </div>
          <span className={`fx-toolbar-end ${styles.count}`}>
            {visible.length === logs.length
              ? `${logs.length} events`
              : `${visible.length} of ${logs.length} events`}
          </span>
        </div>
        <div className="table-scroll">
          <table aria-label="System audit logs" className={styles.table}>
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Who</th>
                <th scope="col">What happened</th>
                <th scope="col">Network</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={4} className="table-message">
                    <Spinner />
                  </td>
                </tr>
              ) : loadFailed ? (
                <tr>
                  <td colSpan={4}>
                    <Unavailable />
                  </td>
                </tr>
              ) : visible.length ? (
                visible.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {shortDay(row)}
                      <small className="table-subline">{formatTime(row.created_at)}</small>
                    </td>
                    <td>
                      <b>{row.actor_name || 'System'}</b>
                      <small className="table-subline">{row.employee_code || 'Automatic'}</small>
                    </td>
                    <td>
                      <b>{eventName(row.action)}</b>
                      <Details row={row} />
                    </td>
                    <td className={styles.network}>{readableIp(row.ip_address) || '—'}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4}>
                    <div className="table-message">No audit events match this view.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="fx-rows">
          {loading ? (
            <div className="loading-panel">
              <Spinner />
            </div>
          ) : loadFailed ? (
            <Unavailable />
          ) : visible.length ? (
            visible.map((row) => (
              <div className="fx-row" key={'mobile-' + row.id}>
                <b>{eventName(row.action)}</b>
                <small className={styles.count}>{formatTime(row.created_at)}</small>
                <p>
                  {row.actor_name || 'System'}, {shortDay(row)}
                </p>
                <div className={styles.wide}>
                  <Details row={row} />
                </div>
              </div>
            ))
          ) : (
            <p className="table-message">No audit events match this view.</p>
          )}
        </div>
      </Card>
    </div>
  );
}

const eventName = (action: unknown) => sentence(String(action || 'event').replace(/^AUTH_/, ''));
const shortDay = (row: any) =>
  formatDate(indiaDay(String(row.created_at)), { day: 'numeric', month: 'short' });

/** The recorded facts in words. Long ones, and record ids, open on request so nothing is left out. */
function Details({ row }: { row: any }) {
  const facts = Object.entries(row.details || {}).map(([key, value]): [string, string] => [
    sentence(key.replace(/([a-z])([A-Z])/g, '$1_$2')),
    typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '—'),
  ]);
  if (row.entity_id) facts.push([`${sentence(row.entity_type || 'record')} id`, row.entity_id]);
  if (!facts.length) return null;
  const readable = facts.filter(([key, value]) => !/ id$/i.test(key) && value.length <= 60);
  return (
    <details className={styles.details}>
      <summary>
        {readable.length
          ? readable.map(([key, value]) => `${key}: ${value}`).join(', ')
          : 'Show details'}
      </summary>
      <dl>
        {facts.map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function Unavailable() {
  return (
    <div className="admin-empty-recovery">
      <CircleAlert size={18} />
      <b>Audit trail unavailable</b>
      <span>We could not verify the latest recorded events. Refresh to try again.</span>
    </div>
  );
}
