'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  Command,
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
        <div className="command-head">
          <Command size={18} />
          <input
            autoFocus
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search pages and actions…"
            aria-label="Search pages and actions"
          />
          <kbd>ESC</kbd>
        </div>
        <div className="command-results">
          {noResults && (
            <div className="command-empty">
              <Search size={18} />
              <span>Nothing matches “{queryText.trim()}”.</span>
            </div>
          )}
          {filteredActions.length > 0 && (
            <div className="command-section">
              <span>QUICK ACTIONS</span>
              {filteredActions.map(([to, label, Icon]) => {
                const idx = cursor++;
                const isSelected = selectedIndex === idx;
                return (
                  <button
                    className={`command-item${isSelected ? ' selected' : ''}`}
                    key={to}
                    onClick={() => go(to)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                  >
                    <span className="command-item-icon">
                      <Icon size={16} />
                    </span>
                    <span>{label}</span>
                    <ArrowRight size={14} />
                  </button>
                );
              })}
            </div>
          )}
          {filtered.length > 0 && (
            <div className="command-section">
              <span>NAVIGATE</span>
              {filtered.map((item) => {
                const idx = cursor++;
                const isSelected = selectedIndex === idx;
                const Icon = item.icon;
                return (
                  <button
                    className={`command-item${pathname === item.to ? ' active' : ''}${isSelected ? ' selected' : ''}`}
                    key={item.to}
                    onClick={() => go(item.to)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                  >
                    <span className="command-item-icon">
                      <Icon size={16} />
                    </span>
                    <span>{item.label}</span>
                    <ArrowRight size={14} />
                  </button>
                );
              })}
            </div>
          )}
          {showTheme && (
            <div className="command-section">
              <span>PREFERENCES</span>
              {(() => {
                const idx = cursor++;
                const isSelected = selectedIndex === idx;
                return (
                  <button
                    className={`command-item${isSelected ? ' selected' : ''}`}
                    onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                    onMouseEnter={() => setSelectedIndex(idx)}
                  >
                    <span className="command-item-icon">
                      {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                    </span>
                    <span>{themeLabel}</span>
                    <kbd>{theme === 'dark' ? 'LIGHT' : 'DARK'}</kbd>
                  </button>
                );
              })()}
            </div>
          )}
        </div>
        <div className="command-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> navigate
          </span>
          <span>
            <kbd>↵</kbd> select
          </span>
          <span>
            <kbd>esc</kbd> close
          </span>
        </div>
      </div>
    </div>
  );
}
