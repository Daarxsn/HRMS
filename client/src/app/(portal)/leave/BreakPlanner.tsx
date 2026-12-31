'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { dayRange, get } from '@/lib/api';
import { dayCount } from '@/lib/months';
import { leaveLabel } from '@/lib/words';
import { useApp } from '@/lib/app-context';
import { daysOffList, listOf } from '@/lib/rule-words';
import { Button } from '@/components/ui/Button';
import { Card, CardHeading } from '@/components/ui/Card';
import { InlineError } from '@/components/ui/InlineError';
import styles from './leave.module.css';

export type BreakPart = {
  type: string;
  startDate: string;
  endDate: string;
  days: number;
  requested: boolean;
};
type Break = {
  startDate: string;
  endDate: string;
  daysOff: number;
  leaveDays: number;
  holidays: { date: string; name: string; kind: 'FIXED' | 'FLOATING' }[];
  parts: BreakPart[];
};
type Plan = { short: Break[]; long: Break[]; yearsWithoutHolidays: number[] };

const partLabel = (part: BreakPart) =>
  `${dayRange(part.startDate, part.endDate)}, ${dayCount(part.days)} of ${leaveLabel(part.type).toLowerCase()}`;

function BreakItem({ item, onUse }: { item: Break; onUse: (part: BreakPart) => void }) {
  return (
    <li>
      <div className={styles.breakHead}>
        <b>{dayRange(item.startDate, item.endDate)}</b>
        <span>
          {item.daysOff} days off for {dayCount(item.leaveDays)} of leave
        </span>
        <small>
          {item.holidays
            .map((h) => (h.kind === 'FLOATING' ? `${h.name} (floating)` : h.name))
            .join(', ')}
        </small>
      </div>
      <ul className={styles.breakParts} aria-label="Leave to ask for">
        {item.parts.map((part) => (
          <li key={part.startDate}>
            <span>{partLabel(part)}</span>
            {part.requested ? (
              <small>Already asked for</small>
            ) : (
              <button
                type="button"
                className="text-link"
                aria-label={`Use these dates: ${partLabel(part)}`}
                onClick={() => onUse(part)}
              >
                Use these dates
              </button>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
}

/**
 * Ideas for longer breaks. Loaded only when someone asks, and again when `version` changes because
 * their requests did.
 */
export function BreakPlanner({
  version,
  onUse,
}: {
  version: number;
  onUse: (part: BreakPart) => void;
}) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);

  const load = async () => {
    const request = ++latest.current;
    setBusy(true);
    setError('');
    try {
      const next = await get('/leave/planner');
      if (request !== latest.current) return;
      setPlan(next);
      setOpen(true);
    } catch (x: any) {
      if (request === latest.current) setError(x.message);
    } finally {
      if (request === latest.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (open) void load();
    // Only a changed request reloads it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const daysOff = daysOffList(useApp().rules.today);
  const groups: [string, Break[]][] = plan
    ? [
        ['Long weekends', plan.short],
        ['Longer breaks', plan.long],
      ]
    : [];
  return (
    <Card className={`${styles.planner} fx-panel`}>
      <CardHeading
        title="Plan a break"
        subtitle={`The days off that give you the longest breaks over the next year, using ${listOf(['holidays', ...daysOff])}.`}
        action={
          open ? (
            <button type="button" className="text-link" onClick={() => setOpen(false)}>
              Hide ideas
            </button>
          ) : (
            <Button variant="soft" icon={Sparkles} loading={busy} onClick={() => void load()}>
              Show ideas
            </Button>
          )
        }
      />
      {error && <InlineError>{error}</InlineError>}
      {open && plan && (
        <div className={styles.plannerBody}>
          {plan.short.length + plan.long.length === 0 && (
            <p>
              No ideas right now. They appear when a holiday falls near{' '}
              {daysOff.length === 1 && daysOff[0].endsWith('s')
                ? `a ${daysOff[0].slice(0, -1)}`
                : 'a day off'}{' '}
              and you have leave left to use.
            </p>
          )}
          {groups
            .filter(([, list]) => list.length)
            .map(([title, list]) => (
              <section key={title} aria-label={title}>
                <h3>{title}</h3>
                <ul className={styles.breaks}>
                  {list.map((item) => (
                    <BreakItem key={item.startDate + item.endDate} item={item} onUse={onUse} />
                  ))}
                </ul>
              </section>
            ))}
          <p className={styles.note}>
            Each line is its own request. Every idea is worked out separately, from the leave you
            have left today.
            {plan.yearsWithoutHolidays.length > 0 &&
              ` HR has not added the ${plan.yearsWithoutHolidays.join(' and ')} company holidays yet, so only national holidays count there.`}
          </p>
        </div>
      )}
    </Card>
  );
}
