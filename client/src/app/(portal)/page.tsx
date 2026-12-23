'use client';

import React from 'react';
import EmployeeHomeClient from './EmployeeHomeClient';

// Only admins who also work as staff reach this page: PortalAuthGate sends the others to /admin before the shell renders.
export default function HomePage() {
  return <EmployeeHomeClient />;
}
