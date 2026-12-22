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
  setTheme: React.Dispatch<React.SetStateAction<string>>;
  today: string;
  currentDate: string;
}

export const AppContext = createContext<AppContextValue | null>(null);
export const useApp = (): any => useContext(AppContext);
export const today = todayLocal();
export const getToday = () => todayLocal();
