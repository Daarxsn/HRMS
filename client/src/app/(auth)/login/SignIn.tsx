'use client';

import React from 'react';
import { isFalchion } from '@/lib/company';
import LoginClient from './LoginClient';
import PlainLogin from './PlainLogin';

/** Falchion Xeniaa has a screen of its own. Every other company gets the plain page. */
export default function SignIn() {
  return isFalchion ? <LoginClient /> : <PlainLogin />;
}
