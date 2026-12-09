'use client';

import React from 'react';
import { useApp } from '@/lib/app-context';
import { isAdminUser } from '@/lib/auth-utils';
import { NoAccess } from '@/components/layout/NoAccess';
import CalendarClient from '@/app/(portal)/calendar/CalendarClient';

export default function AdminCalendarPage() {
  const { user } = useApp() || {};
  return isAdminUser(user) ? <CalendarClient /> : <NoAccess />;
}
