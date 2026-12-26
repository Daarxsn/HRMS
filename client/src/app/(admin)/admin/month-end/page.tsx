import React, { Suspense } from 'react';
import { PageSkeletonLoader } from '@/components/ui/PageSkeletonLoader';
import MonthEndClient from './MonthEndClient';

export default function MonthEndPage() {
  return (
    <Suspense fallback={<PageSkeletonLoader />}>
      <MonthEndClient />
    </Suspense>
  );
}
