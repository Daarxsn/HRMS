'use client';

import React from 'react';
import { Spinner } from './Spinner';
import styles from './Button.module.css';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'soft' | 'dark' | 'light' | 'danger' | string;
  size?: 'small' | '' | string;
  icon?: React.ElementType;
  loading?: boolean;
}

export function Button({
  children,
  variant = 'primary',
  size = '',
  icon: Icon,
  disabled,
  loading,
  type = 'button',
  className = '',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`${styles.btn} button button-${variant}${size ? ` button-${size}` : ''}${className ? ` ${className}` : ''}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Spinner /> : Icon ? <Icon size={17} strokeWidth={1.9} /> : null}
      {children}
    </button>
  );
}
