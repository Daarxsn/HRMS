'use client';

import React, { useState } from 'react';
import { Check, Download, FileText, Search } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { Button } from '@/components/ui/Button';
import { Card, CardHeading } from '@/components/ui/Card';
import { DayLine } from '@/components/ui/DayLine';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState } from '@/components/ui/EmptyState';
import { Gauge } from '@/components/ui/Gauge';
import { InlineError } from '@/components/ui/InlineError';
import { Modal } from '@/components/ui/Modal';
import { PageTitle } from '@/components/ui/PageTitle';
import { RecordedMark } from '@/components/ui/RecordedMark';
import { Rolling } from '@/components/ui/Rolling';
import { Spinner } from '@/components/ui/Spinner';
import { StatusPill } from '@/components/ui/StatusPill';
import styles from './lab.module.css';

const COLOURS = [
  'ui-bg',
  'ui-surface',
  'ui-surface-muted',
  'ui-border',
  'ui-text',
  'ui-text-muted',
  'accent',
  'accent-text',
  'fx-gold',
  'sem-success-fg',
  'sem-warning-fg',
  'sem-danger-fg',
  'sem-info-fg',
];
const SIZES = [
  'text-display',
  'text-title',
  'text-section',
  'text-body',
  'text-compact',
  'text-caption',
];
const TIMINGS = ['dur-micro', 'dur-base', 'dur-spatial', 'dur-signature'];
const STATES = [
  'pending',
  'approved',
  'rejected',
  'cancelled',
  'active',
  'inactive',
  'wfh',
  'absent',
];

/** A made-up day, only to draw the working-day line. */
const SAMPLE_DAY = {
  attendance_date: '2026-01-05',
  status: 'ON_TIME',
  check_in_at: '2026-01-05T03:45:00.000Z',
  check_out_at: '2026-01-05T12:40:00.000Z',
};

function BrokenPart(): React.ReactNode {
  throw new Error('Asked to fail from the component laboratory');
}

export default function LabClient() {
  const { notify } = useApp();
  const [segment, setSegment] = useState('All');
  const [open, setOpen] = useState<'dialog' | 'drawer' | null>(null);
  const [recorded, setRecorded] = useState(0);
  const [replay, setReplay] = useState(0);
  const [left, setLeft] = useState(12);
  const [broken, setBroken] = useState(false);

  return (
    <div className="fx-stack">
      {broken && <BrokenPart />}
      <PageTitle
        title="Component laboratory"
        description="Every shared part in every state. Development only; nothing here is saved."
      />

      <Card className={styles.card}>
        <CardHeading title="Buttons" />
        <div className={styles.line}>
          <Button>Primary</Button>
          <Button icon={Download}>With icon</Button>
          <Button variant="soft">Secondary</Button>
          <Button variant="danger">Remove</Button>
          <Button size="small">Small</Button>
          <Button loading>Saving</Button>
          <Button disabled>Unavailable</Button>
          <button type="button" className="text-button">
            Text button
          </button>
        </div>
      </Card>

      <Card className={styles.card}>
        <CardHeading title="Fields" />
        <div className="form-stack">
          <label className="form-field">
            <span>Reason</span>
            <input placeholder="Why you need the day" />
          </label>
          <label className="form-field">
            <span>Leave type</span>
            <select defaultValue="Casual">
              <option>Casual</option>
              <option>Earned</option>
            </select>
          </label>
          <label className="form-field">
            <span>Not editable</span>
            <input value="FX-0001" disabled readOnly />
          </label>
          <label className="form-field">
            <span>With a problem</span>
            <input aria-invalid="true" aria-describedby="lab-problem" defaultValue="Tomorow" />
            <span id="lab-problem" className="field-error">
              Choose a date from the calendar.
            </span>
          </label>
          <InlineError>That did not save. Try again.</InlineError>
        </div>
      </Card>

      <Card className={styles.card}>
        <CardHeading title="Statuses and choices" />
        <div className={styles.line}>
          {STATES.map((state) => (
            <StatusPill key={state} value={state} />
          ))}
        </div>
        <div className={`fx-segments ${styles.gap}`} role="group" aria-label="Filter">
          {['All', 'Leave', 'Work from home', 'Corrections'].map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={segment === name}
              onClick={() => setSegment(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </Card>

      <Card className={styles.card}>
        <CardHeading title="Empty, loading and failed" />
        <div className={styles.states}>
          <EmptyState
            icon={Search}
            title="No one matches"
            body="Try a shorter name or clear the search."
          />
          <EmptyState
            icon={FileText}
            title="No documents yet"
            body="Letters and payslips appear here."
            action={<Button size="small">Upload one</Button>}
          />
          <div className={styles.loading}>
            <Spinner large />
          </div>
        </div>
        <div className={`${styles.line} ${styles.gap}`}>
          <Button variant="soft" onClick={() => setBroken(true)}>
            Break this page
          </Button>
          <span className={styles.note}>
            Shows what people see when one page fails. The menu keeps working.
          </span>
        </div>
      </Card>

      <Card className={styles.card}>
        <CardHeading title="Layers and messages" />
        <div className={styles.line}>
          <Button variant="soft" onClick={() => setOpen('dialog')}>
            Open a dialog
          </Button>
          <Button variant="soft" onClick={() => setOpen('drawer')}>
            Open a panel
          </Button>
          <Button variant="soft" onClick={() => notify('Request sent.')}>
            Show a success message
          </Button>
          <Button variant="soft" onClick={() => notify('That did not save. Try again.', 'error')}>
            Show an error message
          </Button>
        </div>
      </Card>

      <Card className={styles.card}>
        <CardHeading title="Attendance" />
        <DayLine row={SAMPLE_DAY} />
        <div className={`${styles.line} ${styles.gap}`}>
          <Button variant="soft" icon={Check} onClick={() => setRecorded((n) => n + 1)}>
            Play the confirmation
          </Button>
          {recorded > 0 && <RecordedMark key={recorded} />}
        </div>
      </Card>

      <Card className={styles.card}>
        <CardHeading title="Figures that change" />
        <div className={styles.line}>
          <Gauge value={left} of={15}>
            <Rolling value={left} />
          </Gauge>
          <Button variant="soft" disabled={left < 1} onClick={() => setLeft((n) => n - 1)}>
            Use a day
          </Button>
          <Button variant="soft" disabled={left > 14} onClick={() => setLeft((n) => n + 1)}>
            Give one back
          </Button>
        </div>
      </Card>

      <Card className={styles.card}>
        <CardHeading
          title="Movement"
          action={
            <Button variant="soft" size="small" onClick={() => setReplay((n) => n + 1)}>
              Play again
            </Button>
          }
        />
        <div className={styles.timings} key={replay}>
          {TIMINGS.map((name) => (
            <div key={name}>
              <code>{name}</code>
              <span className={styles.track}>
                <i style={{ animationDuration: `var(--${name})` }} />
              </span>
            </div>
          ))}
        </div>
      </Card>

      <Card className={styles.card}>
        <CardHeading title="Colours and type" />
        <div className={styles.colours}>
          {COLOURS.map((name) => (
            <div key={name}>
              <i style={{ background: `var(--${name})` }} />
              <code>{name}</code>
            </div>
          ))}
        </div>
        {SIZES.map((name) => (
          <p
            key={name}
            className={styles.sample}
            style={{ fontSize: `var(--${name})`, lineHeight: `var(--${name}-lh)` }}
          >
            Good morning, Falchion
            <code>{name}</code>
          </p>
        ))}
      </Card>

      {open === 'dialog' && (
        <Modal title="A dialog" subtitle="Escape closes it" close={() => setOpen(null)}>
          <p>One decision at a time.</p>
          <div className="form-modal-actions">
            <Button variant="soft" onClick={() => setOpen(null)}>
              Cancel
            </Button>
            <Button onClick={() => setOpen(null)}>Save</Button>
          </div>
        </Modal>
      )}
      <Drawer
        isOpen={open === 'drawer'}
        onClose={() => setOpen(null)}
        title="A side panel"
        subtitle="Keeps the page behind it in view"
      >
        <p>Details open beside the list they came from.</p>
      </Drawer>
    </div>
  );
}
