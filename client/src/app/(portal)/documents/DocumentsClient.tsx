'use client';

import React, { useEffect, useState } from 'react';
import { CircleAlert, FileText, RefreshCw } from 'lucide-react';
import { assetUrl, formatDate, get } from '@/lib/api';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageTitle } from '@/components/ui/PageTitle';
import { Spinner } from '@/components/ui/Spinner';
import { sentence } from '@/lib/words';
import { Status } from '@/components/hr/EnterpriseShared';
import styles from './documents.module.css';

export function EmployeeDocumentsPage() {
  const [documents, setDocuments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const result = await get('/enterprise/employee/documents');
      setDocuments(result.documents || []);
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Your documents could not be loaded. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="fx-stack">
      <PageTitle title="My documents" description="Employment documents HR has shared with you." />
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
            body="Documents shared by HR will appear here. Contact HR if you need a copy of a contract or payslip."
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
    </div>
  );
}

export default EmployeeDocumentsPage;
