'use client';

import React from 'react';
import { FileText } from 'lucide-react';
import styles from './EmptyState.module.css';

// level: heading level announced to assistive tech. Defaults to 3 (empty states sit under a section h2); pass 2 when no h2 precedes it.
export function EmptyState({
  icon: Icon = FileText,
  title,
  body,
  action,
  level = 3,
}: {
  icon?: React.ElementType;
  title: React.ReactNode;
  body: React.ReactNode;
  action?: React.ReactNode;
  level?: number;
}) {
  return (
    <div className={`${styles.emptyState} empty-state`}>
      <span className="empty-icon">
        <Icon size={21} />
      </span>
      <h3 aria-level={level}>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  );
}
