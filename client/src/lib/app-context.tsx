'use client';

import { createContext, useContext } from 'react';
import { todayLocal } from './api';

export interface AppContextValue {
  user: any;
  setUser: React.Dispatch<React.SetStateAction<any>>;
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
