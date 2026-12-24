'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, CircleAlert, FileText, RefreshCw } from 'lucide-react';
import { formatDate, get, post } from '@/lib/api';
import { InlineError } from '@/components/ui/InlineError';
import { PageTitle } from '@/components/ui/PageTitle';
import { sentence } from '@/lib/words';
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
      setSuccessMessage('Signed. The date, time and network address were recorded.');
    } catch (e: any) {
      setActionError(e.message || 'Could not acknowledge this policy. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const signedCount = policies.length - pendingCount;

  return (
    <div className="fx-stack">
      <PageTitle
        title="Policy center"
        description="Open a policy to read it, then sign to confirm you have."
        action={
          <button
            className="button button-soft"
            type="button"
            onClick={() => void load()}
            disabled={loading || busyId !== null}
          >
            <RefreshCw size={16} /> Refresh
          </button>
        }
      />

      {loadError && (
        <div className="employee-policy-error" role="alert">
          <CircleAlert size={18} />
          <div>
            <h2>We couldn’t load your policies</h2>
            <p>{loadError}</p>
            <p>
              Retry the request. If the problem continues, share the error reference with your HR
              administrator.
            </p>
          </div>
          <button
            className="button button-soft button-small"
            type="button"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={14} /> Try again
          </button>
        </div>
      )}
      {actionError && <InlineError>{actionError}</InlineError>}
      {successMessage && (
        <div className="inline-alert alert-success" role="status">
          <Check size={16} />
          <span>{successMessage}</span>
        </div>
      )}

      <section className="card employee-policies-panel" aria-busy={loading}>
        {!loading && !loadError && policies.length > 0 && (
          <div className={styles.head}>
            <div className={styles.progress}>
              <h2>
                {pendingCount
                  ? `${pendingCount} ${pendingCount === 1 ? 'policy' : 'policies'} to sign`
                  : 'Every policy is signed'}
              </h2>
              <p>
                {signedCount} of {policies.length} signed
              </p>
              <span className="fx-meter" aria-hidden="true">
                <i style={{ transform: `scaleX(${signedCount / policies.length})` }} />
              </span>
            </div>
            {categories.length > 2 && (
              <div className={`${styles.filter} select-wrap`}>
                <select
                  aria-label="Policy category"
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat === 'ALL' ? 'Every category' : sentence(cat)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {loading ? (
          <div className="loading-panel" role="status">
            <span className="spinner" />
            <p>Loading policies…</p>
          </div>
        ) : !loadError && filtered.length ? (
          filtered.map((p) => {
            const isAck = acknowledged(p);
            return (
              <details className={`${styles.policy} employee-policy-card`} key={p.id}>
                <summary>
                  <ChevronRight size={18} aria-hidden="true" />
                  <span>
                    <b>{p.title}</b>
                    <small>
                      {sentence(p.category || 'Policy')}, version {p.version || '2026.1'}
                    </small>
                  </span>
                  <span className={`status ${isAck ? 'status-success' : 'status-warning'}`}>
                    <i className="status-dot" aria-hidden="true" />
                    {isAck ? 'Signed' : 'To sign'}
                  </span>
                </summary>
                <div className={styles.body}>
                  <p>{p.body}</p>
                  <div>
                    <small>
                      {p.published_at && <>Published {formatDate(p.published_at)}. </>}
                      {isAck && p.acknowledged_at && (
                        <>
                          You signed on {formatDate(p.acknowledged_at)}
                          {p.ip_address ? ` from ${p.ip_address}` : ''}.
                        </>
                      )}
                      {!isAck && 'Signing records the date, time and network address.'}
                    </small>
                    {!isAck && (
                      <button
                        className="button button-primary"
                        type="button"
                        disabled={busyId !== null}
                        aria-busy={busyId === p.id || undefined}
                        onClick={() => void ack(p.id)}
                      >
                        {busyId === p.id ? (
                          <>
                            <span className="spinner" /> Signing…
                          </>
                        ) : (
                          <>
                            <Check size={16} /> I have read this, sign
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </details>
            );
          })
        ) : !loadError ? (
          <div className="empty-state employee-policy-empty">
            <span className="empty-icon">
              <FileText size={21} />
            </span>
            {policies.length ? (
              <>
                <h3>No policies in this category</h3>
                <button
                  className="button button-soft button-small"
                  type="button"
                  onClick={() => setSelectedCategory('ALL')}
                >
                  View all policies
                </button>
              </>
            ) : (
              <>
                <h3>No policies published yet</h3>
                <p>Policies appear here as soon as HR publishes them.</p>
              </>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}

export default EmployeePoliciesPage;
