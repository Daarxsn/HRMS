'use client';

import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, CircleHelp, Search, X } from 'lucide-react';
import { get } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { type Answer, findAnswers } from '@/lib/ask';
import { EmptyState } from '@/components/ui/EmptyState';
import { InlineError } from '@/components/ui/InlineError';
import { PageTitle } from '@/components/ui/PageTitle';
import { Spinner } from '@/components/ui/Spinner';
import styles from './ask.module.css';

function AnswerItem({ answer, open = false }: { answer: Answer; open?: boolean }) {
  return (
    <details className={styles.item} open={open}>
      <summary>
        <ChevronRight size={18} aria-hidden="true" />
        <b>{answer.question}</b>
      </summary>
      <div className={styles.answer}>
        {answer.text.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {answer.link && (
          <Link className="text-link" href={answer.link.to}>
            {answer.link.label}
          </Link>
        )}
      </div>
    </details>
  );
}

export default function AskClient() {
  const { user } = useApp();
  const staff = Boolean(user?.worksAs);
  const [answers, setAnswers] = useState<Answer[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [typed, setTyped] = useState('');
  const question = useDeferredValue(typed).trim();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!staff) return;
    let live = true;
    setError('');
    get('/ask')
      .then((result) => live && setAnswers(result.answers))
      .catch((e) => live && setError(e.message || 'The answers could not be loaded.'));
    return () => {
      live = false;
    };
  }, [staff, attempt]);

  const found = useMemo(
    () => (answers && question.length > 1 ? findAnswers(answers, question) : null),
    [answers, question],
  );
  const groups = useMemo(() => {
    const byName = new Map<string, Answer[]>();
    // Policies are found by searching; the policy center already lists them.
    for (const answer of (answers || []).filter((a) => !a.id.startsWith('policy-')))
      byName.set(answer.group, [...(byName.get(answer.group) || []), answer]);
    return [...byName.entries()];
  }, [answers]);

  if (!staff)
    return (
      <div className="fx-stack">
        <PageTitle title="Ask HR" />
        <EmptyState
          level={2}
          icon={CircleHelp}
          title="Ask HR is for employees and interns."
          body="Its answers come from a person’s own leave and attendance, and this account has none."
        />
      </div>
    );

  return (
    <div className="fx-stack">
      <PageTitle
        title="Ask HR"
        description="Answers from the company’s rules and your own records. What you type stays on this device."
      />
      <div className={`${styles.box} search-box`}>
        <Search size={18} aria-hidden="true" />
        <input
          ref={input}
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={200}
          aria-label="Your question"
          placeholder="For example, how much leave do I have left?"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        {typed && (
          <button
            type="button"
            className="icon-button"
            aria-label="Clear the question"
            onClick={() => {
              setTyped('');
              input.current?.focus();
            }}
          >
            <X size={16} />
          </button>
        )}
      </div>
      <p className="sr-only" role="status">
        {found &&
          (found.length
            ? `${found.length} ${found.length === 1 ? 'answer' : 'answers'} found. ${found[0].question}`
            : 'No answer found.')}
      </p>

      {error ? (
        <InlineError>
          {error}{' '}
          <button type="button" className="text-link" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </InlineError>
      ) : !answers ? (
        <div className="loading-panel" role="status">
          <Spinner />
          <span>Loading the answers…</span>
        </div>
      ) : found ? (
        <section className="card" aria-label="Answers">
          {found.length ? (
            found.map((answer, i) => (
              // The best answer opens by itself; a new one starts closed again.
              <AnswerItem key={`${answer.id}${i}`} answer={answer} open={i === 0} />
            ))
          ) : (
            <EmptyState
              level={2}
              icon={CircleHelp}
              title="There is no answer to that here."
              body="Try other words, or ask your HR administrator. HRMS does not guess."
            />
          )}
        </section>
      ) : (
        <div className={styles.groups}>
          {/* Leave and holidays on one side, everything else on the other. */}
          {[groups.slice(0, 2), groups.slice(2)].map((side, i) => (
            <div key={i}>
              {side.map(([name, items]) => (
                <section key={name} className="card" aria-labelledby={`ask-${items[0].id}`}>
                  <h2 id={`ask-${items[0].id}`} className={styles.group}>
                    {name}
                  </h2>
                  {items.map((answer) => (
                    <AnswerItem key={answer.id} answer={answer} />
                  ))}
                </section>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
