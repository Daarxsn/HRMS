'use client';

import React from 'react';
import { useApp } from '@/lib/app-context';
import { isAdminUser, isSuperAdminUser } from '@/lib/auth-utils';
import { NoAccess } from '@/components/layout/NoAccess';
import SettingsClient from './SettingsClient';

export default function SettingsPage() {
  const { user } = useApp() || {};
  const isSuperAdmin = isSuperAdminUser(user);
  const isAdmin = isAdminUser(user);
  const canAccess = isAdmin && (isSuperAdmin || user?.capabilities?.includes('office_settings'));

  return canAccess ? <SettingsClient /> : <NoAccess />;
}
