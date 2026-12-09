'use client';

import React, { useEffect, useState } from 'react';
import { FileText, RefreshCw } from 'lucide-react';
import { assetUrl, formatDate, get } from '@/lib/api';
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
    <div className={`${styles.page} enterprise-page`}>
      <div className="page-title">
        <div>
          <div className="eyebrow">YOUR HR RECORDS</div>
          <h1>My documents</h1>
          <p>View and download employment documents HR has shared with your profile.</p>
        </div>
        <div className="page-title-action">
          <button
            className="button button-soft"
            type="button"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={16} />
            {loading ? ' Refreshing…' : ' Refresh'}
          </button>
        </div>
      </div>
      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      <section className={`${styles.card} card`}>
        <div className="card-heading">
          <div>
            <h2>Personal documents</h2>
            <p>Only documents assigned to your employee profile are shown here.</p>
          </div>
          <span className="mini-status">
            {documents.length} document{documents.length === 1 ? '' : 's'}
          </span>
        </div>
        {loading ? (
          <div className="empty-state">
            <p>Loading your documents…</p>
          </div>
        ) : documents.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">
              <FileText size={21} />
            </span>
            <h3>No documents available yet</h3>
            <p>
              Documents shared by HR will appear here. Contact HR if you need a copy of a contract
              or payslip.
            </p>
          </div>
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
                  <th scope="col">Access</th>
                </tr>
              </thead>
              <tbody>
                {documents.map((doc) => (
                  <tr key={doc.id}>
                    <td>
                      <b>{doc.title}</b>
                      {doc.description && <div className="table-subline">{doc.description}</div>}
                    </td>
                    <td>{String(doc.document_type || 'OTHER').replaceAll('_', ' ')}</td>
                    <td>
                      <Status value={doc.status} />
                    </td>
                    <td>{doc.issued_on ? formatDate(doc.issued_on) : '—'}</td>
                    <td>{doc.expires_on ? formatDate(doc.expires_on) : '—'}</td>
                    <td>
                      <a
                        className="button button-soft"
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
