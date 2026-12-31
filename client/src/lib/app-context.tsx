'use client';

import { createContext, useContext } from 'react';
import { todayLocal } from './api';
import type { CompanyRules, RuleBook } from './rules';

export interface AppContextValue {
  user: any;
  setUser: React.Dispatch<React.SetStateAction<any>>;
  /** Takes what the server answers to a sign-in: the person and the company's rules. */
  begin: (start: { user: any; rules: RuleBook }) => void;
  /** Hours, days off and leave: today's rules, and every version for other days. Null until signed in. */
  rules: { today: CompanyRules; book: RuleBook } | null;
  /** Reads the rules again, on the page that changes them. */
  /** Reads the rules again. A Super Admin also gets what an edit of them needs. */
  reloadRules: () => Promise<{ basis: string; begun: boolean }>;
  notify: (message: string, type?: string) => void;
  refresh: () => void;
  /** `notifications` is empty until loadNotifications has run; `unread` is always current. */
  notifications: { unread: number; notifications: any[]; loaded: boolean };
  /** Updates the unread count only, which is cheap. */
  refreshNotifications: () => Promise<void>;
  /** Loads the list as well. */
  loadNotifications: () => Promise<void>;
  theme: string;
  setTheme: (next: string) => void;
  /** Tells the server first; if that fails the person stays signed in and is told so. */
  signOut: () => Promise<void>;
  /** Today in India. Read it from here, never keep a copy: pages stay open past midnight. */
  today: string;
  currentDate: string;
}

export const AppContext = createContext<AppContextValue | null>(null);
export const useApp = (): any => useContext(AppContext);
/** Today in India, for code outside a component. */
export const getToday = () => todayLocal();
