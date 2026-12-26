'use client';

import React, { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { lastSeen, rememberSeen } from '@/lib/last-seen';
import styles from './Rolling.module.css';

const isFigure = (text: string) => /^\d+(\.\d+)?$/.test(text);

/** Digits lined up from the right when both are whole numbers; otherwise the figure moves as one. */
function columns(from: string, to: string): [string, string][] {
  if (from.includes('.') || to.includes('.')) return [[from, to]];
  const size = Math.max(from.length, to.length);
  const a = from.padStart(size);
  const b = to.padStart(size);
  return Array.from({ length: size }, (_, i) => [a[i].trim(), b[i].trim()]);
}

/**
 * A figure that rolls to its new value when it changes, and is plain text the rest of the time. It
 * never moves on first sight. With `remember`, a change made on another page is noticed here too.
 */
export function Rolling({ value, remember }: { value: number | string; remember?: string }) {
  const text = String(value);
  const last = useRef<string | null>(null);
  const [roll, setRoll] = useState<{ from: string; to: string } | null>(null);

  useLayoutEffect(() => {
    if (!isFigure(text)) return;
    const from = last.current ?? String(lastSeen(remember) ?? text);
    last.current = text;
    rememberSeen(remember, Number(text));
    if (from === text || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setRoll({ from, to: text });
  }, [text, remember]);

  useEffect(() => {
    if (!roll) return;
    const timer = setTimeout(() => setRoll(null), 700);
    return () => clearTimeout(timer);
  }, [roll]);

  if (!roll || roll.to !== text) return <>{text}</>;
  return (
    <>
      <span className="sr-only">{text}</span>
      <span
        key={`${roll.from}:${roll.to}`}
        className={`${styles.roll} ${Number(roll.to) < Number(roll.from) ? styles.down : ''}`}
        aria-hidden="true"
      >
        {columns(roll.from, roll.to).map(([before, after], i, all) =>
          before === after ? (
            <span key={i}>{after}</span>
          ) : (
            <span
              key={i}
              className={styles.column}
              style={{ '--wait': `${(all.length - 1 - i) * 45}ms` } as React.CSSProperties}
            >
              <span>{before}</span>
              <span>{after}</span>
            </span>
          ),
        )}
      </span>
    </>
  );
}
