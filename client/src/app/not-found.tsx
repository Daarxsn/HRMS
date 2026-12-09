'use client';

import React from 'react';
import { useApp } from '@/lib/app-context';
import { isAdminUser } from '@/lib/auth-utils';
import { PortalAuthGate } from '@/components/layout/PortalAuthGate';
import { NotFoundView } from '@/components/layout/NotFoundView';

function NotFoundContent() {
  const { user } = useApp() || {};
  return <NotFoundView isAdmin={isAdminUser(user)} />;
}

export default function GlobalNotFound() {
  return (
    <PortalAuthGate>
      <NotFoundContent />
    </PortalAuthGate>
  );
}
