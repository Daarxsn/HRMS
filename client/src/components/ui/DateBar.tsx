'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatDate } from '@/lib/api';
import { addMonths, monthName } from '@/lib/months';
import { Button } from './Button';
import { Modal } from './Modal';
import ValidatedForm from './ValidatedForm';
import styles from './DateBar.module.css';

const moveDay = (date: string, days: number) => {
  const moved = new Date(`${date}T12:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
};
const monthEnd = (month: string) => moveDay(`${addMonths(month, 1)}-01`, -1);

/** The dates on screen, on a phone: arrows to the day or month beside them, or any dates you like. */
export function DateBar({
  from,
  to,
  today,
  step,
  onShow,
}: {
  from: string;
  to: string;
  today: string;
  step: 'day' | 'month';
  onShow: (from: string, to: string) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const [first, setFirst] = useState(from);
  const [last, setLast] = useState(to);
  const month = from.slice(0, 7);
  const lastOf = (m: string) => (m === today.slice(0, 7) ? today : monthEnd(m));
  const wholeMonth = from === `${month}-01` && to === lastOf(month);
  const label =
    from === to
      ? (from === today ? 'Today, ' : '') +
        formatDate(from, {
          weekday: from === today ? undefined : 'long',
          day: 'numeric',
          month: 'long',
        })
      : wholeMonth
        ? monthName(month)
        : [from, to].map((d) => formatDate(d, { day: 'numeric', month: 'short' })).join(' to ');
  const move = (by: 1 | -1) => {
    if (step === 'month') {
      const next = addMonths(month, by);
      onShow(`${next}-01`, lastOf(next));
    } else {
      const next = by > 0 ? moveDay(to, 1) : moveDay(from, -1);
      onShow(next, next);
    }
  };
  const atEnd = step === 'month' ? month >= today.slice(0, 7) : to >= today;
  return (
    <>
      <div className={styles.bar} role="group" aria-label="Dates">
        <button
          type="button"
          className="icon-button"
          onClick={() => move(-1)}
          aria-label={`Previous ${step}`}
        >
          <ChevronLeft size={20} />
        </button>
        <button
          type="button"
          className={styles.label}
          onClick={() => {
            setFirst(from);
            setLast(to);
            setChoosing(true);
          }}
          aria-haspopup="dialog"
        >
          <span className="sr-only">Choose dates. Now showing </span>
          {label}
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={() => move(1)}
          disabled={atEnd}
          aria-label={`Next ${step}`}
        >
          <ChevronRight size={20} />
        </button>
      </div>
      {choosing && (
        <Modal title="Choose dates" close={() => setChoosing(false)}>
          <ValidatedForm
            className="form-stack"
            onSubmit={(event: React.FormEvent) => {
              event.preventDefault();
              setChoosing(false);
              onShow(first, last);
            }}
          >
            <div className={styles.two}>
              <label className="form-field">
                <span>From</span>
                <input
                  type="date"
                  value={first}
                  max={last}
                  required
                  onChange={(e) => setFirst(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>To</span>
                <input
                  type="date"
                  value={last}
                  min={first}
                  required
                  onChange={(e) => setLast(e.target.value)}
                />
              </label>
            </div>
            <div className="form-modal-actions">
              <Button type="submit">Show dates</Button>
            </div>
          </ValidatedForm>
        </Modal>
      )}
    </>
  );
}
