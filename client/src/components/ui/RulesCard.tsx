'use client';

import React from 'react';
import { ChevronDown } from 'lucide-react';
import { useIsPhone } from '@/lib/phone';
import { Card, CardHeading } from './Card';

/** Rules beside a form. On a phone they are folded away until someone wants them. */
export function RulesCard({ title, children }: { title: string; children: React.ReactNode }) {
  if (useIsPhone())
    return (
      <details className="card fx-fold">
        <summary>
          {title} <ChevronDown size={18} aria-hidden="true" />
        </summary>
        {children}
      </details>
    );
  return (
    <Card className="fx-panel">
      <CardHeading title={title} />
      {children}
    </Card>
  );
}
