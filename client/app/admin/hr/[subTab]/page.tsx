'use client';

import React from 'react';
import { EnterpriseHRPage, NoAccess, useApp } from '../../../../src/App';

// The HR tabs navigate to /admin/hr/<tab> (see EnterpriseHRPage). Without this route every tab other than
// "Command center" hit a 404 on click, refresh or a shared link.
export default function Page() {
  const { user } = useApp() || {};
  const isSuperAdmin = Boolean(user?.isSuperAdmin || user?.role === 'SUPER_ADMIN' || user?.user_type === 'SUPER_ADMIN');
  const isAdmin = user?.platform === 'ADMIN' || user?.role === 'ADMIN' || isSuperAdmin;

  return isAdmin ? <EnterpriseHRPage /> : <NoAccess />;
}
