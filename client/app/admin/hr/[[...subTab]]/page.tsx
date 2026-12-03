'use client';

import React from 'react';
import { notFound, useParams } from 'next/navigation';
import { EnterpriseHRPage, NoAccess, useApp } from '../../../../src/App';

// The canonical tab URL is /admin/hr?tab=<tab>: a changed query string keeps this page mounted, a changed path
// segment does not (Next gives it a new segment key, so every HR endpoint is fetched again). This optional
// catch-all exists so older /admin/hr/<tab> links still open; the page rewrites them to the canonical form.
export default function Page() {
  const { user } = useApp() || {};
  const segments = (useParams() as { subTab?: string[] } | null)?.subTab;
  if (segments && segments.length > 1) notFound();

  const isSuperAdmin = Boolean(
    user?.isSuperAdmin || user?.role === 'SUPER_ADMIN' || user?.user_type === 'SUPER_ADMIN',
  );
  const isAdmin = user?.platform === 'ADMIN' || user?.role === 'ADMIN' || isSuperAdmin;

  return isAdmin ? <EnterpriseHRPage /> : <NoAccess />;
}
