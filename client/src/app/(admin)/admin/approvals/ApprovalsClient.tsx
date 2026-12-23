'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  RefreshCw,
  ClipboardCheck,
  CircleAlert,
  Search,
  CheckCheck,
  CalendarDays,
  House,
  Timer,
  Clock3,
  Calendar,
  FileText,
  Download,
  Check,
  X,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { get, post, formatDate, formatTime, toTimeInputValue } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { LateDecisionModal } from '@/components/hr/LateDecisionModal';
import { lateDecisionLabels } from '@/lib/attendance-day';
import styles from './approvals.module.css';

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
      const r = await get('/admin/approvals');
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

  const review = async (item: any, decision: string, note: string, extra: any = {}) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setModalError('');
    try {
      await post('/admin/approvals/' + item.type + '/' + item.id, { decision, note, ...extra });
      setItems((current) =>
        current.filter((entry) => !(entry.id === item.id && entry.type === item.type)),
      );
      closeReview();
      await load();
      refresh();
      notify(
        item.full_name +
          '’s ' +
          item.type +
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

  return (
    <div className={styles.approvalsPage}>
      <PageTitle
        eyebrow="YOUR REVIEW MAKES A DIFFERENCE"
        title="Requests"
        description="Review leave, WFH, attendance corrections, flexible starts and late arrivals with context."
        action={
          <Button variant="soft" icon={RefreshCw} onClick={() => void load()} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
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
            Retry queue
          </button>
        </div>
      )}
      <div className={`${styles.commandBar} approval-command-bar`}>
        <div className="approval-command-intro">
          <span className="approval-command-icon">
            <ClipboardCheck size={19} />
          </span>
          <div>
            <span className="eyebrow">REVIEW QUEUE</span>
            <b>
              {counts.all
                ? counts.all + ' request' + (counts.all === 1 ? '' : 's') + ' need your attention'
                : 'Queue is clear'}
            </b>
            <small>
              {counts.all
                ? 'Decide after considering the employee’s context.'
                : 'Nothing is waiting for a decision right now.'}
            </small>
          </div>
        </div>
        <div className="approval-command-metrics">
          <button onClick={() => setFilter('ALL')} className={filter === 'ALL' ? 'active' : ''}>
            <b>{counts.all}</b>
            <small>All</small>
          </button>
          <button onClick={() => setFilter('LEAVE')} className={filter === 'LEAVE' ? 'active' : ''}>
            <b>{counts.leave}</b>
            <small>Leave</small>
          </button>
          <button onClick={() => setFilter('WFH')} className={filter === 'WFH' ? 'active' : ''}>
            <b>{counts.wfh}</b>
            <small>WFH</small>
          </button>
          <button
            onClick={() => setFilter('CORRECTION')}
            className={filter === 'CORRECTION' ? 'active' : ''}
          >
            <b>{counts.correction}</b>
            <small>Attendance</small>
          </button>
          <button onClick={() => setFilter('FLEX')} className={filter === 'FLEX' ? 'active' : ''}>
            <b>{counts.flex}</b>
            <small>Flex</small>
          </button>
          <button onClick={() => setFilter('LATE')} className={filter === 'LATE' ? 'active' : ''}>
            <b>{counts.late}</b>
            <small>Late</small>
          </button>
        </div>
      </div>
      <Card className={`${styles.workspace} approval-workspace`}>
        <div className="approval-workspace-toolbar">
          <div className="search-box">
            <Search size={15} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search people or request context…"
              aria-label="Search requests"
            />
          </div>
          <span>{visible.length} visible</span>
        </div>
        {loading ? (
          <div className="approval-skeleton">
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
          <div className={`${styles.list} approval-list`}>
            {visible.map((item) => (
              <ApprovalCard
                key={item.type + '-' + item.id}
                item={item}
                onReview={(decision: string) => openReview(item, decision)}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            level={2}
            icon={CheckCheck}
            title={
              filter === 'ALL' && !search ? 'You’re all caught up.' : 'Nothing matches this view.'
            }
            body={
              filter === 'ALL' && !search
                ? 'Every request has been reviewed. Your team will see you when something needs attention.'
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
          close={closeReview}
          onDone={(decision) => {
            notify(`${reviewing.item.full_name}: ${lateDecisionLabels[decision]}.`);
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

function ApprovalCard({ item, onReview }: { item: any; onReview: (decision: string) => void }) {
  const icon =
    item.type === 'leave'
      ? CalendarDays
      : item.type === 'wfh'
        ? House
        : item.type === 'flex'
          ? Timer
          : Clock3;
  const Icon = icon;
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
    <Card className="approval-request">
      <div className="approval-request-icon">
        <Icon size={19} />
      </div>
      <div className="approval-request-main">
        <div className="approval-request-top">
          <span className="approval-category">{item.category}</span>
          <span className="approval-request-date">
            Received{' '}
            {formatDate(String(item.created_at).slice(0, 10), { day: 'numeric', month: 'short' })}
          </span>
        </div>
        {/* No h2 sits between the page h1 and the cards, so announce them as level 2 (same as the EmptyState). */}
        <h3 aria-level={2}>
          {item.full_name}
          <small>{item.employee_code}</small>
        </h3>
        <div className="approval-request-meta">
          {item.date && (
            <span>
              <Calendar size={14} />
              {formatDate(item.date, { day: 'numeric', month: 'short', year: 'numeric' })}
              {item.end_date && item.end_date !== item.date
                ? ' – ' + formatDate(item.end_date, { day: 'numeric', month: 'short' })
                : ''}
            </span>
          )}
          {item.days != null && (
            <span>
              <Timer size={14} />
              {item.days} day{Number(item.days) === 1 ? '' : 's'}
            </span>
          )}
          {item.type === 'late' && (
            <span>
              <Clock3 size={14} />
              Checked in at {formatTime(item.current_check_in_at)}
            </span>
          )}
          {item.type === 'correction' &&
            (item.requested_check_in_at || item.requested_check_out_at) && (
              <span>
                <Clock3 size={14} />
                Requested:{' '}
                {item.requested_check_in_at ? formatTime(item.requested_check_in_at) : '—'} –{' '}
                {item.requested_check_out_at ? formatTime(item.requested_check_out_at) : '—'}
              </span>
            )}
        </div>
        <p className="approval-reason">
          {item.reason ||
            (item.type === 'late' ? 'No reason given yet.' : 'No additional context provided.')}
        </p>
        {item.attachment_name && (
          <button className="attachment-link" onClick={attachment} disabled={downloading}>
            <FileText size={14} />
            {downloading ? 'Opening…' : item.attachment_name}
            <Download size={13} />
          </button>
        )}
      </div>
      <div className="approval-actions">
        {item.type === 'late' ? (
          <button
            className="button button-primary button-small"
            onClick={() => onReview('APPROVED')}
          >
            Decide
          </button>
        ) : (
          <>
            <button
              className="button button-soft button-small"
              onClick={() => onReview('REJECTED')}
            >
              Decline
            </button>
            <button
              className="button button-primary button-small"
              onClick={() => onReview('APPROVED')}
            >
              <Check size={15} /> Approve
            </button>
          </>
        )}
      </div>
    </Card>
  );
}

function ReviewModal({ item, initialDecision, busy, modalError, close, onReview }: any) {
  const [note, setNote] = useState('');
  const [decision, setDecision] = useState(initialDecision || 'APPROVED');
  const defaultCheckIn =
    toTimeInputValue(item.requested_check_in_at || item.current_check_in_at) || '09:30';
  const defaultCheckOut =
    toTimeInputValue(item.requested_check_out_at || item.current_check_out_at) || '18:30';
  const [checkInTime, setCheckInTime] = useState(defaultCheckIn);
  const [checkOutTime, setCheckOutTime] = useState(defaultCheckOut);

  const handleSubmit = (e: any) => {
    if (e && e.preventDefault) e.preventDefault();
    let extra = {};
    if (item.type === 'correction' && decision === 'APPROVED') {
      const dateStr = String(item.date || '').slice(0, 10);
      extra = {
        checkIn: checkInTime ? `${dateStr}T${checkInTime}:00+05:30` : null,
        checkOut: checkOutTime ? `${dateStr}T${checkOutTime}:00+05:30` : null,
      };
    }
    onReview(decision, note, extra);
  };

  return (
    <Modal
      title={decision === 'APPROVED' ? 'Approve this request?' : 'Decline this request?'}
      subtitle={item.full_name + ' · ' + item.category}
      close={close}
    >
      {modalError && (
        <div className="admin-page-error" role="alert" style={{ marginBottom: '16px' }}>
          <CircleAlert size={16} />
          <span>{modalError}</span>
        </div>
      )}
      <div className="review-summary">
        <span className="review-summary-icon">
          {item.type === 'wfh' ? (
            <House size={17} />
          ) : item.type === 'flex' ? (
            <Timer size={17} />
          ) : item.type === 'correction' ? (
            <Clock3 size={17} />
          ) : (
            <CalendarDays size={17} />
          )}
        </span>
        <div>
          <b>
            {item.date
              ? formatDate(item.date, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })
              : 'Attendance correction'}
          </b>
          <p>{item.reason || 'No additional context provided.'}</p>
        </div>
      </div>
      {item.type === 'correction' && decision === 'APPROVED' && (
        <div
          className="correction-fields-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '12px',
            marginTop: '12px',
            marginBottom: '12px',
          }}
        >
          <label className="form-field">
            <span>Approved Check-in time</span>
            <input
              type="time"
              value={checkInTime}
              onChange={(e) => setCheckInTime(e.target.value)}
              required
              aria-label="Approved Check-in time"
            />
            {item.current_check_in_at && (
              <small style={{ color: 'var(--muted, #71717a)' }}>
                Original: {formatTime(item.current_check_in_at)}
              </small>
            )}
          </label>
          <label className="form-field">
            <span>Approved Check-out time</span>
            <input
              type="time"
              value={checkOutTime}
              onChange={(e) => setCheckOutTime(e.target.value)}
              required
              aria-label="Approved Check-out time"
            />
            {item.current_check_out_at && (
              <small style={{ color: 'var(--muted, #71717a)' }}>
                Original: {formatTime(item.current_check_out_at)}
              </small>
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
            decision === 'APPROVED'
              ? 'Add helpful context if useful.'
              : 'A short explanation will help them understand.'
          }
          maxLength={1000}
        />
      </label>
      <div className="decision-toggle">
        <button
          type="button"
          className={decision === 'APPROVED' ? 'decision-current' : ''}
          onClick={() => setDecision('APPROVED')}
        >
          <Check size={14} /> Approve
        </button>
        <button
          type="button"
          className={decision === 'REJECTED' ? 'decision-current decision-no' : ''}
          onClick={() => setDecision('REJECTED')}
        >
          <X size={14} /> Decline
        </button>
      </div>
      <div className="form-modal-actions">
        <Button variant="soft" type="button" onClick={close}>
          Cancel
        </Button>
        <Button
          variant={decision === 'APPROVED' ? 'primary' : 'danger'}
          loading={busy}
          onClick={handleSubmit}
        >
          {decision === 'APPROVED' ? 'Confirm approval' : 'Confirm decline'}
        </Button>
      </div>
    </Modal>
  );
}
