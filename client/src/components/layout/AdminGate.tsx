'use client';

import React from 'react';
import { useApp } from '@/lib/app-context';
import { isAdminUser } from '@/lib/auth-utils';
import { NoAccess } from './NoAccess';

export function AdminGate({ children }: { children: React.ReactNode }) {
  const { user } = useApp() || {};
  return isAdminUser(user) ? <>{children}</> : <NoAccess />;
}
