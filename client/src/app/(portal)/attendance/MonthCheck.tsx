'use client';

import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { formatDate, get, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { monthName, type MonthTotals } from '@/lib/months';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { InlineError } from '@/components/ui/InlineError';
import styles from './attendance.module.css';

type OwnMonth = {
  month: string;
  totals: MonthTotals;
  missing: string[];
  waiting: { kind: string; date: string }[];
  confirmation: 'CONFIRMED' | 'CHANGED' | 'WAITING';
  /** The figures as the server sent them, so only what was on screen can be confirmed. */
  seen: string;
};
const shortDay = (date: string) => formatDate(date, { day: 'numeric', month: 'short' });

/** Last month's totals, until the person has confirmed them or HR has closed the month. */
export function MonthCheck({ onCorrect }: { onCorrect: (date: string) => void }) {
  const { notify } = useApp();
  const [check, setCheck] = useState<OwnMonth | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      setCheck((await get('/months/mine')).check);
    } catch {
      // Attendance itself still works, and this comes back on the next visit.
    }
  };
  useEffect(() => {
    void load();
  }, []);

  if (!check || check.confirmation === 'CONFIRMED') return null;
  const name = monthName(check.month);
  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await post('/months/mine/confirm', { month: check.month, seen: check.seen });
      notify(`You confirmed ${name}.`);
      setCheck(null);
    } catch (x: any) {
      setError(x.message);
      await load();
    } finally {
      setBusy(false);
    }
  };
  const facts: [string, number][] = [
    ['Working days', check.totals.workingDays],
    ['Present', check.totals.present],
    ['Leave', check.totals.leaveDays],
    ['Absent', check.totals.absent],
    ['Late', check.totals.late],
  ];
  return (
    <Card className={styles.monthCheck}>
      <div>
        <h2>Is {name} right?</h2>
        <p>
          {check.confirmation === 'CHANGED'
            ? 'Something changed after you confirmed it, so please check it again.'
            : `HR uses these days for payroll. To see each day, go back to ${monthName(check.month, false)} in the calendar below.`}
          {check.missing.length > 0 &&
            ` You did not check out on ${check.missing.map(shortDay).join(', ')}.`}
          {check.waiting.length > 0 &&
            ` ${check.waiting.length === 1 ? 'A request' : `${check.waiting.length} requests`} from that month still ${check.waiting.length === 1 ? 'waits' : 'wait'} for HR, so these totals may change.`}
        </p>
      </div>
      <dl>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {error && <InlineError>{error}</InlineError>}
      <div className={styles.monthActions}>
        <Button variant="soft" icon={Check} loading={busy} onClick={confirm}>
          Yes, confirm it
        </Button>
        <button
          type="button"
          className="text-link"
          onClick={() => onCorrect(check.missing[0] ?? `${check.month}-01`)}
        >
          Something is wrong
        </button>
      </div>
    </Card>
  );
}
