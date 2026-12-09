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
  ShieldCheck,
  Sun,
  Trash2,
  X,
  CalendarDays,
} from 'lucide-react';
import { del, formatDate, get, post } from '@/lib/api';
import { useApp, today } from '@/lib/app-context';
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
  const { user, notify } = useApp();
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
      isSunday: new Date(year, monthNo, day).getDay() === 0,
    };
  });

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
    <>
      <PageTitle
        eyebrow="PLAN AHEAD, LEAVE SPACE"
        title="Holiday calendar"
        description="National holidays and company observances for your year."
        action={
          user.role === 'ADMIN' ? (
            <Button variant="soft" icon={Plus} onClick={() => setAddOpen(true)}>
              Add holiday
            </Button>
          ) : null
        }
      />
      {error && (
        <div className="calendar-load-error" role="alert">
          <span className="calendar-load-error-icon">
            <CircleAlert size={17} />
          </span>
          <div>
            <b>We couldn’t refresh the holiday calendar.</b>
            <p>{error}</p>
            <Button variant="soft" size="small" icon={RefreshCw} onClick={retry} disabled={loading}>
              Retry calendar
            </Button>
          </div>
        </div>
      )}
      {created && (
        <div
          className="inline-alert alert-success calendar-created-message"
          role="status"
          aria-live="polite"
        >
          <CircleCheck size={16} /> Holiday updated in the company calendar.
          <button type="button" onClick={() => setCreated(false)} aria-label="Dismiss confirmation">
            <X size={15} />
          </button>
        </div>
      )}

      <div className={`${styles.mainStage} calendar-main-stage`}>
        <Card className="calendar-card" aria-busy={loading}>
          <div className="calendar-toolbar">
            <div>
              <div className="calendar-eyebrow">FALCHION XENIAA · PUNE</div>
              <h2>
                {new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(month)}
              </h2>
              {loading && (
                <span className="calendar-refreshing" role="status">
                  <Spinner /> Updating calendar…
                </span>
              )}
            </div>
            <div className="calendar-controls">
              <button
                className="icon-button"
                type="button"
                onClick={prev}
                aria-label="Previous month"
              >
                <ChevronLeft size={19} />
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
                <ChevronRight size={19} />
              </button>
            </div>
          </div>
          <div className="calendar-weekdays" aria-hidden="true">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div
            className="calendar-grid"
            aria-label={new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(
              month,
            )}
          >
            {rows.map((cell, i) =>
              cell ? (
                <div
                  key={cell.key}
                  className={
                    'calendar-day' +
                    (cell.isToday ? ' calendar-today' : '') +
                    (cell.holiday ? ' calendar-holiday' : '') +
                    (cell.holiday?.kind === 'FIXED' ? ' calendar-holiday-fixed' : '') +
                    (cell.holiday?.kind === 'FLOATING' ? ' calendar-holiday-floating' : '') +
                    (cell.isSunday ? ' calendar-sunday' : '')
                  }
                >
                  <b>{cell.day}</b>
                  {cell.holiday && <small title={cell.holiday.name}>{cell.holiday.name}</small>}
                </div>
              ) : (
                <div
                  className="calendar-day calendar-day-empty"
                  aria-hidden="true"
                  key={'empty-' + i}
                />
              ),
            )}
          </div>
          <div className="calendar-legend">
            <span>
              <i className="legend-dot legend-fixed" /> Fixed
            </span>
            <span>
              <i className="legend-dot legend-floating" /> Floating
            </span>
            <span>
              <i className="legend-dot legend-done" /> Today
            </span>
            <span>Working days: Monday – Saturday</span>
          </div>
        </Card>
      </div>
      <section className={`${styles.holidaySection} holiday-section`}>
        <div className="section-head holiday-section-head">
          <div>
            <h2>Holidays in {year}</h2>
            <p>One clean view of national and company observances.</p>
          </div>
          <div className="holiday-section-meta">
            <span className="holiday-count">{yearHolidays.length}</span>
            <span>
              {loading
                ? 'Updating calendar…'
                : error
                  ? 'Last available data'
                  : 'Updated for this year'}
            </span>
          </div>
        </div>
        <Card className="holidays-card holidays-card-wide" aria-busy={loading}>
          {loading ? (
            <div className="table-message calendar-list-loading" role="status">
              <Spinner /> Loading annual holidays…
            </div>
          ) : yearHolidays.length ? (
            <div className="holiday-grid">
              {yearHolidays.map((h) => (
                <div
                  className={
                    'holiday-row holiday-row-' + (h.kind === 'FLOATING' ? 'floating' : 'fixed')
                  }
                  key={h.date}
                >
                  <div className="holiday-date">
                    <b>{formatDate(h.date, { day: '2-digit' })}</b>
                    <small>{formatDate(h.date, { month: 'short' }).toUpperCase()}</small>
                  </div>
                  <div className="holiday-row-copy">
                    <b>{h.name}</b>
                    <small>
                      {formatDate(h.date, { weekday: 'long' })} ·{' '}
                      {h.kind === 'FLOATING' ? 'Floating' : 'Fixed'}
                      {h.isPolicy ? ' · Statutory national holiday' : ''}
                    </small>
                  </div>
                  {user.role === 'ADMIN' && !h.isPolicy ? (
                    <div className={`${styles.rowActions} holiday-row-actions`}>
                      <button
                        className="icon-button"
                        type="button"
                        title={'Edit ' + h.name}
                        aria-label={'Edit ' + h.name}
                        onClick={() => setEditingHoliday(h)}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        className={`${styles.deleteButton} icon-button`}
                        type="button"
                        title={'Remove ' + h.name}
                        aria-label={'Remove ' + h.name}
                        onClick={() => setDeletingHoliday(h)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ) : (
                    <span
                      className="holiday-pin"
                      title={h.isPolicy ? 'Statutory national holiday' : 'Company observance'}
                    >
                      <Sun size={16} />
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="calendar-empty-error">
              <CircleAlert size={18} />
              <b>Holiday data is unavailable.</b>
              <p>
                Try loading the calendar again. No changes have been made to your leave balance.
              </p>
              <Button variant="soft" size="small" icon={RefreshCw} onClick={retry}>
                Retry calendar
              </Button>
            </div>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="No holidays found"
              body="Company holidays will show here once they’re added."
            />
          )}
        </Card>
        <div className="calendar-note calendar-note-wide">
          <span>
            <ShieldCheck size={17} />
          </span>
          <div>
            <b>How leave days are counted</b>
            <p>
              Sundays and holidays are excluded from leave balance calculations. Saturday is a
              working day.
            </p>
          </div>
        </div>
      </section>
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
    </>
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
          : 'This date will be excluded from working-day leave calculations.'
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
              <option value="FLOATING">Floating festival / observance · yellow</option>
              <option value="FIXED">Fixed company holiday · red</option>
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
    <Modal
      title="Remove company holiday"
      subtitle="Remove this observance from the company calendar."
      close={close}
    >
      <ValidatedForm className="form-stack" onSubmit={submit}>
        {error && <InlineError>{error}</InlineError>}
        <div className={`${styles.deleteAlert} inline-alert alert-warning`} role="alert">
          <CircleAlert size={18} className={styles.deleteAlertIcon} />
          <div>
            <strong>Confirm removal:</strong>
            <p className={styles.deleteAlertCopy}>
              Are you sure you want to remove <b>{holiday.name}</b> ({holiday.date})? This date will
              become a regular working day for leave calculations.
            </p>
          </div>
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

const AddHolidayModal = HolidayModal;
