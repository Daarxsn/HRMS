'use client';

import React from 'react';
import { useApp } from '@/lib/app-context';
import { isSuperAdminUser } from '@/lib/auth-utils';
import { NoAccess } from '@/components/layout/NoAccess';
import RulesClient from './RulesClient';

export default function RulesPage() {
  const { user } = useApp() || {};
  return isSuperAdminUser(user) ? <RulesClient /> : <NoAccess />;
}
