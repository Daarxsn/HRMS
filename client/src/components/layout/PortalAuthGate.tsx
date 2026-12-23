'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useApp } from '@/lib/app-context';
import { isAdminUser } from '@/lib/auth-utils';
import { useBootState } from '@/app/providers';
import { IconLogo } from '@/components/ui/IconLogo';
import { PortalShell } from './PortalShell';
import { CompleteDetails, detailsMissing } from './CompleteDetails';
import LoginClient from '@/app/(auth)/login/LoginClient';
import styles from './PortalAuthGate.module.css';

export function PortalAuthGate({ children }: { children: React.ReactNode }) {
  const { user } = useApp() || {};
  const { loading, bootError, retryBoot } = useBootState();
  const pathname = usePathname();
  const router = useRouter();
  const [skippedDetails, setSkippedDetails] = useState(false);
  // Admins land on /admin, not the employee home. Redirect here, before the shell renders, so they never see an
  // empty employee shell that is then torn down and rebuilt by the admin layout. An admin who also works as staff
  // has an employee home of their own, so they may stay.
  const redirectAdminHome = Boolean(user) && pathname === '/' && isAdminUser(user) && !user.worksAs;

  useEffect(() => {
    if (redirectAdminHome) router.replace('/admin');
  }, [redirectAdminHome, router]);

  if (loading || redirectAdminHome) {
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

  if (detailsMissing(user) && !skippedDetails)
    return <CompleteDetails onSkip={user.worksAs ? undefined : () => setSkippedDetails(true)} />;

  return <PortalShell>{children}</PortalShell>;
}
