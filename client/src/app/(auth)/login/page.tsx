'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/app-context';
import { isAdminUser } from '@/lib/auth-utils';
import LoginClient from './LoginClient';

export default function LoginPage() {
  const { user } = useApp() || {};
  const router = useRouter();

  useEffect(() => {
    if (user) {
      router.replace(isAdminUser(user) ? '/admin' : '/');
    }
  }, [user, router]);

  return <LoginClient />;
}
