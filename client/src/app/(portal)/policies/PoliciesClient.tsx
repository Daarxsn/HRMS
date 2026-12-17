'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CircleAlert, FileText, RefreshCw, ShieldCheck } from 'lucide-react';
import { formatDate, get, post } from '@/lib/api';
import styles from './policies.module.css';

export function EmployeePoliciesPage() {
  const [policies, setPolicies] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const policyRequest = useRef(0);

  const load = async () => {
    const requestId = ++policyRequest.current;
    setLoading(true);
    setLoadError('');
    setActionError('');
    setSuccessMessage('');
    try {
      const result = await get('/enterprise/policies');
      if (requestId !== policyRequest.current) return;
      setPolicies(Array.isArray(result.policies) ? result.policies : []);
    } catch (e: any) {
      if (requestId === policyRequest.current)
        setLoadError(e.message || 'Could not load published policies.');
    } finally {
      if (requestId === policyRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    return () => {
      policyRequest.current += 1;
    };
  }, []);

  const acknowledged = (policy: any) =>
    policy.acknowledged === true || Number(policy.acknowledged) === 1;
  const pendingCount = policies.filter((policy) => !acknowledged(policy)).length;

  const categories = useMemo(() => {
    const cats = new Set<string>();
    for (const p of policies) if (p.category) cats.add(p.category);
    return ['ALL', ...Array.from(cats).sort()];
  }, [policies]);

  const filtered = useMemo(() => {
    if (selectedCategory === 'ALL') return policies;
    return policies.filter((p) => p.category === selectedCategory);
  }, [policies, selectedCategory]);

  const ack = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    setActionError('');
    setSuccessMessage('');
    try {
      await post('/enterprise/policies/' + id + '/acknowledge');
      setPolicies((current) =>
        current.map((policy) => (policy.id === id ? { ...policy, acknowledged: 1 } : policy)),
      );
      setSuccessMessage(
        'Your digital policy signature has been recorded with timestamp and IP audit trail.',
      );
    } catch (e: any) {
      setActionError(e.message || 'Could not acknowledge this policy. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className={`${styles.page} enterprise-page employee-policy-page`}>
      <section className="enterprise-hero employee-policy-hero">
        <div>
          <div className="eyebrow" style={{ color: 'var(--ui-accent-text)' }}>
            PEOPLE · 14 OFFICIAL POLICIES
          </div>
          <h1>Policies that stay clear.</h1>
          <p>
            Read current company policies across ethics, attendance, safety, benefits, and workplace
            standards. Provide your digital acknowledgement with verified legal authenticity.
          </p>
        </div>
        <div className="employee-policy-hero-mark" aria-hidden="true">
          <ShieldCheck size={34} />
          <span>
            FALCHION
            <br />
            XENIAA
          </span>
        </div>
      </section>

      <section className="card employee-policies-panel" aria-busy={loading}>
        <div className="employee-policy-panel-head">
          <div>
            <div className="eyebrow">POLICY DIRECTORY</div>
            <h2>Company Policies ({policies.length})</h2>
            <p>14 official governance, safety, and operational standards.</p>
          </div>
          <button
            className="button button-soft button-small"
            type="button"
            onClick={() => void load()}
            disabled={loading || busyId !== null}
          >
            <RefreshCw size={15} /> Refresh
          </button>
        </div>

        {!loading && !loadError && (
          <div className="employee-policy-summary" aria-label="Policy summary">
            <div>
              <span>Total Policies</span>
              <b>{policies.length}</b>
              <small>Official corporate standards</small>
            </div>
            <div>
              <span>Awaiting Signature</span>
              <b style={{ color: pendingCount > 0 ? 'var(--fx-red, #931314)' : undefined }}>
                {pendingCount}
              </b>
              <small>{pendingCount === 1 ? 'One policy' : 'Policies'} pending review</small>
            </div>
            <div>
              <span>Signed & Verified</span>
              <b>{policies.length - pendingCount}</b>
              <small>Digital signature recorded</small>
            </div>
          </div>
        )}

        {/* Category Filter Chips */}
        {!loading && categories.length > 1 && (
          <div
            className={styles.filterBar}
            style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', margin: '16px 0 20px' }}
          >
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`button button-small ${selectedCategory === cat ? 'button-primary' : 'button-soft'}`}
                onClick={() => setSelectedCategory(cat)}
              >
                {cat.replaceAll('_', ' ')}
              </button>
            ))}
          </div>
        )}

        {loadError && (
          <div className="employee-policy-error" role="alert">
            <span className="employee-policy-error-icon">
              <CircleAlert size={20} />
            </span>
            <div>
              <h2>We couldn’t load your policies</h2>
              <p>{loadError}</p>
              <p className="employee-policy-error-help">
                Retry the request. If the problem continues, share the error reference with your HR
                administrator.
              </p>
              <button
                className="button button-soft button-small"
                type="button"
                onClick={() => void load()}
                disabled={loading}
              >
                <RefreshCw size={14} /> Try again
              </button>
            </div>
          </div>
        )}
        {actionError && (
          <div className="employee-policy-inline-error" role="alert">
            <CircleAlert size={16} />
            <span>{actionError}</span>
          </div>
        )}
        {successMessage && (
          <div className="employee-policy-inline-success" role="status">
            <Check size={16} />
            <span>{successMessage}</span>
          </div>
        )}

        {loading ? (
          <div className="loading-panel employee-policy-loading" role="status">
            <span className="spinner" />
            <p>Loading official policies…</p>
          </div>
        ) : !loadError && filtered.length ? (
          <div className={`${styles.policyList} employee-policy-list`}>
            {filtered.map((p) => {
              const isAck = acknowledged(p);
              return (
                <article className="employee-policy-card" key={p.id}>
                  <div className="employee-policy-content">
                    <div className="employee-policy-meta">
                      <span className="eyebrow" style={{ color: 'var(--ui-accent-text)' }}>
                        {p.category || 'POLICY'}
                      </span>
                      <span className="policy-version">v{p.version || '2026.1'}</span>
                    </div>
                    <h2>{p.title}</h2>
                    <p className="policy-body" style={{ lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                      {p.body}
                    </p>
                    <div
                      style={{
                        marginTop: '12px',
                        display: 'flex',
                        gap: '16px',
                        flexWrap: 'wrap',
                        fontSize: '12px',
                        color: 'var(--color-text-muted, #777)',
                      }}
                    >
                      {p.published_at && <span>Published: {formatDate(p.published_at)}</span>}
                      {isAck && p.acknowledged_at && (
                        <span style={{ color: 'var(--fx-success-text)', fontWeight: 600 }}>
                          ✓ Digitally signed on {formatDate(p.acknowledged_at)}
                          {p.ip_address ? ` · IP: ${p.ip_address}` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                  <div
                    className="policy-actions"
                    style={{
                      minWidth: '160px',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-end',
                      justifyContent: 'center',
                    }}
                  >
                    {isAck ? (
                      <span
                        className="employee-policy-acknowledged"
                        style={{
                          background: 'rgba(22, 163, 74, 0.1)',
                          color: 'var(--fx-success-text)',
                          padding: '8px 14px',
                          borderRadius: '8px',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <Check size={16} /> Signed
                      </span>
                    ) : (
                      <button
                        className="button button-primary"
                        type="button"
                        disabled={busyId === p.id || busyId !== null}
                        aria-busy={busyId === p.id || undefined}
                        onClick={() => void ack(p.id)}
                      >
                        {busyId === p.id ? (
                          <>
                            <span className="spinner" /> Signing…
                          </>
                        ) : (
                          'Acknowledge & Sign'
                        )}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : !loadError ? (
          <div className="empty-state employee-policy-empty">
            <span className="empty-icon">
              <FileText size={21} />
            </span>
            <h3>No policies found in this category</h3>
            <button
              className="button button-soft button-small"
              type="button"
              onClick={() => setSelectedCategory('ALL')}
            >
              View all policies
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}

export default EmployeePoliciesPage;
