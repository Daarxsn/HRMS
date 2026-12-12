import React, { Suspense } from 'react';
import { PageSkeletonLoader } from '@/components/ui/PageSkeletonLoader';
import ReportsClient from './ReportsClient';

export default function ReportsPage() {
  return (
    <Suspense fallback={<PageSkeletonLoader />}>
      <ReportsClient />
    </Suspense>
  );
}
