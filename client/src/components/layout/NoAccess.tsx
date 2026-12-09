'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import styles from './NoAccess.module.css';

export function NoAccess() {
  return (
    <div className={`${styles.noAccess} no-access`}>
      <ShieldCheck size={30} />
      <h2>You don’t have access to this view.</h2>
      <p>Ask an administrator if you think this is a mistake.</p>
      <Link className="text-link" href="/">
        Back to overview <ArrowRight size={15} />
      </Link>
    </div>
  );
}
