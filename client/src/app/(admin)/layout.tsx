import React from 'react';
import { PortalAuthGate } from '@/components/layout/PortalAuthGate';
import { AdminGate } from '@/components/layout/AdminGate';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <PortalAuthGate>
      <AdminGate>{children}</AdminGate>
    </PortalAuthGate>
  );
}
