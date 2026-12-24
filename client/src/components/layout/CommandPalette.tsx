'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  ArrowUpRight,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  CornerDownLeft,
  Fingerprint,
  House,
  Moon,
  Search,
  Sun,
  Users,
} from 'lucide-react';
import type { NavItem } from '@/lib/nav';
import styles from './CommandPalette.module.css';

// nav arrives already filtered by role and capability (same list as the sidebar), so the palette never offers a page the user cannot open.
export function CommandPalette({
  close,
  theme,
  setTheme,
  isAdmin,
  nav,
  canWfh,
}: {
  close: () => void;
  theme: string;
  setTheme: (next: string) => void;
  isAdmin: boolean;
  nav: NavItem[];
  canWfh: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname() || '/';
  const [queryText, setQueryText] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const actions: [string, string, React.ElementType][] = (
    (isAdmin
      ? [
          ['/admin/attendance', 'Open live attendance', Clock3],
          ['/admin/approvals', 'Review requests', ClipboardCheck],
          ['/admin/team', 'Manage people', Users],
          ['/admin/reports', 'Open reports', Activity],
        ]
      : [
          ['/attendance', 'Open today’s attendance', Fingerprint],
          ['/leave', 'Request time off', CalendarDays],
          ['/wfh', 'Request WFH', House],
          ['/out', 'Mark temporary exit', ArrowUpRight],
        ]) as [string, string, React.ElementType][]
  ).filter(([to]) => to !== '/wfh' || canWfh);

  const q = queryText.trim().toLowerCase();
  const filtered = nav.filter((item) => item.label.toLowerCase().includes(q));
  const filteredActions = actions.filter(([, label]) => label.toLowerCase().includes(q));
  const themeLabel = theme === 'dark' ? 'Use light appearance' : 'Use dark appearance';
  const showTheme = themeLabel.toLowerCase().includes(q);
  const noResults = !filteredActions.length && !filtered.length && !showTheme;

  const go = (to: string) => {
    router.push(to);
    close();
  };

  const flatItems = [
    ...filteredActions.map(
      ([to]) =>
        () =>
          go(to),
    ),
    ...filtered.map((item) => () => go(item.to)),
    ...(showTheme ? [() => setTheme(theme === 'dark' ? 'light' : 'dark')] : []),
  ];

  useEffect(() => {
    setSelectedIndex(0);
  }, [queryText]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (flatItems.length ? (prev + 1) % flatItems.length : 0));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) =>
          flatItems.length ? (prev - 1 + flatItems.length) % flatItems.length : 0,
        );
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (flatItems[selectedIndex]) {
          flatItems[selectedIndex]();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close, flatItems, selectedIndex]);

  let cursor = 0;
  const row = (
    key: string,
    label: string,
    Icon: React.ElementType,
    run: () => void,
    current = false,
  ) => {
    const idx = cursor++;
    const isSelected = selectedIndex === idx;
    return (
      <button
        className={isSelected ? styles.selected : ''}
        key={key}
        onClick={run}
        onMouseEnter={() => setSelectedIndex(idx)}
        aria-current={current ? 'page' : undefined}
      >
        <Icon size={18} aria-hidden="true" />
        <span>{label}</span>
        {current && <small>You are here</small>}
        {isSelected && <CornerDownLeft size={15} aria-hidden="true" />}
      </button>
    );
  };

  return (
    <div
      className={`${styles.overlay} command-overlay`}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div
        className={`${styles.palette} command-palette`}
        role="dialog"
        aria-modal="true"
        aria-label="HRMS command menu"
      >
        <div className={styles.head}>
          <Search size={20} aria-hidden="true" />
          <input
            autoFocus
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search pages and actions"
            aria-label="Search pages and actions"
          />
          <button type="button" onClick={close}>
            Close
          </button>
        </div>
        <div className={styles.results}>
          {noResults && <p>Nothing matches “{queryText.trim()}”.</p>}
          {filteredActions.length > 0 && (
            <section>
              <h2>Actions</h2>
              {filteredActions.map(([to, label, Icon]) => row(to, label, Icon, () => go(to)))}
            </section>
          )}
          {filtered.length > 0 && (
            <section>
              <h2>Pages</h2>
              {filtered.map((item) =>
                row(item.to, item.label, item.icon, () => go(item.to), pathname === item.to),
              )}
            </section>
          )}
          {showTheme && (
            <section>
              <h2>Appearance</h2>
              {row('theme', themeLabel, theme === 'dark' ? Sun : Moon, () =>
                setTheme(theme === 'dark' ? 'light' : 'dark'),
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
