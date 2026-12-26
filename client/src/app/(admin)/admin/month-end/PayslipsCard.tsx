'use client';

import React, { useEffect, useState } from 'react';
import { CircleAlert, FileText, Send, Trash2, Upload, X } from 'lucide-react';
import { assetUrl, del, formatDate, get, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { monthName } from '@/lib/months';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { InlineError } from '@/components/ui/InlineError';
import { Modal } from '@/components/ui/Modal';
import styles from './month-end.module.css';

type Payslip = {
  id: string;
  version: string;
  status: 'DRAFT' | 'PUBLISHED';
  filename: string;
  publishedAt: string | null;
  employeeId: string;
  name: string;
  code: string;
};
type Person = { id: string; name: string; code: string; active: boolean };
/** A file that was not saved, and what would let it be. */
type Problem = {
  key: string;
  file: File;
  message: string;
  fix: 'person' | 'replace' | null;
  employeeId?: string;
};
const MAX_BYTES = 4 * 1024 * 1024;

/** The month's payslips. Only Super Admins see this card, and the server allows nobody else. */
export function PayslipsCard({ month }: { month: string }) {
  const { notify } = useApp();
  const [payslips, setPayslips] = useState<Payslip[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [problems, setProblems] = useState<Problem[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [removing, setRemoving] = useState<Payslip | null>(null);

  const load = async () => {
    try {
      const data = await get(`/months/${month}/payslips`);
      setPayslips(data.payslips);
      setPeople(data.people);
    } catch (x: any) {
      setError(x.message);
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = async (
    file: File,
    options: { employeeId?: string; replace?: boolean } = {},
  ): Promise<Problem | null> => {
    const problem = (message: string, fix: Problem['fix'] = null): Problem => ({
      key: `${file.name}-${file.size}-${file.lastModified}`,
      file,
      message,
      fix,
      employeeId: options.employeeId,
    });
    if (file.size > MAX_BYTES) return problem('This file is larger than 4 MB.');
    const form = new FormData();
    if (options.employeeId) form.set('employeeId', options.employeeId);
    if (options.replace) form.set('replace', 'true');
    form.set('payslip', file);
    try {
      await post(`/months/${month}/payslips`, form);
      return null;
    } catch (x: any) {
      return problem(x.message, x.status === 422 ? 'person' : x.status === 409 ? 'replace' : null);
    }
  };

  const upload = async (files: File[]) => {
    setError('');
    const failed: Problem[] = [];
    // One at a time, so two files for the same person cannot pass each other.
    for (const [i, file] of files.entries()) {
      setProgress(`Uploading ${i + 1} of ${files.length}…`);
      const problem = await send(file);
      if (problem) failed.push(problem);
    }
    const keys = new Set(failed.map((p) => p.key));
    setProblems((list) => [...list.filter((p) => !keys.has(p.key)), ...failed]);
    setProgress('');
    await load();
  };
  const retry = async (problem: Problem, options: { employeeId?: string; replace?: boolean }) => {
    setProgress('Uploading…');
    const again = await send(problem.file, options);
    setProblems((list) =>
      list.flatMap((p) => (p.key !== problem.key ? [p] : again ? [again] : [])),
    );
    setProgress('');
    await load();
  };

  const drafts = (payslips ?? []).filter((p) => p.status === 'DRAFT');
  const covered = new Set((payslips ?? []).map((p) => p.employeeId));
  const without = people.filter((p) => p.active && !covered.has(p.id));

  return (
    <Card className="table-card">
      <div className="fx-toolbar">
        <h2 className={styles.cardTitle}>Payslips</h2>
        {drafts.length > 0 && (
          <div className="fx-toolbar-end">
            <Button
              size="small"
              icon={Send}
              disabled={Boolean(progress)}
              onClick={() => setPublishing(true)}
            >
              Publish {drafts.length} {drafts.length === 1 ? 'payslip' : 'payslips'}
            </Button>
          </div>
        )}
      </div>
      <div className={styles.upload}>
        {error && <InlineError>{error}</InlineError>}
        <label className="fx-file">
          <input
            type="file"
            aria-label={`Add payslips for ${monthName(month)}`}
            accept="application/pdf"
            multiple
            disabled={Boolean(progress)}
            onChange={(e) => {
              const files = [...(e.target.files || [])];
              e.target.value = '';
              if (files.length) void upload(files);
            }}
          />
          <Upload size={18} aria-hidden="true" />
          <span>
            <b role="status">{progress || 'Add payslips'}</b>
            <small>
              PDF files, up to 4 MB each. Put the employee code in each file name, such as{' '}
              {people.find((p) => p.active)?.code || 'FX-001'}.pdf
            </small>
          </span>
        </label>
        {problems.length > 0 && (
          <ul className={styles.problems}>
            {problems.map((p) => (
              <li key={p.key}>
                <CircleAlert size={16} aria-hidden="true" />
                <span>
                  <b>{p.file.name}</b>
                  <small>{p.message}</small>
                </span>
                {p.fix === 'person' && (
                  <div className="select-wrap">
                    <select
                      className="input"
                      aria-label={`Whose payslip is ${p.file.name}?`}
                      value=""
                      disabled={Boolean(progress)}
                      onChange={(e) => void retry(p, { employeeId: e.target.value })}
                    >
                      <option value="" disabled>
                        Whose is it?
                      </option>
                      {people.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.name} ({person.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {p.fix === 'replace' && (
                  <Button
                    variant="soft"
                    size="small"
                    disabled={Boolean(progress)}
                    onClick={() => void retry(p, { employeeId: p.employeeId, replace: true })}
                  >
                    Replace
                  </Button>
                )}
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Leave out ${p.file.name}`}
                  onClick={() => setProblems((list) => list.filter((x) => x.key !== p.key))}
                >
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {payslips?.length === 0 && (
        <EmptyState
          icon={FileText}
          title={`No payslips for ${monthName(month)} yet`}
          body="Added files stay hidden until you have checked them and pressed Publish."
        />
      )}
      {payslips && payslips.length > 0 && (
        <>
          <ul className={styles.slips}>
            {payslips.map((p) => (
              <li key={p.id}>
                <span>
                  <b>{p.name}</b>
                  <small>
                    {p.code}, from {p.filename}
                  </small>
                </span>
                <span className={`status ${p.status === 'PUBLISHED' ? 'status-success' : ''}`}>
                  <i className="status-dot" aria-hidden="true" />
                  {p.status === 'PUBLISHED'
                    ? `Published ${formatDate(p.publishedAt, { day: 'numeric', month: 'short' })}`
                    : 'Not published'}
                </span>
                <a
                  className="button button-soft button-small"
                  href={assetUrl(`/months/payslips/${p.id}/file`)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Open ${p.name}’s payslip`}
                >
                  Open
                </a>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove ${p.name}’s payslip`}
                  onClick={() => setRemoving(p)}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
          <p className="fx-foot">
            <span>Only the person and Super Admins can open a payslip.</span>
            {without.length > 0 && (
              <span>No payslip yet: {without.map((p) => p.name).join(', ')}.</span>
            )}
          </p>
        </>
      )}
      {publishing && (
        <ConfirmModal
          title={`Publish ${drafts.length} ${drafts.length === 1 ? 'payslip' : 'payslips'}?`}
          subtitle="Each person is told and can open their own. Open the files first to check that every one is with the right person."
          action="Publish"
          close={() => setPublishing(false)}
          run={async () => {
            const result = await post(`/months/${month}/payslips/publish`, {
              payslips: drafts.map(({ id, version }) => ({ id, version })),
            });
            notify(
              `${result.published} ${result.published === 1 ? 'payslip was' : 'payslips were'} published.`,
            );
          }}
          onEnd={load}
        />
      )}
      {removing && (
        <ConfirmModal
          title={`Remove ${removing.name}’s payslip?`}
          subtitle={
            removing.status === 'PUBLISHED'
              ? 'They will no longer be able to open it. The file is deleted.'
              : 'The file is deleted. They have not seen it.'
          }
          action="Remove"
          danger
          close={() => setRemoving(null)}
          run={async () => {
            await del(`/months/payslips/${removing.id}`);
            notify('The payslip was removed.');
          }}
          onEnd={load}
        />
      )}
    </Card>
  );
}

function ConfirmModal({
  title,
  subtitle,
  action,
  danger,
  close,
  run,
  onEnd,
}: {
  title: string;
  subtitle: string;
  action: string;
  danger?: boolean;
  close: () => void;
  run: () => Promise<void>;
  /** Runs whether it worked or not, so the list behind shows what is really there. */
  onEnd: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await run();
      close();
    } catch (x: any) {
      setError(x.message);
    } finally {
      setBusy(false);
      void onEnd();
    }
  };
  return (
    <Modal title={title} subtitle={subtitle} close={close}>
      {error && <InlineError>{error}</InlineError>}
      <div className="form-modal-actions">
        <Button variant="soft" onClick={close}>
          Cancel
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={confirm}>
          {action}
        </Button>
      </div>
    </Modal>
  );
}
