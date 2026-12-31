'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight, CalendarDays, ChevronRight, ClipboardPen, House, Timer } from 'lucide-react';
import { Drawer } from '@/components/ui/Drawer';

/** Everything a person can ask for, behind the middle tab. Each opens its own page and form. */
export function RequestSheet({ canWfh, close }: { canWfh: boolean; close: () => void }) {
  const choices: [string, string, string, React.ElementType][] = [
    ['/leave?ask=leave', 'Leave', 'Casual, sick, earned and more', CalendarDays],
    ['/wfh?ask=wfh', 'Work from home', 'Plan a remote day', House],
    ['/out', 'Out of office', 'Step out for a short time', ArrowUpRight],
    ['/attendance?ask=correction', 'Correction', 'Fix a check-in or check-out', ClipboardPen],
    ['/attendance?ask=flex', 'Flexible start', 'Start later one day', Timer],
  ];
  return (
    <Drawer isOpen onClose={close} title="Make a request" closeLabel="Close">
      <ul className="fx-menu">
        {choices
          .filter(([to]) => canWfh || !to.startsWith('/wfh'))
          .map(([to, label, detail, Icon]) => (
            <li key={to}>
              <Link href={to} onClick={close}>
                <i aria-hidden="true">
                  <Icon size={19} />
                </i>
                <span>
                  <b>{label}</b>
                  <small>{detail}</small>
                </span>
                <ChevronRight size={17} aria-hidden="true" />
              </Link>
            </li>
          ))}
      </ul>
    </Drawer>
  );
}
