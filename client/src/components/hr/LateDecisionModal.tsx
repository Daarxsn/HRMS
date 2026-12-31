'use client';

import React, { useState } from 'react';
import { post, formatDate, formatTime } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { InlineError } from '@/components/ui/InlineError';
import { Modal } from '@/components/ui/Modal';
import styles from './LateDecisionModal.module.css';

const CHOICES = [
  ['HALF_DAY', 'Half day off', 'Counts as 0.5 absent.'],
  ['FULL_DAY', 'Full day off', 'Counts as 1 absent.'],
  ['LATE_ONLY', 'Late only', 'A full working day, marked late. For a genuine reason.'],
];

/** HR decides what a very late check-in counts as, or changes an earlier decision. */
export function LateDecisionModal({
  day,
  choice,
  close,
  onDone,
}: {
  day: {
    id: string;
    name: string;
    date: string;
    checkInAt: string;
    reason?: string | null;
    current: string;
    note?: string | null;
  };
  /** What they pressed to open this, if the buttons already named a decision. */
  choice?: string;
  close: () => void;
  onDone: (decision: string, note: string) => void;
}) {
  // Nothing is preselected on a new one: the choice decides someone's pay.
  const [decision, setDecision] = useState(
    choice || (day.current === 'PENDING' ? '' : day.current),
  );
  const [note, setNote] = useState(day.note || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!decision) {
      setError('Choose what this day counts as.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await post('/admin/late-arrivals/' + day.id, { decision, current: day.current, note });
      onDone(decision, note.trim());
    } catch (x: any) {
      setError(x.message || 'The decision could not be saved.');
      setBusy(false);
    }
  };

  return (
    <Modal
      title="What should this day count as?"
      subtitle={`${day.name} checked in at ${formatTime(day.checkInAt)} on ${formatDate(day.date, {
        weekday: 'short',
        day: 'numeric',
        month: 'long',
      })}`}
      close={close}
    >
      <form className="form-stack" onSubmit={save}>
        {error && <InlineError>{error}</InlineError>}
        <p>
          <b>Their reason:</b> {day.reason || 'None given yet.'}
        </p>
        <fieldset className={styles.choices}>
          <legend>Decision</legend>
          {CHOICES.map(([value, label, help]) => (
            <label key={value} className={styles.choice}>
              <input
                type="radio"
                name="late-decision"
                value={value}
                checked={decision === value}
                onChange={() => setDecision(value)}
              />
              <span>
                <b>{label}</b>
                <small>{help}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="form-field">
          <span>
            Note for the employee <small>(optional)</small>
          </span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </label>
        <div className="form-modal-actions">
          <Button variant="soft" type="button" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save decision
          </Button>
        </div>
      </form>
    </Modal>
  );
}
