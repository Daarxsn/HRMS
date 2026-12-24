'use client';

import React from 'react';
import styles from './PageTitle.module.css';

export function PageTitle({
  eyebrow,
  title,
  description,
  action,
  children,
}: {
  /** Only for a real fact about the page, such as today's date. Never a slogan. */
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className={`${styles.pageTitle} page-title`}>
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
        {children}
      </div>
      {action && <div className="page-title-action">{action}</div>}
    </div>
  );
}
