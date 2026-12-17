'use client';

import React from 'react';
import EmployeeHomeClient from './EmployeeHomeClient';

// Admins never reach this page: PortalAuthGate sends them from / to /admin before the shell renders.
export default function HomePage() {
  return <EmployeeHomeClient />;
}
