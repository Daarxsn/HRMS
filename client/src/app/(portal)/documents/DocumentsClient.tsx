'use client';

import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CircleAlert, FileText, ReceiptText, RefreshCw } from 'lucide-react';
import { assetUrl, formatDate, get } from '@/lib/api';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageTitle } from '@/components/ui/PageTitle';
import { Spinner } from '@/components/ui/Spinner';
import { monthName } from '@/lib/months';
import { sentence } from '@/lib/words';
import { Status } from '@/components/hr/EnterpriseShared';
import styles from './documents.module.css';

type Payslip = { id: string; month: string; publishedAt: string };

export function EmployeeDocumentsPage() {
  // The Me tab opens payslips and documents as two pages; everywhere else they are one.
  const show = useSearchParams().get('show');
  const [documents, setDocuments] = useState<any[]>([]);
  const [payslips, setPayslips] = useState<Payslip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    const [shared, own] = await Promise.allSettled([
      get('/enterprise/employee/documents'),
      get('/months/payslips/mine'),
    ]);
    if (shared.status === 'fulfilled') setDocuments(shared.value.documents || []);
    if (own.status === 'fulfilled') setPayslips(own.value.payslips || []);
    const failed = [shared, own].find((r) => r.status === 'rejected');
    setError(
      failed
        ? failed.reason?.message || 'Your documents could not be loaded. Please try again.'
        : '',
    );
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="fx-stack">
      <PageTitle
        title={show === 'payslips' ? 'Payslips' : 'My documents'}
        description={
          show === 'payslips'
            ? 'Only you and Super Admins can open these.'
            : show === 'documents'
              ? 'The documents HR has shared with you.'
              : 'Your payslips, and the documents HR has shared with you.'
        }
      />
      {error && (
        <div className="employee-page-error" role="alert">
          <CircleAlert size={16} />
          <span>{error}</span>
          <button
            className="button button-soft button-small"
            type="button"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={14} />
            {loading ? 'Refreshing…' : 'Retry documents'}
          </button>
        </div>
      )}
      {show === 'payslips' && !payslips.length && (
        <section className="card" aria-busy={loading}>
          {loading ? (
            <div className="loading-panel" role="status">
              <Spinner />
              <span>Loading your payslips…</span>
            </div>
          ) : (
            <EmptyState
              icon={ReceiptText}
              title="No payslips yet"
              body="Each one appears here when HR publishes it."
            />
          )}
        </section>
      )}
      {show !== 'documents' && payslips.length > 0 && (
        <section className="card table-card">
          <div className={styles.head}>
            <h2>Payslips</h2>
            <span className="fx-count">Only you and Super Admins can open these</span>
          </div>
          <ul className={styles.payslips}>
            {payslips.map((p) => (
              <li key={p.id}>
                <span>
                  <b>{monthName(p.month)}</b>
                  <small>Added {formatDate(p.publishedAt)}</small>
                </span>
                <a
                  className="button button-soft button-small"
                  href={assetUrl(`/months/payslips/${encodeURIComponent(p.id)}/file`)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Open payslip for ${monthName(p.month)}`}
                >
                  Open
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {show !== 'payslips' && (
        <section className="card table-card" aria-busy={loading}>
          <div className={styles.head}>
            <h2>Personal documents</h2>
            {!loading && documents.length > 0 && (
              <span className="fx-count">
                {documents.length} document{documents.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
          {loading ? (
            <div className="loading-panel" role="status">
              <Spinner />
              <span>Loading your documents…</span>
            </div>
          ) : documents.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No documents available yet"
              body="Documents shared by HR will appear here. Contact HR if you need a copy of your contract."
            />
          ) : (
            <div className="table-scroll">
              <table aria-label="Employee documents library">
                <thead>
                  <tr>
                    <th scope="col">Document</th>
                    <th scope="col">Type</th>
                    <th scope="col">Status</th>
                    <th scope="col">Issued</th>
                    <th scope="col">Expires</th>
                    <th scope="col">File</th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((doc) => (
                    <tr key={doc.id}>
                      <td>
                        <b>{doc.title}</b>
                        {doc.description && <div className="table-subline">{doc.description}</div>}
                      </td>
                      <td>{sentence(doc.document_type || 'OTHER')}</td>
                      <td>
                        <Status value={doc.status} />
                      </td>
                      <td>{doc.issued_on ? formatDate(doc.issued_on) : '—'}</td>
                      <td>{doc.expires_on ? formatDate(doc.expires_on) : '—'}</td>
                      <td>
                        <a
                          className="button button-soft button-small"
                          href={assetUrl(
                            '/enterprise/employee/documents/' + encodeURIComponent(doc.id),
                          )}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Download
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default EmployeeDocumentsPage;
