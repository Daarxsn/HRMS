'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { isDayOff } from '@/lib/rules';
import styles from './DatePickerLayer.module.css';

// One branded calendar for every <input type="date"> in the app. The browser's own popup cannot be
// styled, so this opens instead when a date field is clicked. The field stays a native date input:
// typing, min/max, required and form validation are unchanged, and a pick fires the field's onChange.

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const localToday = () => {
  const t = new Date();
  return iso(t.getFullYear(), t.getMonth(), t.getDate());
};
const isIso = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const WIDTH = 296;
const HEIGHT = 340;

// React tracks input values itself; set through the native setter so its onChange sees the change.
function setFieldValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

export function DatePickerLayer() {
  const { rules } = useApp();
  const [input, setInput] = useState<HTMLInputElement | null>(null);
  const [view, setView] = useState({ y: 2000, m: 0 });
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [, refresh] = useState(0);
  const popRef = useRef<HTMLDivElement>(null);

  const showMonthOf = (value: string) => {
    const base = isIso(value) ? value : localToday();
    setView({ y: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 });
  };

  useEffect(() => {
    const open = (event: MouseEvent) => {
      const el = event.target as HTMLInputElement;
      if (el?.tagName !== 'INPUT' || el.type !== 'date' || el.disabled || el.readOnly) return;
      showMonthOf(el.value);
      setInput(el);
    };
    document.addEventListener('click', open);
    return () => document.removeEventListener('click', open);
  }, []);

  useEffect(() => {
    if (!input) return;
    const close = () => setInput(null);
    const place = () => {
      if (!input.isConnected) return close();
      const r = input.getBoundingClientRect();
      const below = r.bottom + 6;
      const top =
        below + HEIGHT > window.innerHeight && r.top - 6 - HEIGHT > 0 ? r.top - 6 - HEIGHT : below;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - WIDTH - 8));
      setPos({ top, left });
    };
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (target !== input && !popRef.current?.contains(target)) close();
    };
    // Escape closes only the calendar, not a drawer or dialog behind it.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
    };
    const onTyped = () => {
      if (isIso(input.value)) showMonthOf(input.value);
      refresh((n) => n + 1);
    };
    place();
    document.addEventListener('mousedown', onPointer, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    input.addEventListener('input', onTyped);
    input.addEventListener('blur', close);
    return () => {
      document.removeEventListener('mousedown', onPointer, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      input.removeEventListener('input', onTyped);
      input.removeEventListener('blur', close);
    };
  }, [input]);

  if (!input) return null;

  const value = input.value;
  const { min, max } = input;
  const today = localToday();
  const outOfRange = (v: string) => Boolean((min && v < min) || (max && v > max));
  const first = new Date(view.y, view.m, 1);
  const lead = (first.getDay() + 6) % 7; // Monday-first weeks
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const move = (delta: number) =>
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  const pick = (v: string) => {
    setFieldValue(input, v);
    setInput(null);
  };

  return createPortal(
    <div
      ref={popRef}
      className={styles.popover}
      style={{ top: pos.top, left: pos.left, width: WIDTH }}
      role="dialog"
      aria-label="Choose a date"
      // Keep focus in the field so typing still works and blur does not close the calendar.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className={styles.head}>
        <button type="button" onClick={() => move(-1)} aria-label="Previous month">
          <ChevronLeft size={16} />
        </button>
        <b aria-live="polite">
          {first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
        </b>
        <button type="button" onClick={() => move(1)} aria-label="Next month">
          <ChevronRight size={16} />
        </button>
      </div>
      <div className={styles.grid}>
        {WEEKDAYS.map((w) => (
          <span key={w} className={styles.weekday} aria-hidden="true">
            {w}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={'lead-' + i} />
        ))}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const day = i + 1;
          const v = iso(view.y, view.m, day);
          const classes = [
            styles.day,
            v === today && styles.today,
            v === value && styles.selected,
            rules && isDayOff(rules.book, v) && styles.off,
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={v}
              type="button"
              className={classes}
              disabled={outOfRange(v)}
              aria-pressed={v === value}
              aria-label={new Date(view.y, view.m, day).toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
              onClick={() => pick(v)}
            >
              {day}
            </button>
          );
        })}
      </div>
      <div className={styles.foot}>
        {!input.required && value ? (
          <button type="button" className={styles.link} onClick={() => pick('')}>
            Clear
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          className={styles.link}
          disabled={outOfRange(today)}
          onClick={() => pick(today)}
        >
          Today
        </button>
      </div>
    </div>,
    document.body,
  );
}
