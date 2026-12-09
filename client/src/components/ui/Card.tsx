'use client';

import React from 'react';
import styles from './Card.module.css';

export function Card({
  children,
  className = '',
  ...props
}: React.HTMLAttributes<HTMLElement> & { className?: string }) {
  return (
    <section {...props} className={`${styles.card} card ${className}`.trim()}>
      {children}
    </section>
  );
}

export function CardHeading({
  title,
  subtitle,
  action,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className={`${styles.heading} card-heading`}>
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
