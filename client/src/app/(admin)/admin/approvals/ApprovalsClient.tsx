'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  RefreshCw,
  CircleAlert,
  Search,
  CheckCheck,
  Paperclip,
  Check,
  Users,
  X,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { instantAt } from '@/lib/zone';
import {
  get,
  post,
  formatDate,
  formatTime,
  initials,
  toInstant,
  toTimeInputValue,
} from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState } from '@/components/ui/EmptyState';
import { InlineError } from '@/components/ui/InlineError';
import { withMotion } from '@/lib/motion';
import { PHONE, useIsPhone } from '@/lib/phone';
import { Modal } from '@/components/ui/Modal';
import { LateDecisionModal } from '@/components/hr/LateDecisionModal';
import { lateDecisionLabels } from '@/lib/attendance-day';
import { DecidedList } from './DecidedList';
import { requestDates, requestLabel } from './request-words';
import styles from './approvals.module.css';

const TYPES = [
  ['all', 'All'],
  ['leave', 'Leave'],
  ['wfh', 'Work from home'],
  ['correction', 'Corrections'],
  ['flex', 'Flexible start'],
  ['late', 'Late arrival'],
] as const;

/** Others in this queue whose leave overlaps, so two people are not let go by accident. */
const sameDays = (item: any, items: any[]): string[] =>
  item.type !== 'leave' || !item.date
    ? []
    : [
        ...new Set<string>(
          items
            .filter(
              (other) =>
                other.type === 'leave' &&
                other.date &&
                other.employee_code !== item.employee_code &&
                other.date <= (item.end_date || item.date) &&
                (other.end_date || other.date) >= item.date,
            )
            .map((other) => String(other.full_name)),
        ),
      ];

const listNames = (names: string[]) =>
  names.length < 3
    ? names.join(' and ')
    : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;

export default function ApprovalsClient() {
  const { notify, refresh } = useApp();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [filter, setFilterState] = useState(
    () => searchParams?.get('filter')?.toUpperCase() || 'ALL',
  );
  const [search, setSearchState] = useState(() => searchParams?.get('search') || '');
  const [reviewing, setReviewing] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const isPhone = useIsPhone();
  const [decided, setDecided] = useState(false);
  const approvalsRequest = useRef(0);
  const approvalsLoaded = useRef(false);
  const deepLinkedProcessed = useRef(false);
  const targetId = searchParams?.get('id');
  const targetType = searchParams?.get('type')?.toLowerCase();

  const updateSearchParams = (updater: (n: URLSearchParams) => void, replace = true) => {
    const n = new URLSearchParams(searchParams?.toString() || '');
    updater(n);
    const qs = n.toString();
    const url = qs ? `${pathname}?${qs}` : pathname;
    if (replace) router.replace(url, { scroll: false });
    else router.push(url, { scroll: false });
  };

  const [modalError, setModalError] = useState('');
  useEffect(() => {
    if (!targetId || items.length === 0 || deepLinkedProcessed.current) return;
    const found = items.find(
      (x: any) => x.id === targetId && (!targetType || String(x.type).toLowerCase() === targetType),
    );
    if (found) {
      deepLinkedProcessed.current = true;
      setModalError('');
      setReviewing({ item: found, decision: 'APPROVED' });
    }
  }, [items, targetId, targetType]);

  useEffect(() => {
    if (!targetId && reviewing) {
      setReviewing(null);
      setModalError('');
    }
  }, [targetId]);

  const openReview = (item: any, decision: string) => {
    setModalError('');
    setReviewing({ item, decision });
    updateSearchParams((n) => {
      n.set('id', item.id);
      n.set('type', item.type);
    }, false);
  };

  const closeReview = () => {
    setReviewing(null);
    setModalError('');
    updateSearchParams((n) => {
      n.delete('id');
      n.delete('type');
    }, false);
  };

  const setFilter = (f: string) => {
    setFilterState(f);
    updateSearchParams((n) => {
      if (f === 'ALL') n.delete('filter');
      else n.set('filter', f);
    }, true);
  };

  const setSearch = (s: string) => {
    setSearchState(s);
    updateSearchParams((n) => {
      if (!s) n.delete('search');
      else n.set('search', s);
    }, true);
  };

  const load = async () => {
    const requestId = ++approvalsRequest.current;
    if (!approvalsLoaded.current) setLoading(true);
    setError('');
    setLoadFailed(false);
    try {
      // On a phone each leave request also says what it leaves over and who else is away.
      const onPhone = window.matchMedia(PHONE).matches;
      const r = await get(`/admin/approvals${onPhone ? '?details=1' : ''}`);
      if (requestId !== approvalsRequest.current) return;
      setItems(Array.isArray(r.approvals) ? r.approvals : []);
      approvalsLoaded.current = true;
    } catch (e: any) {
      if (requestId === approvalsRequest.current) {
        setError(e.message || 'The review queue could not be loaded.');
        setLoadFailed(true);
      }
    } finally {
      if (requestId === approvalsRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    return () => {
      approvalsRequest.current += 1;
    };
  }, []);

  const visible = items.filter((x) => {
    const matchFilter = filter === 'ALL' || String(x.type || '').toUpperCase() === filter;
    const text = (
      (x.full_name || '') +
      ' ' +
      (x.employee_code || '') +
      ' ' +
      (x.category || '') +
      ' ' +
      (x.reason || '')
    ).toLowerCase();
    return matchFilter && text.includes(search.toLowerCase());
  });

  const counts = {
    all: items.length,
    leave: items.filter((x) => x.type === 'leave').length,
    wfh: items.filter((x) => x.type === 'wfh').length,
    correction: items.filter((x) => x.type === 'correction').length,
    flex: items.filter((x) => x.type === 'flex').length,
    late: items.filter((x) => x.type === 'late').length,
  };

  // Called once a decision is saved: the request leaves and the ones below move up.
  const leaveQueue = (item: any) =>
    withMotion('queue', () =>
      setItems((current) =>
        current.filter((entry) => !(entry.id === item.id && entry.type === item.type)),
      ),
    );

  const review = async (item: any, decision: string, note: string, extra: any = {}) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setModalError('');
    try {
      await post('/admin/approvals/' + item.type + '/' + item.id, { decision, note, ...extra });
      leaveQueue(item);
      closeReview();
      await load();
      refresh();
      notify(
        item.full_name +
          '’s ' +
          requestLabel(item).toLowerCase() +
          ' request was ' +
          (decision === 'APPROVED' ? 'approved' : 'declined') +
          '.',
      );
    } catch (e: any) {
      setModalError(e.message || 'The decision could not be saved.');
      setError(
        e.message ||
          'The decision could not be saved. Refresh the queue and verify the request status.',
      );
    } finally {
      setBusy(false);
    }
  };

  const showDecided = isPhone && decided;
  // A phone lists only the kinds that are waiting, and the search only once there is a lot to go through.
  const types = isPhone
    ? TYPES.filter(([key]) => key === 'all' || counts[key] || filter === key.toUpperCase())
    : TYPES;
  const manyTypes = !isPhone || types.length > 2 || filter !== 'ALL';
  const searchable = !isPhone || items.length > 6 || Boolean(search);

  return (
    <div className={styles.approvalsPage}>
      <PageTitle
        title="Requests"
        description={
          loading || loadFailed || isPhone
            ? undefined
            : counts.all
              ? `${counts.all} ${counts.all === 1 ? 'request is' : 'requests are'} waiting for a decision.`
              : 'Nothing is waiting for a decision.'
        }
        action={
          // A phone is pulled down to refresh.
          !isPhone && (
            <Button variant="soft" icon={RefreshCw} onClick={() => void load()} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </Button>
          )
        }
      />
      {isPhone && (
        <div className="fx-segments" role="group" aria-label="Which requests">
          <button type="button" aria-pressed={!decided} onClick={() => setDecided(false)}>
            Waiting {counts.all > 0 && <small>{counts.all}</small>}
          </button>
          <button type="button" aria-pressed={decided} onClick={() => setDecided(true)}>
            Decided
          </button>
        </div>
      )}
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
            Retry queue
          </button>
        </div>
      )}
      {showDecided && <DecidedList />}
      <Card className={`${styles.workspace} approval-workspace`} hidden={showDecided}>
        <div className="fx-toolbar" hidden={!manyTypes && !searchable}>
          <div
            className={isPhone ? 'fx-chips' : 'fx-segments'}
            role="group"
            aria-label="Type of request"
            hidden={!manyTypes}
          >
            {types.map(([key, label]) => {
              const count = counts[key];
              return (
                <button
                  type="button"
                  key={key}
                  aria-pressed={filter === key.toUpperCase()}
                  onClick={() => setFilter(key.toUpperCase())}
                >
                  {label}
                  {count > 0 && <small>{count}</small>}
                </button>
              );
            })}
          </div>
          <div className={`search-box ${styles.search}`} hidden={!searchable}>
            <Search size={16} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or reason"
              aria-label="Search requests"
            />
          </div>
        </div>
        {loading ? (
          <div className="loading-panel">
            <Spinner />
          </div>
        ) : loadFailed ? (
          <div className="admin-empty-recovery">
            <CircleAlert size={18} />
            <b>Review queue unavailable</b>
            <span>We could not determine whether requests are waiting. Refresh to try again.</span>
            <Button size="small" variant="soft" onClick={() => void load()}>
              Retry queue
            </Button>
          </div>
        ) : visible.length ? (
          <div className={styles.list}>
            {visible.map((item) => (
              <ApprovalCard
                key={item.type + '-' + item.id}
                item={item}
                sameDays={sameDays(item, items)}
                isPhone={isPhone}
                onReview={(decision: string) => openReview(item, decision)}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            level={2}
            icon={CheckCheck}
            title={
              filter === 'ALL' && !search ? 'You’re all caught up' : 'Nothing matches this view.'
            }
            body={
              filter === 'ALL' && !search
                ? 'New requests will appear here.'
                : 'Try another request type or search term.'
            }
          />
        )}
      </Card>
      {reviewing?.item.type === 'late' && (
        <LateDecisionModal
          key={reviewing.item.id}
          day={{
            id: reviewing.item.id,
            name: reviewing.item.full_name,
            date: reviewing.item.date,
            checkInAt: reviewing.item.current_check_in_at,
            reason: reviewing.item.reason,
            current: 'PENDING',
          }}
          choice={reviewing.decision in lateDecisionLabels ? reviewing.decision : undefined}
          close={closeReview}
          onDone={(decision) => {
            notify(`${reviewing.item.full_name}: ${lateDecisionLabels[decision]}.`);
            leaveQueue(reviewing.item);
            closeReview();
            void load();
            refresh();
          }}
        />
      )}
      {reviewing && reviewing.item.type !== 'late' && (
        <ReviewModal
          item={reviewing.item}
          initialDecision={reviewing.decision}
          busy={busy}
          modalError={modalError}
          close={closeReview}
          onReview={(decision: string, note: string, extra: any) =>
            review(reviewing.item, decision, note, extra)
          }
        />
      )}
    </div>
  );
}

function ApprovalCard({
  item,
  sameDays: others,
  isPhone,
  onReview,
}: {
  item: any;
  sameDays: string[];
  isPhone: boolean;
  onReview: (decision: string) => void;
}) {
  const [downloading, setDownloading] = useState(false);
  const { notify } = useApp();

  const attachment = async () => {
    if (!item.attachment_id) return;
    setDownloading(true);
    try {
      const payload = await get('/files/' + item.attachment_id);
      // api.ts returns a Blob for PDF/CSV and a raw Response for other types.
      const blob = payload instanceof Blob ? payload : await payload.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.attachment_name || 'leave-document';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <article
      className={`${styles.request} approval-request`}
      data-queue-item
      style={{ '--queue-item': `request-${item.type}-${item.id}` } as React.CSSProperties}
    >
      <span className="avatar" aria-hidden="true">
        {initials(item.full_name)}
      </span>
      <div className={styles.main}>
        <h2>{item.full_name}</h2>
        <p className={styles.what}>
          <b>{requestLabel(item)}</b>
          {item.date && <span>{requestDates(item)}</span>}
          {item.type === 'late' && (
            <span>Checked in at {formatTime(item.current_check_in_at)}</span>
          )}
          {item.type === 'correction' &&
            (item.requested_check_in_at || item.requested_check_out_at) && (
              <span>
                Asks for {item.requested_check_in_at ? formatTime(item.requested_check_in_at) : '—'}{' '}
                to {item.requested_check_out_at ? formatTime(item.requested_check_out_at) : '—'}
              </span>
            )}
        </p>
        <p className={styles.reason}>
          {item.reason || (item.type === 'late' ? 'No reason given yet.' : 'No reason given.')}
        </p>
        {item.also_away && (
          <p className={styles.left}>
            {item.days_left != null &&
              `${item.days_left} ${item.days_left === 1 ? 'day' : 'days'} left after this. `}
            {item.also_away.length
              ? `${listNames(item.also_away)} ${item.also_away.length === 1 ? 'is' : 'are'} away on some of these days.`
              : 'Nobody else is away.'}
          </p>
        )}
        {item.cover_name && (
          <p className={styles.meta}>
            {item.cover_name} covers{item.handover_note ? `: ${item.handover_note}` : '.'}
          </p>
        )}
        {others.length > 0 && (
          <p className={styles.sameDays}>
            <Users size={14} aria-hidden="true" />
            {listNames(others)} {others.length === 1 ? 'has' : 'have'} also asked for leave on some
            of these days.
          </p>
        )}
        <p className={styles.meta}>
          <span>Sent {formatDate(item.created_at, { day: 'numeric', month: 'short' })}</span>
          {item.attachment_name && (
            <button className="text-button" onClick={attachment} disabled={downloading}>
              <Paperclip size={14} />
              {downloading ? 'Opening…' : item.attachment_name}
            </button>
          )}
        </p>
      </div>
      <div className={styles.actions}>
        {item.type === 'late' && isPhone ? (
          // Each opens the same question with that answer filled in, to be saved there.
          [
            ['LATE_ONLY', 'Late only'],
            ['HALF_DAY', 'Half day off'],
            ['FULL_DAY', 'Full day off'],
          ].map(([value, label]) => (
            <Button key={value} size="small" variant="soft" onClick={() => onReview(value)}>
              {label}
            </Button>
          ))
        ) : item.type === 'late' ? (
          <Button size="small" onClick={() => onReview('APPROVED')}>
            Decide
          </Button>
        ) : (
          <>
            <Button size="small" variant="soft" onClick={() => onReview('REJECTED')}>
              Decline
            </Button>
            <Button size="small" onClick={() => onReview('APPROVED')}>
              Approve
            </Button>
          </>
        )}
      </div>
    </article>
  );
}

function ReviewModal({ item, initialDecision, busy, modalError, close, onReview }: any) {
  const [note, setNote] = useState('');
  const [decision, setDecision] = useState(initialDecision || 'APPROVED');
  // Only times someone asked for or recorded are filled in; nothing is guessed.
  const knownCheckIn = item.requested_check_in_at || item.current_check_in_at;
  const knownCheckOut = item.requested_check_out_at || item.current_check_out_at;
  const [checkInTime, setCheckInTime] = useState(() => toTimeInputValue(knownCheckIn));
  const [checkOutTime, setCheckOutTime] = useState(() => toTimeInputValue(knownCheckOut));
  // A shift can end after midnight.
  const endsNextDay = Boolean(checkOutTime && checkInTime && checkOutTime < checkInTime);

  const handleSubmit = (e: any) => {
    if (e && e.preventDefault) e.preventDefault();
    let extra = {};
    if (item.type === 'correction' && decision === 'APPROVED') {
      const at = (time: string, known: any, nextDay: boolean) => {
        if (!time) return null;
        // An untouched time keeps its own date and seconds.
        if (known && time === toTimeInputValue(known)) return toInstant(known)!.toISOString();
        const day = new Date(`${String(item.date).slice(0, 10)}T12:00:00Z`);
        if (nextDay) day.setUTCDate(day.getUTCDate() + 1);
        return instantAt(day.toISOString().slice(0, 10), time).toISOString();
      };
      extra = {
        checkIn: at(checkInTime, knownCheckIn, false),
        checkOut: at(checkOutTime, knownCheckOut, endsNextDay),
      };
    }
    onReview(decision, note, extra);
  };

  return (
    <Modal
      title={decision === 'APPROVED' ? 'Approve this request?' : 'Decline this request?'}
      subtitle={`${item.full_name}, ${requestLabel(item).toLowerCase()}`}
      close={close}
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {modalError && <InlineError>{modalError}</InlineError>}
        <div className={styles.summary}>
          <b>
            {item.date
              ? formatDate(item.date, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })
              : 'Attendance correction'}
            {item.end_date &&
              item.end_date !== item.date &&
              ' to ' +
                formatDate(item.end_date, { weekday: 'long', day: 'numeric', month: 'long' })}
          </b>
          <p>{item.reason || 'No reason given.'}</p>
        </div>
        <div className="fx-segments" role="group" aria-label="Decision">
          <button
            type="button"
            aria-pressed={decision === 'APPROVED'}
            onClick={() => setDecision('APPROVED')}
          >
            <Check size={16} /> Approve
          </button>
          <button
            type="button"
            aria-pressed={decision === 'REJECTED'}
            onClick={() => setDecision('REJECTED')}
          >
            <X size={16} /> Decline
          </button>
        </div>
        {item.type === 'correction' && decision === 'APPROVED' && (
          <div className="form-two">
            <label className="form-field">
              <span>Approved check-in</span>
              <input
                type="time"
                value={checkInTime}
                onChange={(e) => setCheckInTime(e.target.value)}
                required
              />
              {item.current_check_in_at && (
                <small>Recorded as {formatTime(item.current_check_in_at)}</small>
              )}
            </label>
            <label className="form-field">
              <span>Approved check-out</span>
              <input
                type="time"
                value={checkOutTime}
                onChange={(e) => setCheckOutTime(e.target.value)}
                required={Boolean(knownCheckOut)}
              />
              {endsNextDay && <small>The next morning</small>}
              {!knownCheckOut && <small>Leave empty if they have not checked out</small>}
              {item.current_check_out_at && (
                <small>Recorded as {formatTime(item.current_check_out_at)}</small>
              )}
            </label>
          </div>
        )}
        <label className="form-field">
          <span>
            Note for the employee <small>(optional)</small>
          </span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              decision === 'APPROVED' ? '' : 'A short explanation will help them understand.'
            }
            maxLength={1000}
          />
        </label>
        <div className="form-modal-actions">
          <Button variant="soft" type="button" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {decision === 'APPROVED' ? 'Confirm approval' : 'Confirm decline'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
