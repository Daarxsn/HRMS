'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Download, Lock, RefreshCw, Send, Users } from 'lucide-react';
import { assetUrl, formatDate, get, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { isSuperAdminUser } from '@/lib/auth-utils';
import { addMonths, dayCount, monthLine, monthName, type MonthTotals } from '@/lib/months';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { InlineError } from '@/components/ui/InlineError';
import { Modal } from '@/components/ui/Modal';
import { PageTitle } from '@/components/ui/PageTitle';
import { Spinner } from '@/components/ui/Spinner';
import ValidatedForm from '@/components/ui/ValidatedForm';
import { PayslipsCard } from './PayslipsCard';
import styles from './month-end.module.css';

type Person = {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  totals: MonthTotals;
  missing: string[];
  confirmation: 'CONFIRMED' | 'CHANGED' | 'WAITING';
  note: string | null;
};
type MonthState = {
  month: string;
  status: 'OPEN' | 'CLOSED';
  finished: boolean;
  firstMonth: string | null;
  askedAt: string | null;
  closedAt: string | null;
  closedBy: string | null;
  reopened: { at: string; by: string | null; reason: string } | null;
  people: Person[];
  decisions: { kind: 'late' | 'correction' | 'leave'; name: string; date: string }[];
};

const DECISION_LABELS = {
  late: 'Late arrival',
  correction: 'Attendance correction',
  leave: 'Leave',
};
const CONFIRMATIONS = {
  CONFIRMED: { label: 'Confirmed', tone: 'status-success' },
  CHANGED: { label: 'Changed since', tone: 'status-warning' },
  WAITING: { label: 'Not yet', tone: '' },
};
const shortDay = (date: string) => formatDate(date, { day: 'numeric', month: 'short' });

function Confirmation({ value }: { value: Person['confirmation'] }) {
  const { label, tone } = CONFIRMATIONS[value];
  return (
    <span className={`status ${tone}`}>
      <i className="status-dot" aria-hidden="true" />
      {label}
    </span>
  );
}

export default function MonthEndClient() {
  const { user, notify, today } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = today.slice(0, 7);
  const asked = searchParams.get('month') || '';
  const chosen = /^20\d{2}-(0[1-9]|1[0-2])$/.test(asked) && asked <= current ? asked : '';
  const [month, setMonth] = useState(chosen || addMonths(current, -1));
  const [state, setState] = useState<MonthState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'close' | 'reopen' | null>(null);
  const request = useRef(0);
  const superAdmin = isSuperAdminUser(user);

  const load = async (wanted: string) => {
    const id = ++request.current;
    setError('');
    try {
      const next: MonthState = await get(`/months/${wanted}`);
      if (id !== request.current) return;
      // Attendance only began here in the first month, so there is nothing to show before it.
      if (next.firstMonth && wanted < next.firstMonth && next.firstMonth <= current) {
        setMonth(next.firstMonth);
        return;
      }
      setState(next);
    } catch (x: any) {
      if (id === request.current) setError(x.message);
    }
  };
  useEffect(() => {
    setState((shown) => (shown?.month === month ? shown : null));
    void load(month);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const pick = (next: string) => {
    setMonth(next);
    router.replace(`${pathname}?month=${next}`, { scroll: false });
  };
  const first = state?.firstMonth ?? addMonths(current, -12);
  const months: string[] = [];
  for (let m = current; m >= first && months.length < 36; m = addMonths(m, -1)) months.push(m);
  if (!months.includes(month)) months.push(month);

  const ask = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await post(`/months/${month}/ask`);
      notify(
        `${result.asked} ${result.asked === 1 ? 'person was' : 'people were'} asked to check.`,
      );
      await load(month);
    } catch (x: any) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  };

  const name = monthName(month);
  const people = state?.people ?? [];
  const decisions = state?.decisions ?? [];
  const missing = people.reduce((sum, p) => sum + p.missing.length, 0);
  const confirmed = people.filter((p) => p.confirmation === 'CONFIRMED').length;
  const closed = state?.status === 'CLOSED';
  const nextStep = !state
    ? ''
    : closed
      ? `Closed${state.closedBy ? ` by ${state.closedBy}` : ''} on ${formatDate(state.closedAt)}. Attendance and leave for ${name} can no longer be changed.`
      : !state.finished
        ? `${monthName(month, false)} is still running. You can close it from ${shortDay(`${addMonths(month, 1)}-01`)}.`
        : decisions.length
          ? `Decide the ${decisions.length === 1 ? 'request' : `${decisions.length} requests`} below, then close the month.`
          : 'Nothing is waiting for a decision. Closing locks the month and makes the payroll sheet.';

  return (
    <div className="fx-stack">
      <PageTitle
        title="Month-end"
        action={
          <div className="select-wrap">
            <select
              className="input"
              aria-label="Month"
              value={month}
              onChange={(e) => pick(e.target.value)}
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthName(m)}
                </option>
              ))}
            </select>
          </div>
        }
      />
      {error && (
        <div className="admin-page-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="button button-soft button-small"
            onClick={() => void load(month)}
          >
            <RefreshCw size={14} /> Try again
          </button>
        </div>
      )}
      {!state ? (
        !error && (
          <div className="loading-panel" role="status">
            <Spinner />
            <span>Loading {name}…</span>
          </div>
        )
      ) : (
        <>
          <Card className={styles.summary}>
            <div className={styles.lead}>
              <div>
                <h2>
                  {name}
                  <span className={`status ${closed ? 'status-success' : ''}`}>
                    <i className="status-dot" aria-hidden="true" />
                    {closed ? 'Closed' : state.finished ? 'Open' : 'In progress'}
                  </span>
                </h2>
                <p>{nextStep}</p>
                {state.reopened && (
                  <p>
                    Reopened{state.reopened.by ? ` by ${state.reopened.by}` : ''} on{' '}
                    {formatDate(state.reopened.at)}: {state.reopened.reason}
                  </p>
                )}
              </div>
              <div className={styles.actions}>
                {closed ? (
                  <>
                    {superAdmin && (
                      <Button variant="soft" onClick={() => setDialog('reopen')}>
                        Reopen
                      </Button>
                    )}
                    <a
                      className="button button-primary"
                      href={assetUrl(`/months/${month}/payroll.csv`)}
                      download
                    >
                      <Download size={17} /> Download payroll sheet
                    </a>
                  </>
                ) : (
                  state.finished && (
                    <Button
                      icon={Lock}
                      disabled={decisions.length > 0 || !people.length}
                      onClick={() => setDialog('close')}
                    >
                      Close {monthName(month, false)}
                    </Button>
                  )
                )}
              </div>
            </div>
            <dl className={styles.readings}>
              <div>
                <dt>Waiting for a decision</dt>
                <dd>{decisions.length}</dd>
              </div>
              <div>
                <dt>Days without check-out</dt>
                <dd>{missing}</dd>
              </div>
              <div>
                <dt>Confirmed by the person</dt>
                <dd>
                  {confirmed} <small>of {people.length}</small>
                </dd>
              </div>
            </dl>
          </Card>
          {decisions.length > 0 && (
            <Card className="table-card">
              <div className="fx-toolbar">
                <h2 className={styles.cardTitle}>Waiting for a decision</h2>
                <div className="fx-toolbar-end">
                  <Link className="button button-soft button-small" href="/admin/approvals">
                    Open requests
                  </Link>
                </div>
              </div>
              <ul className={styles.waiting}>
                {decisions.map((d, i) => (
                  <li key={`${d.kind}-${d.name}-${d.date}-${i}`}>
                    <b>{d.name}</b>
                    <span>{DECISION_LABELS[d.kind]}</span>
                    <span>{shortDay(d.date)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card className={`table-card ${styles.people}`}>
            <div className="fx-toolbar">
              <h2 className={styles.cardTitle}>People</h2>
              {state.finished &&
                !closed &&
                month === addMonths(current, -1) &&
                confirmed < people.length && (
                  <div className="fx-toolbar-end">
                    {state.askedAt && (
                      <span className="fx-count">Asked on {shortDay(state.askedAt)}</span>
                    )}
                    <Button variant="soft" size="small" icon={Send} loading={busy} onClick={ask}>
                      {state.askedAt ? 'Ask again' : 'Ask everyone to check'}
                    </Button>
                  </div>
                )}
            </div>
            {people.length === 0 ? (
              <EmptyState
                icon={Users}
                title="Nobody worked here in this month"
                body="People appear once they have a joining date on or before the end of the month."
              />
            ) : (
              <>
                <div className="table-scroll">
                  <table aria-label={`Attendance totals for ${name}`} className={styles.numbers}>
                    <thead>
                      <tr>
                        <th scope="col">Name</th>
                        <th scope="col">Working days</th>
                        <th scope="col">Present</th>
                        <th scope="col">Leave</th>
                        <th scope="col">Absent</th>
                        <th scope="col">Late</th>
                        <th scope="col">No check-out</th>
                        <th scope="col">Checked by them</th>
                      </tr>
                    </thead>
                    <tbody>
                      {people.map((p) => (
                        <tr key={p.employeeId}>
                          <td>
                            <b>{p.fullName}</b>
                            <small className="table-subline">
                              {p.employeeCode}
                              {p.note && `. ${p.note}`}
                            </small>
                          </td>
                          <td>{p.totals.workingDays}</td>
                          <td>{p.totals.present}</td>
                          <td>{p.totals.leaveDays}</td>
                          <td>{p.totals.absent}</td>
                          <td>{p.totals.late}</td>
                          <td>
                            {p.missing.length || '0'}
                            {p.missing.length > 0 && (
                              <small className="table-subline">
                                {p.missing.map(shortDay).join(', ')}
                              </small>
                            )}
                          </td>
                          <td>
                            <Confirmation value={p.confirmation} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="fx-rows">
                  {people.map((p) => (
                    <div className="fx-row" key={`row-${p.employeeId}`}>
                      <b>{p.fullName}</b>
                      <Confirmation value={p.confirmation} />
                      <p>
                        {monthLine(p.totals)}.
                        {p.missing.length > 0 &&
                          ` No check-out on ${p.missing.map(shortDay).join(', ')}.`}
                        {p.note && ` ${p.note}.`}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="fx-foot">
                  <span>
                    A day without check-out counts as present.
                    {!closed &&
                      ' To fix one, the person asks for a correction from their Attendance page.'}
                  </span>
                </p>
              </>
            )}
          </Card>
          {superAdmin && <PayslipsCard key={month} month={month} />}
        </>
      )}
      {dialog === 'close' && state && (
        <CloseModal
          month={month}
          missing={missing}
          unconfirmed={people.length - confirmed}
          close={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            notify(`${name} is closed.`);
            void load(month);
          }}
          onChanged={() => void load(month)}
        />
      )}
      {dialog === 'reopen' && (
        <ReopenModal
          month={month}
          close={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            notify(`${name} is open again.`);
            void load(month);
          }}
        />
      )}
    </div>
  );
}

function CloseModal({
  month,
  missing,
  unconfirmed,
  close,
  onDone,
  onChanged,
}: {
  month: string;
  missing: number;
  unconfirmed: number;
  close: () => void;
  onDone: () => void;
  onChanged: () => void;
}) {
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post(`/months/${month}/close`, { acceptMissing: accept });
      onDone();
    } catch (x: any) {
      setError(x.message);
      onChanged();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Close ${monthName(month)}?`}
      subtitle="Attendance, leave and holidays in that month can no longer be changed. Only a Super Admin can reopen it."
      close={close}
    >
      <ValidatedForm className="form-stack" onSubmit={submit}>
        {error && <InlineError>{error}</InlineError>}
        {unconfirmed > 0 && (
          <p className={styles.note}>
            {unconfirmed === 1 ? '1 person has' : `${unconfirmed} people have`} not confirmed their
            month. The payroll sheet says so beside their name.
          </p>
        )}
        {missing > 0 && (
          <label className="checkbox-line">
            <input
              type="checkbox"
              checked={accept}
              onChange={(e) => setAccept(e.target.checked)}
              required
            />
            <span>Count the {dayCount(missing)} without check-out as worked</span>
          </label>
        )}
        <div className="form-modal-actions">
          <Button variant="soft" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} icon={Lock} disabled={missing > 0 && !accept}>
            Close month
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}

function ReopenModal({
  month,
  close,
  onDone,
}: {
  month: string;
  close: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post(`/months/${month}/reopen`, { reason });
      onDone();
    } catch (x: any) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Reopen ${monthName(month)}?`}
      subtitle="Its attendance and leave can be changed again, and the payroll sheet is thrown away until you close it again. All administrators are told."
      close={close}
    >
      <ValidatedForm className="form-stack" onSubmit={submit}>
        {error && <InlineError>{error}</InlineError>}
        <label className="form-field">
          <span>Reason</span>
          <textarea
            aria-label="Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="For example: a correction was missed for one person."
            minLength={8}
            maxLength={1000}
            required
          />
        </label>
        <div className="form-modal-actions">
          <Button variant="soft" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Reopen month
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}
