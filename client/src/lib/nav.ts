import {
  Activity,
  Bell,
  BriefcaseBusiness,
  Calendar,
  CalendarCheck,
  CalendarDays,
  CircleHelp,
  ClipboardCheck,
  Clock3,
  FileText,
  Gauge,
  House,
  Scale,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
  ArrowUpRight,
} from 'lucide-react';
import type React from 'react';

export interface NavItem {
  to: string;
  label: string;
  icon: React.ElementType;
}

export const employeeNav: NavItem[] = [
  { to: '/', label: 'Overview', icon: Gauge },
  { to: '/attendance', label: 'Attendance', icon: Clock3 },
  { to: '/leave', label: 'Leave & time off', icon: CalendarDays },
  { to: '/wfh', label: 'Work from home', icon: House },
  { to: '/out', label: 'Out of office', icon: ArrowUpRight },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/documents', label: 'My documents', icon: FileText },
  { to: '/calendar', label: 'Holiday calendar', icon: Calendar },
  { to: '/policies', label: 'Policy center', icon: FileText },
  { to: '/ask', label: 'Ask HR', icon: CircleHelp },
  { to: '/grievance', label: 'Speak-Up & Grievance', icon: ShieldAlert },
];

export const adminNav: NavItem[] = [
  { to: '/admin', label: 'Overview', icon: Gauge },
  { to: '/admin/team', label: 'People', icon: Users },
  { to: '/admin/hr', label: 'HR operations', icon: BriefcaseBusiness },
  { to: '/admin/attendance', label: 'Attendance', icon: Clock3 },
  { to: '/admin/approvals', label: 'Requests', icon: ClipboardCheck },
  { to: '/admin/reports', label: 'Reports', icon: Activity },
  { to: '/admin/month-end', label: 'Month-end', icon: CalendarCheck },
  { to: '/admin/settings', label: 'Office settings', icon: Settings },
  { to: '/admin/rules', label: 'Company rules', icon: Scale },
  { to: '/admin/audit', label: 'Audit trail', icon: ShieldCheck },
  { to: '/admin/calendar', label: 'Holiday calendar', icon: Calendar },
];

// Breadcrumb label comes from the requested route (longest match, so /admin/team/12 reads People), not from what the user may open:
// a denied or unknown page must not claim to be Overview.
export const allNavEntries = [...adminNav, ...employeeNav, { to: '/profile', label: 'My profile' }];

export function pageLabelFor(pathname: string) {
  const p = pathname.replace(/\/+$/, '') || '/';
  const hit = allNavEntries
    .filter((i) => p === i.to || (i.to !== '/' && i.to !== '/admin' && p.startsWith(i.to + '/')))
    .sort((x, y) => y.to.length - x.to.length)[0];
  return hit?.label || 'Page not found';
}
