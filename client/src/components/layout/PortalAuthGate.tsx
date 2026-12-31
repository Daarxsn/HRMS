'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { company } from '@/lib/company';
import { useApp } from '@/lib/app-context';
import { isAdminUser } from '@/lib/auth-utils';
import { useBootState } from '@/app/providers';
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
        <img src="/brand/mark.svg" alt="" width={72} height={72} />
        <b>{company.name}</b>
        <span className={styles.line} aria-hidden="true">
          <i />
        </span>
        <span role="status">Preparing your workspace</span>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className={`${styles.loadingScreen} loading-screen`} role="alert">
        <img src="/brand/mark.svg" alt="" width={72} height={72} />
        <h1>We could not reach the portal</h1>
        <p>{bootError}</p>
        <button className="button button-primary" onClick={retryBoot}>
          Try again
        </button>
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
