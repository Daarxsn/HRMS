'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/app-context';
import { isAdminUser } from '@/lib/auth-utils';
import EmployeeHomeClient from './EmployeeHomeClient';

export default function HomePage() {
  const { user } = useApp() || {};
  const router = useRouter();
  const isAdmin = isAdminUser(user);

  useEffect(() => {
    if (isAdmin) {
      router.replace('/admin');
    }
  }, [isAdmin, router]);

  if (isAdmin) return null;
  return <EmployeeHomeClient />;
}
