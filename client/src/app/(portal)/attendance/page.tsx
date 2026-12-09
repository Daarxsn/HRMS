import React, { Suspense } from 'react';
import { PageSkeletonLoader } from '@/components/ui/PageSkeletonLoader';
import AttendanceClient from './AttendanceClient';

export default function AttendancePage() {
  return (
    <Suspense fallback={<PageSkeletonLoader />}>
      <AttendanceClient />
    </Suspense>
  );
}
