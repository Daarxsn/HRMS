import React from 'react';
import { PortalAuthGate } from '@/components/layout/PortalAuthGate';

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <PortalAuthGate>{children}</PortalAuthGate>;
}
