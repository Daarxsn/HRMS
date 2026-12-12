import React, { Suspense } from 'react';
import { PageSkeletonLoader } from '@/components/ui/PageSkeletonLoader';
import AdminAttendanceClient from './AdminAttendanceClient';

export default function AdminAttendancePage() {
  return (
    <Suspense fallback={<PageSkeletonLoader />}>
      <AdminAttendanceClient />
    </Suspense>
  );
}
