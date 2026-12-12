import React, { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { PageSkeletonLoader } from '@/components/ui/PageSkeletonLoader';
import EnterpriseHrClient from './EnterpriseHrClient';

// The canonical tab URL is /admin/hr?tab=<tab>: a changed query string keeps this page mounted, a changed path
// segment does not (Next gives it a new segment key, so every HR endpoint is fetched again). This optional
// catch-all exists so older /admin/hr/<tab> links still open; the page rewrites them to the canonical form.
export default async function AdminHrPage({ params }: { params: Promise<{ subTab?: string[] }> }) {
  const { subTab } = await params;
  if (subTab && subTab.length > 1) {
    notFound();
  }

  return (
    <Suspense fallback={<PageSkeletonLoader />}>
      <EnterpriseHrClient />
    </Suspense>
  );
}
