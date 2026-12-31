'use client';

import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { del, formatDate, put } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import {
  changesBetween,
  firstOfNextMonth,
  GROUPS,
  isTimeRule,
  OPENING,
  type NumberRule,
} from '@/lib/rule-changes';
import { rulesOn, type CompanyRules, type DayOff, type RuleBook } from '@/lib/rules';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { InlineError } from '@/components/ui/InlineError';
import { Modal } from '@/components/ui/Modal';
import { PageTitle } from '@/components/ui/PageTitle';
import { Spinner } from '@/components/ui/Spinner';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './rules.module.css';

type Holiday = CompanyRules['nationalHolidays'][number];
/** What has been changed on the page. Numbers stay as typed until they are saved. */
type Edits = Partial<Record<keyof CompanyRules, unknown>>;

const WEEKDAYS: [number, string][] = [
  [1, 'Monday'],
  [2, 'Tuesday'],
  [3, 'Wednesday'],
  [4, 'Thursday'],
  [5, 'Friday'],
  [6, 'Saturday'],
  [0, 'Sunday'],
];
const WEEKS = ['1st', '2nd', '3rd', '4th', '5th'];
const EVERY_WEEK = [1, 2, 3, 4, 5];
const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(Date.UTC(2028, i, 1, 12)).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    month: 'long',
  }),
);
const longDate = (date: string) =>
  formatDate(date, { day: 'numeric', month: 'long', year: 'numeric' });

export default function RulesClient() {
  const { notify, today, rules, reloadRules } = useApp();
  const book: RuleBook = rules.book;
  const waiting = book.filter((version) => version.from > today);
  const last = waiting.at(-1)?.from;
  const usual = firstOfNextMonth(today);

  // What the rules on this page were when they were read, so that saving cannot undo a newer change.
  const [read, setRead] = useState<{ basis: string; begun: boolean } | null>(null);
  const [loadError, setLoadError] = useState('');
  // A change that is already waiting holds every rule, so the next one starts with it or after it.
  const [chosen, setChosen] = useState<string | null>(null);
  // Until anyone has checked in, a company's rules apply from the start and there is no day to choose.
  const begun = !read || read.begun;
  const from = begun ? (chosen ?? (last && last > usual ? last : usual)) : OPENING;
  const [edits, setEdits] = useState<Edits>({});
  const [checking, setChecking] = useState(false);
  const [removing, setRemoving] = useState(false);

  // Another administrator may have changed the rules since this page was first opened.
  const load = async () => {
    setLoadError('');
    try {
      setRead(await reloadRules());
    } catch (e: any) {
      setLoadError(e.message || 'The company rules could not be loaded.');
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The rules that would apply on that day without what is on this page. */
  const base = rulesOn(book, from || today);
  const shown = { ...base, ...edits } as Record<keyof CompanyRules, any>;
  const set = (key: keyof CompanyRules, value: unknown) =>
    setEdits((all) => ({ ...all, [key]: value }));
  const asked = (): CompanyRules => {
    const next: Record<string, any> = { ...shown };
    for (const row of GROUPS.flatMap((group) => group.rows))
      if ('unit' in row) next[row.key] = Number(shown[row.key]);
    return next as CompanyRules;
  };
  const changes = changesBetween(base, asked());

  const done = async (message: string) => {
    notify(message);
    await load();
  };
  /** If it is refused, the page first catches up, so the list in the dialog is what would be saved. */
  const send = async (request: Promise<unknown>) => {
    try {
      await request;
    } catch (e) {
      await reloadRules().then(setRead, () => {});
      throw e;
    }
  };
  const recount = changes.some((change) => /^(Weekly days off|National holiday) /.test(change));

  if (!read)
    return (
      <div className="fx-stack">
        <PageTitle title="Company rules" />
        {loadError ? (
          <Card className="fx-panel">
            <InlineError>{loadError}</InlineError>
            <Button variant="soft" onClick={() => void load()}>
              Try again
            </Button>
          </Card>
        ) : (
          <div className="loading-panel" role="status">
            <Spinner /> Loading the rules…
          </div>
        )}
      </div>
    );

  return (
    <div className={`fx-stack ${styles.page}`}>
      <PageTitle
        title="Company rules"
        description={
          begun
            ? 'Hours, days off, leave and benefits. A change starts on a later day, so days already worked keep the rules they were worked under.'
            : 'Hours, days off, leave and benefits. Nobody has checked in yet, so what you save applies from the start. After the first check-in, a change starts on a later day.'
        }
      />
      {waiting.length > 0 && (
        <Card className="fx-panel">
          <h2>Starting later</h2>
          <ol className={styles.waiting}>
            {waiting.map((version) => (
              <li key={version.from}>
                <h3>{longDate(version.from)}</h3>
                <Changes list={changesBetween(before(book, version.from), version.rules)} />
                {version.from === last && (
                  <Button
                    variant="soft"
                    size="small"
                    icon={Trash2}
                    aria-label={`Remove the change on ${longDate(version.from)}`}
                    onClick={() => setRemoving(true)}
                  >
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ol>
        </Card>
      )}
      <ValidatedForm
        className="fx-stack"
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          setChecking(true);
        }}
      >
        {GROUPS.map((group) => (
          <Card key={group.name} className="fx-panel">
            <h2>{group.name}</h2>
            <div className={styles.fields}>
              {group.rows.map((row) =>
                row.key === 'daysOff' ? (
                  <WeeklyDaysOff
                    key={row.key}
                    name={row.name}
                    value={shown.daysOff}
                    onChange={(value) => set('daysOff', value)}
                  />
                ) : row.key === 'nationalHolidays' ? (
                  <NationalHolidays
                    key={row.key}
                    name={row.name}
                    value={shown.nationalHolidays}
                    onChange={(value) => set('nationalHolidays', value)}
                  />
                ) : (
                  <label key={row.key} className="form-field">
                    <span>
                      {row.name}
                      {'unit' in row && ` (${row.unit})`}
                    </span>
                    {isTimeRule(row) ? (
                      <input
                        type="time"
                        value={shown[row.key]}
                        onChange={(e) => set(row.key, e.target.value)}
                        required
                      />
                    ) : (
                      <input
                        type="number"
                        inputMode="decimal"
                        min={(row as NumberRule).least}
                        max={(row as NumberRule).most}
                        step={(row as NumberRule).step ?? 1}
                        value={shown[row.key]}
                        onChange={(e) => set(row.key, e.target.value)}
                        required
                      />
                    )}
                    {row.help && <small>{row.help}</small>}
                  </label>
                ),
              )}
            </div>
          </Card>
        ))}
        <Card className="fx-panel">
          <h2>{begun ? 'Start the change' : 'Save the rules'}</h2>
          {changes.length ? (
            <Changes list={changes} />
          ) : (
            <p className={styles.quiet}>Nothing is changed yet.</p>
          )}
          <div className={styles.start}>
            {begun && (
              <label className="form-field">
                <span>Start date</span>
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setChosen(e.target.value)}
                  required
                />
              </label>
            )}
            <Button type="submit" disabled={!changes.length}>
              Check and save
            </Button>
          </div>
        </Card>
      </ValidatedForm>
      {checking && (
        <Confirm
          title={begun ? `Change the rules from ${longDate(from)}?` : 'Save the company’s rules?'}
          subtitle={`${
            begun
              ? 'Everyone sees the new rules from that day. Until then you can still remove the change.'
              : 'They apply from the start. You can change them again until the first check-in.'
          }${recount ? ' Leave already asked for is counted again, and people are told if theirs changes.' : ''}`}
          list={changes}
          action="Save the change"
          run={async () => {
            await send(put('/rules', { from, rules: asked(), basis: read.basis }));
            setChecking(false);
            await done(
              begun
                ? `Saved. The new rules start on ${longDate(from)}.`
                : 'Saved. The rules apply from the start.',
            );
            setEdits({});
            setChosen(null);
          }}
          close={() => setChecking(false)}
        />
      )}
      {removing && last && (
        <Confirm
          title={`Remove the change on ${longDate(last)}?`}
          subtitle="The rules before it stay in force."
          list={changesBetween(before(book, last), rulesOn(book, last))}
          action="Remove the change"
          run={async () => {
            await send(del(`/rules/${last}?basis=${read.basis}`));
            setRemoving(false);
            await done('The change was removed.');
            setChosen(null);
          }}
          close={() => setRemoving(false)}
        />
      )}
    </div>
  );
}

/** The rules a version replaces. */
const before = (book: RuleBook, from: string) =>
  rulesOn(
    book.filter((version) => version.from !== from),
    from,
  );

function Changes({ list }: { list: string[] }) {
  return list.length ? (
    <ul className={styles.changes}>
      {list.map((change) => (
        <li key={change}>{change}</li>
      ))}
    </ul>
  ) : (
    <p className={styles.quiet}>Nothing is different from the rules before it.</p>
  );
}

function Confirm({
  title,
  subtitle,
  list,
  action,
  run,
  close,
}: {
  title: string;
  subtitle: string;
  list: string[];
  action: string;
  run: () => Promise<void>;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await run();
    } catch (e: any) {
      setError(e.message || 'That did not work. Try again.');
      setBusy(false);
    }
  };
  return (
    <Modal title={title} subtitle={subtitle} close={close}>
      {error && <InlineError>{error}</InlineError>}
      <Changes list={list} />
      <div className="form-modal-actions">
        <Button variant="soft" onClick={close}>
          Cancel
        </Button>
        <Button loading={busy} onClick={() => void confirm()}>
          {action}
        </Button>
      </div>
    </Modal>
  );
}

function WeeklyDaysOff({
  name,
  value,
  onChange,
}: {
  name: string;
  value: DayOff[];
  onChange: (value: DayOff[]) => void;
}) {
  // Kept while no week is chosen yet, so the five buttons do not disappear.
  const [some, setSome] = useState<number[]>([]);
  const weeksOf = (weekday: number) => value.find((off) => off.weekday === weekday)?.weeks ?? [];
  const setWeeks = (weekday: number, weeks: number[]) =>
    onChange([
      ...value.filter((off) => off.weekday !== weekday),
      ...(weeks.length ? [{ weekday, weeks: [...weeks].sort() }] : []),
    ]);
  return (
    <fieldset className={styles.wide}>
      <legend>{name}</legend>
      <ul className={styles.week}>
        {WEEKDAYS.map(([weekday, day]) => {
          const weeks = weeksOf(weekday);
          const partly = some.includes(weekday) || (weeks.length > 0 && weeks.length < 5);
          return (
            <li key={weekday}>
              <label className="form-field">
                <span>{day}</span>
                <select
                  value={partly ? 'some' : weeks.length ? 'off' : 'work'}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSome((all) => [
                      ...all.filter((n) => n !== weekday),
                      ...(next === 'some' ? [weekday] : []),
                    ]);
                    if (next !== 'some') setWeeks(weekday, next === 'off' ? EVERY_WEEK : []);
                    else if (!partly) setWeeks(weekday, [2, 4]);
                  }}
                >
                  <option value="work">Working day</option>
                  <option value="off">Off every week</option>
                  <option value="some">Off in some weeks</option>
                </select>
              </label>
              {partly && (
                <div className="fx-chips" role="group" aria-label={`${day}s that are off`}>
                  {WEEKS.map((label, i) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={weeks.includes(i + 1)}
                      aria-label={`${label} ${day} of the month`}
                      onClick={() => {
                        setSome((all) => (all.includes(weekday) ? all : [...all, weekday]));
                        setWeeks(
                          weekday,
                          weeks.includes(i + 1)
                            ? weeks.filter((week) => week !== i + 1)
                            : [...weeks, i + 1],
                        );
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

function NationalHolidays({
  name,
  value,
  onChange,
}: {
  name: string;
  value: Holiday[];
  onChange: (value: Holiday[]) => void;
}) {
  const change = (at: number, next: Partial<Holiday>) =>
    onChange(value.map((holiday, i) => (i === at ? { ...holiday, ...next } : holiday)));
  return (
    <fieldset className={styles.wide}>
      <legend>{name}</legend>
      <p className={styles.quiet}>
        Off on the same date every year. Other holidays go in the holiday calendar.
      </p>
      <ul className={styles.holidays}>
        {value.map((holiday, i) => {
          const [month, day] = holiday.date.split('-');
          const which = holiday.name || `holiday ${i + 1}`;
          return (
            <li key={i}>
              <label className="form-field">
                <span>Day</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={31}
                  value={day && Number(day) ? Number(day) : ''}
                  onChange={(e) =>
                    change(i, { date: `${month}-${e.target.value.slice(-2).padStart(2, '0')}` })
                  }
                  required
                />
              </label>
              <label className="form-field">
                <span>Month</span>
                <select
                  value={month}
                  onChange={(e) => change(i, { date: `${e.target.value}-${day}` })}
                >
                  {MONTHS.map((label, m) => (
                    <option key={label} value={String(m + 1).padStart(2, '0')}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Name</span>
                <input
                  value={holiday.name}
                  minLength={2}
                  maxLength={80}
                  onChange={(e) => change(i, { name: e.target.value })}
                  required
                />
              </label>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove ${which}`}
                onClick={() => onChange(value.filter((_, at) => at !== i))}
              >
                <Trash2 size={17} />
              </button>
            </li>
          );
        })}
      </ul>
      <Button
        variant="soft"
        size="small"
        icon={Plus}
        disabled={value.length >= 30}
        onClick={() => onChange([...value, { date: '01-01', name: '' }])}
      >
        Add a holiday
      </Button>
    </fieldset>
  );
}
