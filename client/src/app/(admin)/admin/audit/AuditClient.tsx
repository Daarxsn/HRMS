'use client';

import React, { Fragment, useState, useEffect, useRef } from 'react';
import { RefreshCw, CircleAlert, Search, ChevronDown } from 'lucide-react';
import { get, formatDate, formatTime, indiaDay } from '@/lib/api';
import { recordedChanges } from '@/lib/rule-changes';
import { days } from '@/lib/rule-words';
import { eventLabel, readableIp, sentence } from '@/lib/words';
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
            className="refresh-button button button-soft"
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
                  {eventLabel(event)}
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
                visible.map((row, i) => (
                  <Fragment key={row.id}>
                    {startsDay(visible, i) && (
                      <tr className={styles.day}>
                        <th colSpan={4} scope="colgroup">
                          {dayName(row)}
                        </th>
                      </tr>
                    )}
                    <tr>
                      <td className={styles.when}>{formatTime(row.created_at)}</td>
                      <td>
                        <b>{row.actor_name || 'System'}</b>
                        <small className="table-subline">{row.employee_code || 'Automatic'}</small>
                      </td>
                      <td>
                        <b>{eventLabel(row.action)}</b>
                        <Details row={row} />
                      </td>
                      <td className={styles.network}>{network(row)}</td>
                    </tr>
                  </Fragment>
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
            visible.map((row, i) => (
              <Fragment key={'mobile-' + row.id}>
                {startsDay(visible, i) && <h2 className={styles.dayTitle}>{dayName(row)}</h2>}
                <div className="fx-row">
                  <b>{eventLabel(row.action)}</b>
                  <small className={styles.count}>{formatTime(row.created_at)}</small>
                  <p>{row.actor_name || 'System'}</p>
                  <div className={styles.wide}>
                    <Details row={row} />
                  </div>
                </div>
              </Fragment>
            ))
          ) : (
            <p className="table-message">No audit events match this view.</p>
          )}
        </div>
      </Card>
    </div>
  );
}

const dayOf = (row: any) => indiaDay(String(row.created_at));
const startsDay = (rows: any[], i: number) => i === 0 || dayOf(rows[i]) !== dayOf(rows[i - 1]);
const dayName = (row: any) =>
  formatDate(dayOf(row), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
/** A confidential report never records where it came from. */
const network = (row: any) =>
  row.ip_address === 'REDACTED' ? 'Not recorded' : readableIp(row.ip_address) || '—';

const FACT_NAMES: Record<string, string> = {
  rememberMe: 'Stay signed in',
  distance_m: 'Metres from the office',
  is_anonymous: 'Anonymous',
  reference_code: 'Reference',
  recipientCount: 'People told',
  el_opening_balance: 'Opening earned leave',
  recounted: 'Leave counted again',
};

/** What was it, then when, then the rest: the store keeps these in no particular order. */
const FACT_ORDER = [
  'title',
  'type',
  'category',
  'status',
  'decision',
  'date',
  'from',
  'to',
  'days',
];
const factRank = (key: string) => FACT_ORDER.indexOf(key) + 1 || FACT_ORDER.length + 1;

/** Leave that counts differently since a change of the rules. */
const recountedLeave = (
  list: { name: string; start: string; end: string; before: number; after: number }[],
) =>
  list.map(
    (r) =>
      `${r.name}, ${formatDate(r.start)}${r.end === r.start ? '' : ` to ${formatDate(r.end)}`}: ${days(r.before)} becomes ${days(r.after)}`,
  );

/** One recorded value in words. The full record keeps lists and nested values as they were stored. */
const factValue = (value: unknown): string => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (Array.isArray(value) && value.every((part) => typeof part !== 'object'))
    return value
      .map((part) => sentence(String(part).replace(/([a-z])([A-Z])/g, '$1_$2')))
      .join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return formatDate(text);
  if (/^[A-Z]{5,}$|^[A-Z]+(_[A-Z]+)+$/.test(text)) return sentence(text);
  return text;
};

/** Nothing to tell: no value, an empty list, or a count of none. */
const isBlank = (value: unknown) =>
  value === null ||
  value === undefined ||
  value === '' ||
  value === 0 ||
  (typeof value === 'object' && Object.keys(value as object).length === 0);

/** The recorded facts in words. Long ones, and record ids, open on request so nothing is left out. */
function Details({ row }: { row: any }) {
  const recorded = Object.entries(row.details || {}).sort(([a], [b]) => factRank(a) - factRank(b));
  const name = (key: string) =>
    FACT_NAMES[key] || sentence(key.replace(/([a-z])([A-Z])/g, '$1_$2'));
  const said = (key: string, value: unknown) =>
    key === 'changes' && row.entity_type === 'company_rules'
      ? recordedChanges(value as any).join('. ')
      : key === 'recounted'
        ? recountedLeave(value as any).join('. ')
        : factValue(value);
  const facts = recorded.map(([key, value]): [string, string] => [name(key), said(key, value)]);
  if (row.entity_id) facts.push([`${sentence(row.entity_type || 'record')} id`, row.entity_id]);
  if (!facts.length) return null;
  const readable = recorded
    .filter(([key, value]) => !isBlank(value) && !/id$/i.test(key))
    .map(([key, value]): [string, string] => [name(key), said(key, value)])
    .filter(([, value]) => value.length <= 60);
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
