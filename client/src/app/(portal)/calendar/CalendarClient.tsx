'use client';

import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Pencil,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
  X,
  CalendarDays,
} from 'lucide-react';
import { del, formatDate, get, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { isAdminUser } from '@/lib/auth-utils';
import { daysOffList, daysWords, listOf } from '@/lib/rule-words';
import { isDayOff, rulesOn } from '@/lib/rules';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { InlineError } from '@/components/ui/InlineError';
import { Modal } from '@/components/ui/Modal';
import { PageTitle } from '@/components/ui/PageTitle';
import { Spinner } from '@/components/ui/Spinner';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './calendar.module.css';

export default function CalendarClient() {
  const { user, notify, today, rules } = useApp();
  const canEdit = isAdminUser(user);
  const [month, setMonth] = useState(() => {
    const p = today.split('-').map(Number);
    return new Date(p[0], p[1] - 1, 1);
  });
  const [holidays, setHolidays] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [editingHoliday, setEditingHoliday] = useState<any>(null);
  const [deletingHoliday, setDeletingHoliday] = useState<any>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(false);
  const year = month.getFullYear();
  const monthNo = month.getMonth();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    get('/calendar?year=' + year)
      .then((r) => {
        if (active) setHolidays(Array.isArray(r.holidays) ? r.holidays : []);
      })
      .catch((e) => {
        if (active) setError(e.message || 'The holiday calendar could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [year, reloadKey]);

  const firstDay = new Date(year, monthNo, 1).getDay();
  const days = new Date(year, monthNo + 1, 0).getDate();
  const total = Math.ceil((firstDay + days) / 7) * 7;
  const holidayMap = new Map(holidays.map((h) => [h.date, h]));
  const yearHolidays = holidays.filter((h) => String(h.date).startsWith(String(year)));
  const upcoming = yearHolidays.filter((h) => h.date >= today);
  const past = yearHolidays.filter((h) => h.date < today);
  const nextHoliday = upcoming[0];
  const prev = () => setMonth(new Date(year, monthNo - 1, 1));
  const next = () => setMonth(new Date(year, monthNo + 1, 1));
  const retry = () => setReloadKey((v) => v + 1);
  const rows = Array.from({ length: total }, (_, i) => {
    const day = i - firstDay + 1;
    if (day < 1 || day > days) return null;
    const key =
      String(year) +
      '-' +
      String(monthNo + 1).padStart(2, '0') +
      '-' +
      String(day).padStart(2, '0');
    return {
      day,
      key,
      holiday: holidayMap.get(key),
      isToday: key === today,
      isOff: isDayOff(rules.book, key),
    };
  });

  // The rules of the month on show, which may not be today's.
  const monthRules = rulesOn(rules.book, `${year}-${String(monthNo + 1).padStart(2, '0')}-01`);
  const working = daysWords(monthRules);
  const workingWords =
    working === 'Every day'
      ? 'Every day is a working day.'
      : `${working}${working.includes(', and ') ? ',' : ''} are working days.`;
  const off = listOf([...daysOffList(monthRules), 'fixed holidays']);
  const offWords = off[0].toUpperCase() + off.slice(1);

  const holidayRow = (h: any) => (
    <li
      key={h.date}
      className={[
        h.kind === 'FLOATING' ? styles.floating : styles.fixed,
        h.date < today ? styles.past : '',
      ].join(' ')}
    >
      <time dateTime={h.date}>
        <b>{formatDate(h.date, { day: 'numeric' })}</b>
        <small>{formatDate(h.date, { month: 'short' })}</small>
      </time>
      <div>
        <b>{h.name}</b>
        <small>
          {formatDate(h.date, { weekday: 'long' })},{' '}
          {h.kind === 'FLOATING' ? 'floating' : h.isPolicy ? 'national holiday' : 'fixed'}
        </small>
      </div>
      {h.date === nextHoliday?.date && <span className={styles.next}>Next</span>}
      {canEdit && !h.isPolicy && (
        <div className={styles.rowActions}>
          <button
            className="icon-button"
            type="button"
            title={'Edit ' + h.name}
            aria-label={'Edit ' + h.name}
            onClick={() => setEditingHoliday(h)}
          >
            <Pencil size={16} />
          </button>
          <button
            className="icon-button"
            type="button"
            title={'Remove ' + h.name}
            aria-label={'Remove ' + h.name}
            onClick={() => setDeletingHoliday(h)}
          >
            <Trash2 size={16} />
          </button>
        </div>
      )}
    </li>
  );

  const handleDeleteHoliday = async () => {
    if (!deletingHoliday) return;
    setDeleteBusy(true);
    try {
      await del('/calendar/' + deletingHoliday.date);
      notify(deletingHoliday.name + ' was removed from the calendar.');
      setDeletingHoliday(null);
      retry();
    } catch (e) {
      throw e;
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="fx-stack">
      <PageTitle
        title="Holiday calendar"
        description="National holidays and company observances."
        action={
          canEdit ? (
            <Button variant="soft" icon={Plus} onClick={() => setAddOpen(true)}>
              Add holiday
            </Button>
          ) : null
        }
      />
      {error && (
        <div className="calendar-load-error" role="alert">
          <CircleAlert size={16} />
          <span>
            <b>We couldn’t refresh the holiday calendar.</b> {error}
          </span>
          <Button variant="soft" size="small" icon={RefreshCw} onClick={retry} disabled={loading}>
            Retry calendar
          </Button>
        </div>
      )}
      {created && (
        <div className="inline-alert alert-success" role="status" aria-live="polite">
          <CircleCheck size={16} /> Holiday updated in the company calendar.
          <button
            type="button"
            className="icon-button"
            onClick={() => setCreated(false)}
            aria-label="Dismiss confirmation"
          >
            <X size={15} />
          </button>
        </div>
      )}

      <div className="fx-split">
        <Card className={styles.month} aria-busy={loading}>
          <div className={styles.head}>
            <h2>
              {new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(month)}
            </h2>
            {loading && (
              <span className={styles.updating} role="status">
                <Spinner /> Updating…
              </span>
            )}
            <div>
              <button
                className="icon-button"
                type="button"
                onClick={prev}
                aria-label="Previous month"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                className="button button-soft button-small"
                type="button"
                onClick={() =>
                  setMonth(new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, 1))
                }
                aria-label="Today - Go to current month"
              >
                Today
              </button>
              <button className="icon-button" type="button" onClick={next} aria-label="Next month">
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
          <div className={styles.weekdays} aria-hidden="true">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className={styles.days}>
            {rows.map((cell, i) =>
              cell ? (
                <div
                  key={cell.key}
                  className={[
                    styles.day,
                    'calendar-day',
                    cell.isToday && `${styles.today} calendar-today`,
                    cell.isOff && styles.off,
                    cell.holiday &&
                      (cell.holiday.kind === 'FIXED' ? styles.fixed : styles.floating),
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <b>{cell.day}</b>
                  {cell.holiday && <small title={cell.holiday.name}>{cell.holiday.name}</small>}
                </div>
              ) : (
                <div
                  className={`${styles.day} calendar-day calendar-day-empty`}
                  aria-hidden="true"
                  key={'empty-' + i}
                />
              ),
            )}
          </div>
          <p className={styles.legend}>
            <span>
              <i className={styles.fixed} /> Fixed holiday
            </span>
            <span>
              <i className={styles.floating} /> Floating holiday
            </span>
            <span>
              {workingWords} {offWords} are not taken from your leave balance. A floating holiday is
              a working day unless you take leave for it.
            </span>
          </p>
        </Card>
        <Card className={styles.list} aria-busy={loading}>
          <div className={styles.head}>
            <h2>Holidays in {year}</h2>
            {yearHolidays.length > 0 && <span className="fx-count">{yearHolidays.length}</span>}
          </div>
          {loading ? (
            <div className="loading-panel" role="status">
              <Spinner /> Loading holidays…
            </div>
          ) : yearHolidays.length ? (
            <>
              {upcoming.length > 0 && <ul>{upcoming.map(holidayRow)}</ul>}
              {past.length > 0 && (
                <details className={styles.earlier} open={!upcoming.length}>
                  <summary>
                    <ChevronRight size={16} aria-hidden="true" />
                    {past.length} earlier{' '}
                    {year === Number(today.slice(0, 4)) ? 'this year' : `in ${year}`}
                  </summary>
                  <ul>{past.map(holidayRow)}</ul>
                </details>
              )}
            </>
          ) : error ? (
            <div className="calendar-empty-error">
              <EmptyState
                icon={CircleAlert}
                title="Holiday data is unavailable."
                body="Try loading the calendar again. No changes have been made to your leave balance."
                action={
                  <Button variant="soft" size="small" icon={RefreshCw} onClick={retry}>
                    Retry calendar
                  </Button>
                }
              />
            </div>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="No holidays found"
              body="Company holidays will show here once they’re added."
            />
          )}
        </Card>
      </div>
      {addOpen && (
        <HolidayModal
          close={() => setAddOpen(false)}
          onDone={(msg) => {
            setAddOpen(false);
            setCreated(true);
            notify(msg);
            retry();
          }}
        />
      )}
      {editingHoliday && (
        <HolidayModal
          holiday={editingHoliday}
          close={() => setEditingHoliday(null)}
          onDone={(msg) => {
            setEditingHoliday(null);
            notify(msg);
            retry();
          }}
        />
      )}
      {deletingHoliday && (
        <DeleteHolidayModal
          holiday={deletingHoliday}
          close={() => setDeletingHoliday(null)}
          onConfirm={handleDeleteHoliday}
          busy={deleteBusy}
        />
      )}
    </div>
  );
}

function HolidayModal({
  holiday,
  close,
  onDone,
}: {
  holiday?: any;
  close: () => void;
  onDone: (msg: string) => void;
}) {
  const isEditing = Boolean(holiday);
  const [date, setDate] = useState(holiday?.date || '');
  const [name, setName] = useState(holiday?.name || '');
  const [kind, setKind] = useState(holiday?.kind || 'FLOATING');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/calendar', { date, name, kind });
      onDone(isEditing ? name + ' was updated.' : name + ' was added to the company calendar.');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={isEditing ? 'Edit company holiday' : 'Add a company holiday'}
      subtitle={
        isEditing
          ? 'Update observance name or classification.'
          : kind === 'FIXED'
            ? 'A day off for everyone. It is not taken from anyone’s leave balance.'
            : 'Still a working day. People who observe it can use a floating leave day.'
      }
      close={close}
    >
      <ValidatedForm className="form-stack" onSubmit={submit}>
        {error && <InlineError>{error}</InlineError>}
        <label className="form-field">
          <span>Date</span>
          <input
            aria-label="Date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            disabled={isEditing}
            required
          />
        </label>
        <label className="form-field">
          <span>Holiday name</span>
          <input
            aria-label="Holiday name"
            value={name}
            minLength={2}
            maxLength={160}
            onChange={(e) => setName(e.target.value)}
            placeholder="For example: Diwali"
            required
          />
        </label>
        <label className="form-field">
          <span>Holiday type</span>
          <div className="select-wrap">
            <select
              aria-label="Holiday type"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="FLOATING">Floating (festival or observance)</option>
              <option value="FIXED">Fixed company holiday</option>
            </select>
            <ChevronDown size={15} />
          </div>
        </label>
        <div className="form-modal-actions">
          <Button variant="soft" type="button" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {isEditing ? 'Save changes' : 'Add holiday'}
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}

function DeleteHolidayModal({
  holiday,
  close,
  onConfirm,
  busy,
}: {
  holiday: any;
  close: () => void;
  onConfirm: () => Promise<void>;
  busy: boolean;
}) {
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await onConfirm();
    } catch (err: any) {
      setError(err.message);
    }
  };
  return (
    <Modal title="Remove company holiday" close={close}>
      <ValidatedForm className="form-stack" onSubmit={submit}>
        {error && <InlineError>{error}</InlineError>}
        <div className="inline-alert alert-warning" role="alert">
          <CircleAlert size={18} />
          <span>
            Remove <b>{holiday.name}</b> ({formatDate(holiday.date)})?{' '}
            {holiday.kind === 'FIXED'
              ? 'It will count as a working day for leave again.'
              : 'It will no longer be shown as a holiday.'}
          </span>
        </div>
        <div className="form-modal-actions">
          <Button variant="soft" type="button" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" className="button-danger" loading={busy}>
            Remove holiday
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}
