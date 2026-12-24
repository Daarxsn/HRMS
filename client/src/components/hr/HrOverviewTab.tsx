'use client';

import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { formatDate } from '@/lib/api';
import { leaveLabel } from '@/lib/words';
import { Metric, SectionHead, SystemChecks } from './EnterpriseShared';
import styles from './hr.module.css';

const share = (value: any, rows: any[], key: string) =>
  ({
    '--share':
      Math.max(
        3,
        Math.round((Number(value) * 100) / Math.max(1, ...rows.map((r) => Number(r[key]) || 0))),
      ) + '%',
  }) as React.CSSProperties;

const days = (n: any) => `${Number(n)} ${Number(n) === 1 ? 'day' : 'days'}`;

export function Overview({
  data,
  readiness,
  onOpenPerson,
}: {
  data: any;
  readiness: any;
  onOpenPerson?: (id: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const o = data?.overview,
    active = o?.headcount?.active || 0,
    total = o?.headcount?.total || 0;
  const onb = o?.onboarding?.summary || {},
    tasks = Object.values(onb).reduce<number>((a, v) => a + Number(v), 0),
    done = Number(onb.COMPLETED || 0);

  const followUps = [
    ...(o?.upcomingProbation || []).map((p: any) => ({
      ...p,
      key: 'probation-' + p.id,
      what: 'Probation ends on ' + formatDate(p.probation_end_date),
    })),
    ...(o?.missingDocuments || []).map((p: any) => ({
      ...p,
      key: 'documents-' + p.id,
      what: 'No HR documents on file',
    })),
  ];
  const departments = (o?.departments || []).slice(0, 7);
  const months = o?.attendanceTrend || [];

  return (
    <>
      <section
        className="fx-cluster"
        aria-label="People at a glance"
        style={{ '--cols': 4, '--cols-phone': 2 } as React.CSSProperties}
      >
        <Metric label="Working here" value={active} detail={`of ${total} on record`} />
        <Metric label="Administrators" value={o?.headcount?.admins || 0} />
        <Metric
          label="Late entries"
          tone="var(--status-yellow)"
          value={o?.attendance30d?.late || 0}
          detail="Last 30 days"
        />
        <Metric
          label="Onboarding done"
          value={tasks ? Math.round((done * 100) / tasks) + '%' : '—'}
          detail={tasks ? `${done} of ${tasks} tasks` : 'No tasks yet'}
        />
      </section>
      <div className="fx-split">
        <div className="fx-stack">
          <section className={`card ${styles.card}`}>
            <SectionHead
              title="To follow up"
              note="Probation ending in the next 60 days, and people with no HR documents."
            />
            {followUps.length ? (
              <>
                <ul className={styles.rows}>
                  {followUps.slice(0, showAll ? undefined : 5).map((p) => (
                    <li key={p.key}>
                      <button
                        type="button"
                        className={styles.row}
                        onClick={() => onOpenPerson?.(p.id)}
                      >
                        <span>
                          <b>{p.full_name}</b>
                          <small>{p.what}</small>
                        </span>
                        <ChevronRight size={18} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                {followUps.length > 5 && (
                  <button
                    type="button"
                    className={styles.more}
                    aria-expanded={showAll}
                    onClick={() => setShowAll(!showAll)}
                  >
                    {showAll ? 'Show fewer' : `Show ${followUps.length - 5} more`}
                  </button>
                )}
              </>
            ) : (
              <p className={styles.empty}>Nothing to follow up right now.</p>
            )}
          </section>
          <section className={`card ${styles.card}`}>
            <SectionHead title="Leave taken this year" />
            {(o?.leave || []).length ? (
              <ul className={styles.rows}>
                {o.leave.map((l: any) => (
                  <li key={l.leave_type} className={`${styles.row} ${styles.pair}`}>
                    <b>{leaveLabel(l.leave_type)}</b>
                    <span className={styles.muted}>
                      {days(l.approved || 0)} approved
                      {Number(l.pending) > 0 && `, ${days(l.pending)} waiting`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.empty}>No leave has been asked for this year.</p>
            )}
          </section>
        </div>
        <div className="fx-stack">
          <section className={`card ${styles.card}`}>
            <SectionHead title="People by department" />
            <ul className={styles.bars}>
              {departments.map((d: any) => (
                <li key={d.department}>
                  <span>{d.department}</span>
                  <span>{d.total}</span>
                  <i style={share(d.total, departments, 'total')} aria-hidden="true" />
                </li>
              ))}
            </ul>
          </section>
          <section className={`card ${styles.card}`}>
            <SectionHead
              title="People who checked in"
              note="Each month, for the last six months."
            />
            {months.length ? (
              <ul className={styles.bars}>
                {months.map((m: any) => (
                  <li key={m.month}>
                    <span>{formatDate(m.month + '-01', { month: 'long', year: 'numeric' })}</span>
                    <span>
                      {m.present} {m.present === 1 ? 'person' : 'people'}
                      {m.late > 0 && `, ${m.late} late ${m.late === 1 ? 'entry' : 'entries'}`}
                    </span>
                    <i style={share(m.present, months, 'present')} aria-hidden="true" />
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.empty}>No check-ins yet.</p>
            )}
          </section>
        </div>
      </div>
      {readiness?.status !== 'READY' && <SystemChecks readiness={readiness} />}
    </>
  );
}

export default Overview;
