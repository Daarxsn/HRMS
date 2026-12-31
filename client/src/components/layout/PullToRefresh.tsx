'use client';

import React, { Fragment, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { PHONE } from '@/lib/phone';
import styles from './PullToRefresh.module.css';

const ENOUGH = 72;

/** Something half written on the page would be lost, so the page is left alone. */
const beingFilledIn = () =>
  [
    ...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      '#main-content :is(textarea, input[type="text"], input:not([type]))',
    ),
  ].some((field) => field.value.trim());

/** Pull down from the top of a page on a phone to load it again. */
export function PullToRefresh({
  onRefresh,
  children,
}: {
  onRefresh: () => void;
  children: React.ReactNode;
}) {
  const [turn, setTurn] = useState(0);
  const [busy, setBusy] = useState(false);
  const mark = useRef<HTMLDivElement>(null);
  const latest = useRef(onRefresh);
  useEffect(() => {
    latest.current = onRefresh;
  });

  useEffect(() => {
    let from: { x: number; y: number } | null = null;
    let pulled = 0;
    let timer = 0;
    const draw = (distance: number) => {
      pulled = distance;
      const el = mark.current;
      if (!el) return;
      el.style.setProperty('--pull', `${Math.min(distance, ENOUGH + 24)}px`);
      el.dataset.ready = String(distance >= ENOUGH);
      el.dataset.shown = String(distance > 0);
    };
    const start = (event: TouchEvent) => {
      const open = document.body.style.overflow === 'hidden';
      from =
        event.touches.length === 1 &&
        window.scrollY <= 0 &&
        !open &&
        window.matchMedia(PHONE).matches &&
        !beingFilledIn()
          ? { x: event.touches[0].clientX, y: event.touches[0].clientY }
          : null;
    };
    const move = (event: TouchEvent) => {
      if (!from) return;
      const down = event.touches[0].clientY - from.y;
      const across = Math.abs(event.touches[0].clientX - from.x);
      if (window.scrollY > 0 || down < 0 || (pulled === 0 && across > down)) {
        from = null;
        draw(0);
        return;
      }
      // The first few pixels are a tap, not a pull.
      draw(Math.max(0, (down - 12) * 0.55));
    };
    const end = () => {
      if (from && pulled >= ENOUGH) {
        latest.current();
        setTurn((n) => n + 1);
        setBusy(true);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setBusy(false), 700);
      }
      from = null;
      draw(0);
    };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', move, { passive: true });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', end);
    };
  }, []);

  return (
    <>
      <div ref={mark} className={styles.mark} data-busy={busy} aria-hidden="true">
        <RefreshCw size={18} />
      </div>
      <Fragment key={turn}>{children}</Fragment>
    </>
  );
}
