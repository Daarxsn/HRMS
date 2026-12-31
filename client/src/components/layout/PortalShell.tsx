'use client';

import React, { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  CircleUserRound,
  ClipboardCheck,
  Clock3,
  Ellipsis,
  Fingerprint,
  Gauge,
  House,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  Plus,
  Search,
  Sun,
  Users,
} from 'lucide-react';
import { TIME_ZONE, zoneLabel } from '@/lib/zone';
import { company } from '@/lib/company';
import { useApp } from '@/lib/app-context';
import { isAdminUser, isSuperAdminUser } from '@/lib/auth-utils';
import { adminNav, employeeNav, type NavItem } from '@/lib/nav';
import { PHONE } from '@/lib/phone';
import { roleInfo } from '@/lib/role-info';
import { Avatar } from '@/components/ui/Avatar';
import { PageSkeletonLoader } from '@/components/ui/PageSkeletonLoader';
import { ConnectionNotice } from './ConnectionNotice';
import { CommandPalette } from './CommandPalette';
import { NotificationPopover } from './NotificationPopover';
import { PullToRefresh } from './PullToRefresh';
import { RequestSheet } from './RequestSheet';
import styles from './PortalShell.module.css';

function isNavItemActive(pathname: string, target: string, end = false) {
  if (end) return pathname === target;
  return (
    pathname === target || (target !== '/' && target !== '/admin' && pathname.startsWith(target))
  );
}

// Told apart from the administrator pages with the same names.
const MY_WORK_LABELS: Record<string, string> = {
  '/': 'My overview',
  '/attendance': 'My attendance',
  '/leave': 'My leave',
};

// Pages that belong to the person rather than to today's work sit in a second group.
const RECORD_PAGES = ['/documents', '/calendar', '/policies', '/ask', '/grievance'];
const ADMIN_RECORD_PAGES = ['/admin/settings', '/admin/audit', '/admin/calendar'];

// Where the menu marker last was. The staff and administrator pages each draw their own menu, so this
// lets the marker carry on from there.
let markerSeen: { top: number; height: number } | null = null;
let sectionSeen = '';

// The tabs on a phone in order, and which tab each other page is opened from.
const PHONE_TABS = ['/', '/attendance', '/leave', '/me'];
const ADMIN_TABS = [
  '/admin',
  '/admin/approvals',
  '/admin/team',
  '/admin/attendance',
  '/admin/more',
];
const PHONE_PARENT: Record<string, string> = {
  '/wfh': '/',
  '/out': '/',
  '/notifications': '/',
  '/profile': '/me',
  '/documents': '/me',
  '/calendar': '/me',
  '/policies': '/me',
  '/ask': '/me',
  '/grievance': '/me',
};
/** The page that Back leads to on a phone. Nothing for a tab. An administrator's other pages sit under More. */
function phoneParent(pathname: string, isAdmin: boolean): string | undefined {
  if (!isAdmin) return PHONE_PARENT[pathname];
  if (pathname === '/notifications') return '/admin';
  if (pathname.startsWith('/admin/hr/')) return '/admin/hr';
  if (ADMIN_TABS.includes(pathname) || pathname.startsWith('/admin/team/')) return undefined;
  return '/admin/more';
}
/** How far along a page is, from left to right, so the next one slides in from the correct side. */
function phonePlace(pathname: string, isAdmin: boolean): number {
  const parent = phoneParent(pathname, isAdmin);
  if (parent) return phonePlace(parent, isAdmin) + 0.5;
  return (isAdmin ? ADMIN_TABS : PHONE_TABS).findIndex((tab) =>
    isNavItemActive(pathname, tab, tab === '/' || tab === '/admin'),
  );
}
let phonePageSeen = '';
// Whether another page was open before this one. Kept here because the staff and administrator pages
// each draw their own frame.
let openedOn = '';
let cameFromApp = false;

const indiaTime = () =>
  new Date().toLocaleTimeString('en-IN', {
    timeZone: TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
  });

function OfficeClock({ href }: { href: string }) {
  const [time, setTime] = useState(indiaTime);
  useEffect(() => {
    const timer = setInterval(() => setTime(indiaTime()), 5000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Link href={href} className={styles.clock} title="Open attendance">
      <Clock3 size={15} aria-hidden="true" />
      <span className="sr-only">Open attendance, </span>
      <time>{time}</time>
      <small>{zoneLabel()}</small>
    </Link>
  );
}

export function PortalShell({ children }: { children?: React.ReactNode }) {
  const { user, signOut, notifications, refreshNotifications, theme, setTheme } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const router = useRouter();

  const isSuperAdmin = isSuperAdminUser(user);
  const isAdmin = isAdminUser(user);
  const pathname = usePathname() || '/';

  const nav = isAdmin
    ? adminNav.filter((item) => {
        if (item.to === '/admin/settings')
          return isSuperAdmin || user.capabilities?.includes('office_settings');
        if (item.to === '/admin/rules') return isSuperAdmin;
        if (item.to === '/admin/audit')
          return isSuperAdmin || user.capabilities?.includes('audit_trail');
        return true;
      })
    : employeeNav.filter((item) => item.to !== '/wfh' || user.wfh_enabled);
  // An administrator who also works as an employee or intern gets their own pages under "My work".
  const workNav: NavItem[] =
    isAdmin && user.worksAs
      ? employeeNav
          .filter((item) => item.to !== '/calendar' && (item.to !== '/wfh' || user.wfh_enabled))
          .map((item) => ({ ...item, label: MY_WORK_LABELS[item.to] || item.label }))
      : [];
  const punches = !isAdmin || Boolean(user.worksAs);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('fx_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('fx_sidebar_collapsed', String(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    setMobileOpen(false);
    setBellOpen(false);
    setCommandOpen(false);
    setRequestOpen(false);
  }, [pathname]);

  // Stacked tables on phones (audit F-10): copy each column header onto its cells as data-label so CSS can show "label: value" rows,
  // and keep explicit table roles because browsers drop table semantics once CSS changes the display type.
  useEffect(() => {
    const root = document.getElementById('main-content');
    if (!root) return;
    let raf = 0;
    const role = (el: Element, value: string) => {
      if (el.getAttribute('role') !== value) el.setAttribute('role', value);
    };
    const label = () => {
      raf = 0;
      root.querySelectorAll('table:not([data-map])').forEach((t) => {
        const heads = [...t.querySelectorAll('thead th')].map((h) => h.textContent?.trim() || '');
        if (!heads.length) return;
        t.setAttribute('data-stack', '');
        role(t, 'table');
        t.querySelectorAll('thead,tbody').forEach((g) => role(g, 'rowgroup'));
        t.querySelectorAll('tr').forEach((tr) => {
          role(tr, 'row');
          [...tr.children].forEach((cell, i) => {
            if (cell.tagName === 'TH') {
              role(cell, cell.closest('thead') ? 'columnheader' : 'rowheader');
              return;
            }
            role(cell, 'cell');
            if (
              (cell as HTMLTableCellElement).colSpan === 1 &&
              cell.getAttribute('data-label') !== heads[i]
            ) {
              cell.setAttribute('data-label', heads[i] || '');
            }
          });
        });
      });
    };
    const obs = new MutationObserver(() => {
      if (!raf) raf = requestAnimationFrame(label);
    });
    obs.observe(root, { childList: true, subtree: true });
    label();
    return () => {
      obs.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // One gold marker that travels to the page you open.
  const navRef = useRef<HTMLElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [marker, setMarker] = useState(markerSeen);
  const links = [...nav, ...workNav].map((item) => item.to).join();
  useLayoutEffect(() => {
    const menu = navRef.current;
    if (!menu) return;
    const place = () => {
      const el = menu.querySelector<HTMLElement>('.nav-active');
      const next = el ? { top: el.offsetTop, height: el.offsetHeight } : null;
      if (next?.top !== markerSeen?.top || next?.height !== markerSeen?.height) {
        markerSeen = next;
        setMarker(next);
      }
    };
    const before = markerSeen?.top;
    place();
    // The page arrives from the side the marker is heading for. Moving within a section stays still.
    const section = menu.querySelector('.nav-active')?.getAttribute('href') || pathname;
    const page = pageRef.current;
    if (
      page &&
      sectionSeen &&
      sectionSeen !== section &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const step = markerSeen && before !== undefined ? Math.sign(markerSeen.top - before) * 14 : 0;
      // On a phone the tabs sit side by side, so their pages do too.
      const side =
        phonePageSeen && window.matchMedia(PHONE).matches
          ? Math.sign(phonePlace(pathname, isAdmin) - phonePlace(phonePageSeen, isAdmin)) * 40
          : 0;
      page.animate(
        [
          { opacity: 0, transform: side ? `translateX(${side}px)` : `translateY(${step}px)` },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    }
    sectionSeen = section;
    phonePageSeen = pathname;
    // The links change height with the width of the window.
    const watch = new ResizeObserver(place);
    watch.observe(menu);
    return () => watch.disconnect();
  }, [pathname, sidebarCollapsed, links, isAdmin]);

  const [searchKeys, setSearchKeys] = useState('Ctrl K');
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setSearchKeys('⌘ K');
  }, []);

  const unreadBadge = notifications.unread > 9 ? '9+' : String(notifications.unread);

  const navLink = (item: NavItem) => {
    const Icon = item.icon;
    const active = isNavItemActive(pathname, item.to, item.to === '/' || item.to === '/admin');
    const unread = item.to === '/notifications' ? notifications.unread : 0;
    return (
      <Link
        key={item.to}
        href={item.to}
        className={`${styles.link} nav-link${active ? ' nav-active' : ''}`}
        aria-current={active ? 'page' : undefined}
        aria-label={unread > 0 ? `${item.label} ${unreadBadge} unread` : item.label}
        title={sidebarCollapsed ? item.label : undefined}
      >
        <Icon size={18} strokeWidth={1.8} />
        <span>{item.label}</span> {unread > 0 && <i aria-hidden="true">{unreadBadge}</i>}
      </Link>
    );
  };

  const records = isAdmin ? ADMIN_RECORD_PAGES : RECORD_PAGES;
  const groups: [string, NavItem[]][] = [
    ['', nav.filter((item) => !records.includes(item.to))],
    [isAdmin ? 'Workspace' : 'Company', nav.filter((item) => records.includes(item.to))],
    ['My work', workNav],
  ];
  const adminTabs: [string, string, React.ElementType][] = [
    ['/admin', 'Today', Gauge],
    ['/admin/approvals', 'Requests', ClipboardCheck],
    ['/admin/team', 'People', Users],
    ['/admin/attendance', 'Days', Clock3],
    ['/admin/more', 'More', Ellipsis],
  ];
  const staffTabs: [string, string, React.ElementType][] = [
    ['/', 'Home', House],
    ['/attendance', 'Days', Fingerprint],
    ['/leave', 'Leave', CalendarDays],
    ['/me', 'Me', CircleUserRound],
  ];
  const parent = phoneParent(pathname, isAdmin);
  const parentTab = parent && (phoneParent(parent, isAdmin) || parent);
  const tab = ([to, label, Icon]: [string, string, React.ElementType]) => {
    const here = isNavItemActive(pathname, to, to === '/' || to === '/admin');
    const active = here || parentTab === to;
    return (
      <Link
        key={to}
        href={to}
        className={`${styles.bottomItem}${active ? ` ${styles.isActive}` : ''}`}
        aria-current={here ? 'page' : active ? 'true' : undefined}
      >
        <Icon size={20} strokeWidth={active ? 2.1 : 1.8} />
        <span>{label}</span>
      </Link>
    );
  };
  // Back to where they came from; opened straight from a link or an alert, back to its tab.
  useEffect(() => {
    openedOn ||= pathname;
    if (pathname !== openedOn) cameFromApp = true;
  }, [pathname]);
  const role = roleInfo(user);
  const collapseLabel = sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar';

  return (
    <div
      className={`${styles.shell}${sidebarCollapsed ? ` ${styles.isCollapsed}` : ''}${parent ? ` ${styles.isInner}` : ''} app-shell`}
    >
      <a className={`${styles.skip} skip-link`} href="#main-content">
        Skip to main content
      </a>
      {mobileOpen && (
        <button
          className={styles.scrim}
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
        />
      )}
      <aside
        id="primary-navigation"
        className={`${styles.sidebar} sidebar${mobileOpen ? ` ${styles.isOpen}` : ''}`}
        aria-label="Primary navigation"
      >
        <div className={styles.brand}>
          <Link
            href={isAdmin ? '/admin' : '/'}
            className={`${styles.brandLink} workspace-chip`}
            aria-label={`${company.name} ${isAdmin ? role.label : 'People portal'}`}
          >
            <span className={styles.mark} data-brand-mark>
              <img src="/brand/mark.svg" alt="" />
            </span>
            <span className={styles.wordmark}>
              <b>{company.name}</b> <small>{isAdmin ? role.label : 'People portal'}</small>
            </span>
          </Link>
          <button
            className={`${styles.closeMenu} icon-button`}
            aria-label="Close menu"
            aria-expanded={mobileOpen}
            aria-controls="primary-navigation"
            onClick={() => setMobileOpen(false)}
          >
            <PanelLeftClose size={18} />
          </button>
        </div>
        <nav ref={navRef} className={`${styles.nav} main-nav`} aria-label="Workspace">
          {marker && (
            <span
              className={styles.marker}
              style={{ transform: `translateY(${marker.top}px)`, height: marker.height }}
              aria-hidden="true"
            />
          )}
          {groups.map(
            ([caption, items]) =>
              items.length > 0 && (
                <div key={caption || 'main'} className={styles.group}>
                  {caption && <div className={styles.caption}>{caption}</div>}
                  {items.map(navLink)}
                </div>
              ),
          )}
        </nav>
        <div className={styles.account}>
          <Link
            href="/profile"
            className={`${styles.person} nav-link`}
            aria-current={isNavItemActive(pathname, '/profile') ? 'page' : undefined}
            title={sidebarCollapsed ? 'My profile' : undefined}
          >
            <Avatar user={user} />
            <span className={styles.personText}>
              <b aria-hidden="true">{user.full_name}</b>
              <small>My profile</small>
            </span>
          </Link>
          <button
            className={`${styles.signOut} icon-button`}
            onClick={signOut}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={17} strokeWidth={1.8} />
          </button>
        </div>
      </aside>
      <main id="main-content" className={styles.main}>
        <header className={`${styles.topbar} topbar top-hub`}>
          {parent && (
            <Link
              href={parent}
              className={styles.back}
              onClick={(event) => {
                if (!cameFromApp) return;
                event.preventDefault();
                router.back();
              }}
            >
              <ChevronLeft size={22} aria-hidden="true" /> Back
            </Link>
          )}
          <button
            className={`${styles.openMenu} icon-button`}
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            aria-expanded={mobileOpen}
            aria-controls="primary-navigation"
          >
            <Menu size={20} />
          </button>
          <button
            type="button"
            className={`${styles.collapse} icon-button`}
            onClick={toggleSidebar}
            aria-label={collapseLabel}
            title={collapseLabel}
          >
            <PanelLeftClose size={18} />
          </button>
          <button
            className={styles.search}
            onClick={() => setCommandOpen(true)}
            aria-label={`Search pages and actions ${searchKeys}`}
          >
            <Search size={16} />
            <span>Search pages and actions</span> <kbd aria-hidden="true">{searchKeys}</kbd>
          </button>
          <span className={styles.spacer} />
          <OfficeClock href={punches ? '/attendance' : '/admin/attendance'} />
          <button
            className={`${styles.theme} icon-button`}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <div className={styles.bell}>
            <button
              className={`icon-button notification-button${bellOpen ? ' active' : ''}`}
              onClick={() => {
                if (window.matchMedia(PHONE).matches) router.push('/notifications');
                else setBellOpen((v) => !v);
              }}
              aria-label={
                notifications.unread > 0
                  ? `Notifications, ${notifications.unread} unread`
                  : 'Notifications'
              }
              aria-expanded={bellOpen}
            >
              <Bell size={18} />
              {notifications.unread > 0 && <span className={styles.bellDot} />}
            </button>
            {bellOpen && (
              <NotificationPopover
                close={() => setBellOpen(false)}
                refresh={refreshNotifications}
              />
            )}
          </div>
        </header>
        <ConnectionNotice />
        <div ref={pageRef} className={`${styles.page} page-wrap`}>
          <PullToRefresh onRefresh={() => void refreshNotifications()}>
            <Suspense fallback={<PageSkeletonLoader />}>{children}</Suspense>
          </PullToRefresh>
        </div>
        <nav className={`${styles.bottomNav} mobile-bottom-nav`} aria-label="Mobile navigation">
          {isAdmin ? (
            adminTabs.map(tab)
          ) : (
            <>
              {staffTabs.slice(0, 2).map(tab)}
              <button
                type="button"
                className={`${styles.bottomItem} ${styles.ask}`}
                onClick={() => setRequestOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={requestOpen}
              >
                <i aria-hidden="true">
                  <Plus size={22} strokeWidth={2.2} />
                </i>
                <span>Request</span>
              </button>
              {staffTabs.slice(2).map(tab)}
            </>
          )}
        </nav>
        {requestOpen && (
          <RequestSheet canWfh={Boolean(user.wfh_enabled)} close={() => setRequestOpen(false)} />
        )}
        {commandOpen && (
          <CommandPalette
            close={() => setCommandOpen(false)}
            theme={theme}
            setTheme={setTheme}
            isAdmin={isAdmin}
            nav={[
              ...nav,
              ...workNav,
              { to: '/profile', label: 'My profile', icon: CircleUserRound },
            ]}
            canWfh={Boolean(user.wfh_enabled)}
          />
        )}
      </main>
    </div>
  );
}
