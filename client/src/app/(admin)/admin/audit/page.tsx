'use client';

import React from 'react';
import { useApp } from '@/lib/app-context';
import { isAdminUser, isSuperAdminUser } from '@/lib/auth-utils';
import { NoAccess } from '@/components/layout/NoAccess';
import AuditClient from './AuditClient';

export default function AuditPage() {
  const { user } = useApp() || {};
  const isSuperAdmin = isSuperAdminUser(user);
  const isAdmin = isAdminUser(user);
  const canAccess = isAdmin && (isSuperAdmin || user?.capabilities?.includes('audit_trail'));

  return canAccess ? <AuditClient /> : <NoAccess />;
}
