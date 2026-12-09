'use client';

import React from 'react';
import { ArrowRight, CalendarClock, Check, FileText } from 'lucide-react';
import { formatDate } from '@/lib/api';
import { Metric, Status, trendWidth } from './EnterpriseShared';
import styles from './HrOverviewTab.module.css';

export function Overview({
  data,
  readiness,
  onOpenPerson,
}: {
  data: any;
  readiness: any;
  onOpenPerson?: (id: string) => void;
}) {
  const o = data?.overview,
    active = o?.headcount?.active || 0,
    total = o?.headcount?.total || 0;
  const onb = o?.onboarding?.summary || {},
    tasks = Object.values(onb).reduce<number>((a, v) => a + Number(v), 0),
    done = Number(onb.COMPLETED || 0);

  return (
    <div className={`${styles.grid} enterprise-grid`}>
      <section className={`${styles.wide} card enterprise-wide`}>
        <div className="card-heading">
          <div>
            <h2>Workforce pulse</h2>
            <p>The management layer across the people system.</p>
          </div>
          <Status value={readiness?.status || 'READY'} />
        </div>
        <div className={`${styles.metrics} enterprise-metrics`}>
          <Metric
            label="Active people"
            value={active}
            detail={total ? Math.round((active * 100) / total) + '% of directory' : ''}
          />
          <Metric label="Active admins" value={o?.headcount?.admins || 0} />
          <Metric label="Late entries · 30d" value={o?.attendance30d?.late || 0} />
          <Metric label="Absences · 30d" value={o?.attendance30d?.absent || 0} />
          <Metric
            label="Onboarding completion"
            value={tasks ? Math.round((done * 100) / tasks) + '%' : '0%'}
            detail={done + ' of ' + tasks + ' tasks'}
          />
        </div>
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>Organization shape</h2>
            <p>Where the active workforce sits.</p>
          </div>
        </div>
        <div className="bar-list">
          {(o?.departments || []).slice(0, 7).map((d: any) => (
            <div className="bar-row" key={d.department}>
              <span>{d.department}</span>
              <b>{d.total}</b>
              <i
                style={
                  {
                    '--bar':
                      Math.max(
                        8,
                        (Number(d.total) /
                          Math.max(
                            ...(o.departments || [{ total: 1 }]).map((x: any) => Number(x.total)),
                          )) *
                          100,
                      ) + '%',
                  } as React.CSSProperties
                }
              />
            </div>
          ))}
        </div>
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>Readiness</h2>
            <p>Every core layer checked.</p>
          </div>
        </div>
        <div className="readiness-list">
          {(readiness?.checks || []).map((c: any) => (
            <div key={c.key}>
              <span className={c.status === 'PASS' ? 'readiness-pass' : 'readiness-fail'}>
                {c.status}
              </span>
              <b>{c.key.replaceAll('_', ' ')}</b>
              <small>{c.detail}</small>
            </div>
          ))}
        </div>
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>Attendance trend</h2>
            <p>Presence, late entries and absences over six months.</p>
          </div>
        </div>
        <div className="trend-list">
          {(o?.attendanceTrend || []).map((m: any) => (
            <div className="trend-row" key={m.month}>
              <span>{m.month}</span>
              <div className="trend-bars">
                <i
                  style={
                    {
                      '--present': trendWidth(m.present, o?.attendanceTrend || []),
                    } as React.CSSProperties
                  }
                />
                <i
                  style={
                    {
                      '--late': trendWidth(m.late, o?.attendanceTrend || []),
                    } as React.CSSProperties
                  }
                />
                <i
                  style={
                    {
                      '--absent': trendWidth(m.absent, o?.attendanceTrend || []),
                    } as React.CSSProperties
                  }
                />
              </div>
              <b>{m.present}</b>
            </div>
          ))}
        </div>
        <div className="trend-legend">
          <span>
            <i />
            Present
          </span>
          <span>
            <i />
            Late
          </span>
          <span>
            <i />
            Absent
          </span>
        </div>
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>Leave utilization</h2>
            <p>Approved and pending leave committed this year.</p>
          </div>
        </div>
        <div className="leave-intelligence">
          {(o?.leave || []).map((l: any) => (
            <div className="leave-row" key={l.leave_type}>
              <span>{l.leave_type.replaceAll('_', ' ')}</span>
              <div>
                <i
                  style={
                    {
                      '--leave': Math.min(100, Number(l.committed) * 6) + '%',
                    } as React.CSSProperties
                  }
                />
              </div>
              <b>{Number(l.approved || 0)} approved</b>
              <small>{Number(l.pending || 0)} pending</small>
            </div>
          ))}
        </div>
      </section>
      <section className="card enterprise-wide">
        <div className="card-heading">
          <div>
            <h2>Next 60 days</h2>
            <p>Lifecycle items already visible to HR.</p>
          </div>
        </div>
        <div className="enterprise-attention">
          {(o?.upcomingProbation || []).slice(0, 4).map((p: any) => (
            <button
              type="button"
              className="attention-item attention-button"
              key={p.id}
              onClick={() => onOpenPerson?.(p.id)}
              aria-label={'Open employee record for ' + p.full_name}
            >
              <span className="attention-icon">
                <CalendarClock size={17} />
              </span>
              <span className="attention-copy">
                <b>{p.full_name}</b>
                <small>Probation · {formatDate(p.probation_end_date)}</small>
              </span>
              <ArrowRight size={15} />
            </button>
          ))}
          {(o?.missingDocuments || []).slice(0, 4).map((p: any) => (
            <button
              type="button"
              className="attention-item attention-button"
              key={'doc-' + p.id}
              onClick={() => onOpenPerson?.(p.id)}
              aria-label={'Open HR documents for ' + p.full_name}
            >
              <span className="attention-icon">
                <FileText size={17} />
              </span>
              <span className="attention-copy">
                <b>{p.full_name}</b>
                <small>HR document coverage gap</small>
              </span>
              <ArrowRight size={15} />
            </button>
          ))}
          {!(o?.upcomingProbation?.length || o?.missingDocuments?.length) && (
            <div className="empty-state">
              <span className="empty-icon">
                <Check size={20} />
              </span>
              <h3>Clear</h3>
              <p>No immediate lifecycle gaps are flagged.</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default Overview;
