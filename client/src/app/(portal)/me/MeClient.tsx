'use client';

import React from 'react';
import Link from 'next/link';
import {
  Bell,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  CircleUserRound,
  FileText,
  LogOut,
  Moon,
  ReceiptText,
  ScrollText,
  ShieldAlert,
} from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { roleInfo } from '@/lib/role-info';
import { Avatar } from '@/components/ui/Avatar';
import { PageTitle } from '@/components/ui/PageTitle';
import styles from './me.module.css';

type Row = [string, string, React.ElementType];

const GROUPS: [string, Row[]][] = [
  [
    'Yours',
    [
      ['/documents?show=payslips', 'Payslips', ReceiptText],
      ['/documents?show=documents', 'Documents', FileText],
      ['/profile', 'My details', CircleUserRound],
    ],
  ],
  [
    'Company',
    [
      ['/calendar', 'Holidays', CalendarDays],
      ['/policies', 'Policies', ScrollText],
      ['/ask', 'Ask HR', CircleHelp],
      ['/grievance', 'Speak up', ShieldAlert],
    ],
  ],
];

/** The last tab on a phone: the person, and every page that is not one of the other tabs. */
export default function MeClient() {
  const { user, signOut, notifications, theme, setTheme } = useApp();
  const dark = theme === 'dark';
  const unread = Number(notifications?.unread || 0);
  return (
    <div className="fx-stack">
      <PageTitle title="Me" />
      <Link className={styles.person} href="/profile">
        <Avatar user={user} className={styles.photo} />
        <span>
          <b>{user.full_name}</b>
          <small>{user.position || user.title || roleInfo(user).label}</small>
        </span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>
      {GROUPS.map(([name, rows]) => (
        <section key={name} className="card" aria-label={name}>
          <ul className="fx-menu">
            {rows.map(([to, label, Icon]) => (
              <li key={to}>
                <Link href={to}>
                  <i aria-hidden="true">
                    <Icon size={19} />
                  </i>
                  <span>
                    <b>{label}</b>
                  </span>
                  <ChevronRight size={17} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="card" aria-label="This app">
        <ul className="fx-menu">
          <li>
            <Link href="/notifications">
              <i aria-hidden="true">
                <Bell size={19} />
              </i>
              <span>
                <b>Notifications</b>
              </span>
              {unread > 0 && <em>{unread} unread</em>}
              <ChevronRight size={17} aria-hidden="true" />
            </Link>
          </li>
          <li>
            <button
              type="button"
              role="switch"
              aria-checked={dark}
              onClick={() => setTheme(dark ? 'light' : 'dark')}
            >
              <i aria-hidden="true">
                <Moon size={19} />
              </i>
              <span>
                <b>Dark mode</b>
              </span>
              <span className={styles.switch} aria-hidden="true" />
            </button>
          </li>
        </ul>
      </section>
      <button type="button" className={`${styles.signOut} button button-soft`} onClick={signOut}>
        <LogOut size={17} aria-hidden="true" /> Sign out
      </button>
    </div>
  );
}
