'use client';

import React from 'react';
import { useApp } from '@/lib/app-context';
import { useBootState } from '@/app/providers';
import { IconLogo } from '@/components/ui/IconLogo';
import { PortalShell } from './PortalShell';
import LoginClient from '@/app/(auth)/login/LoginClient';
import styles from './PortalAuthGate.module.css';

export function PortalAuthGate({ children }: { children: React.ReactNode }) {
  const { user } = useApp() || {};
  const { loading, bootError, retryBoot } = useBootState();

  if (loading) {
    return (
      <div className={`${styles.loadingScreen} loading-screen`}>
        <div className="boot-brand">
          <IconLogo />
          <div>
            <b>FALCHION XENIAA</b>
            <span>PEOPLE PORTAL</span>
          </div>
        </div>
        <div className="boot-loader">
          <div className="boot-line">
            <i />
          </div>
          <span>Preparing your workspace</span>
        </div>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className={`${styles.loadingScreen} loading-screen`} role="alert">
        <IconLogo />
        <div className="card" style={{ maxWidth: 520, margin: '24px', textAlign: 'center' }}>
          <div className="eyebrow">CONNECTION ISSUE</div>
          <h1>We could not reach the portal.</h1>
          <p>{bootError}</p>
          <button className="button button-primary" onClick={retryBoot}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginClient />;
  }

  return <PortalShell>{children}</PortalShell>;
}
