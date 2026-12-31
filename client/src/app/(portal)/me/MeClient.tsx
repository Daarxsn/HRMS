'use client';

import React from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowUpRight,
  Bell,
  BriefcaseBusiness,
  CalendarCheck,
  CalendarDays,
  CalendarHeart,
  ChevronRight,
  CircleHelp,
  CircleUserRound,
  FileText,
  Fingerprint,
  House,
  Laptop,
  LogOut,
  Moon,
  ReceiptText,
  ScrollText,
  Scale,
  Settings,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { isAdminUser, isSuperAdminUser } from '@/lib/auth-utils';
import { roleInfo } from '@/lib/role-info';
import { Avatar } from '@/components/ui/Avatar';
import { PageTitle } from '@/components/ui/PageTitle';
import styles from './me.module.css';

type Row = [string, string, React.ElementType];
type Group = [string, Row[]];

const GROUPS: Group[] = [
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

/** Everything an administrator can open that is not a tab, and their own pages if they also work here. */
function adminGroups(user: any): Group[] {
  const may = (what: string) => isSuperAdminUser(user) || user.capabilities?.includes(what);
  const office: Row[] = [
    ['/admin/hr', 'HR operations', BriefcaseBusiness],
    ['/admin/reports', 'Reports', Activity],
    ['/admin/month-end', 'Month-end', CalendarCheck],
    ['/admin/calendar', 'Holidays', CalendarDays],
  ];
  if (may('office_settings')) office.push(['/admin/settings', 'Office settings', Settings]);
  if (isSuperAdminUser(user)) office.push(['/admin/rules', 'Company rules', Scale]);
  if (may('audit_trail')) office.push(['/admin/audit', 'Audit trail', ShieldCheck]);
  if (!user.worksAs) return [['Office', office]];
  const mine: Row[] = [
    ['/', 'My overview', House],
    ['/attendance', 'My attendance', Fingerprint],
    ['/leave', 'My leave', CalendarHeart],
    ['/out', 'Out of office', ArrowUpRight],
    ['/documents', 'My payslips and documents', ReceiptText],
    ['/policies', 'Policies', ScrollText],
    ['/ask', 'Ask HR', CircleHelp],
    ['/grievance', 'Speak up', ShieldAlert],
  ];
  if (user.wfh_enabled) mine.splice(3, 0, ['/wfh', 'Work from home', Laptop]);
  return [
    ['Office', office],
    ['My work', mine],
  ];
}

/**
 * The last tab on a phone, Me for staff and More for administrators: the person, and every page that
 * is not one of the other tabs.
 */
export default function MeClient() {
  const { user, signOut, notifications, theme, setTheme } = useApp();
  const isAdmin = isAdminUser(user);
  const groups = isAdmin ? adminGroups(user) : GROUPS;
  const dark = theme === 'dark';
  const unread = Number(notifications?.unread || 0);
  return (
    <div className="fx-stack">
      <PageTitle title={isAdmin ? 'More' : 'Me'} />
      <Link className={styles.person} href="/profile">
        <Avatar user={user} className={styles.photo} />
        <span>
          <b>{user.full_name}</b>
          <small>
            {(isAdmin
              ? [user.position, user.title].find((job) => job && job !== 'Employee')
              : user.position || user.title) || roleInfo(user).label}
          </small>
        </span>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>
      {groups.map(([name, rows]) => (
        <section key={name} className="card" aria-label={name}>
          {isAdmin && groups.length > 1 && <h2 className={styles.group}>{name}</h2>}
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
