import React, { Suspense } from 'react';
import { PageSkeletonLoader } from '@/components/ui/PageSkeletonLoader';
import ApprovalsClient from './ApprovalsClient';

export default function ApprovalsPage() {
  return (
    <Suspense fallback={<PageSkeletonLoader />}>
      <ApprovalsClient />
    </Suspense>
  );
}
