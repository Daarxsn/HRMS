'use client';

import React, { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bell,
  CalendarDays,
  CircleUserRound,
  ClipboardCheck,
  Clock3,
  Fingerprint,
  Gauge,
  House,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  Search,
  Sun,
  Users,
} from 'lucide-react';
import { assetUrl, initials, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { isAdminUser, isSuperAdminUser } from '@/lib/auth-utils';
import { adminNav, employeeNav, type NavItem } from '@/lib/nav';
import { roleInfo } from '@/lib/role-info';
import { PageSkeletonLoader } from '@/components/ui/PageSkeletonLoader';
import { ConnectionNotice } from './ConnectionNotice';
import { CommandPalette } from './CommandPalette';
import { NotificationPopover } from './NotificationPopover';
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
const RECORD_PAGES = ['/documents', '/calendar', '/policies', '/grievance'];
const ADMIN_RECORD_PAGES = ['/admin/settings', '/admin/audit', '/admin/calendar'];

const indiaTime = () =>
  new Date().toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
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
      <small>IST</small>
    </Link>
  );
}

export function PortalShell({ children }: { children?: React.ReactNode }) {
  const { user, setUser, notifications, refreshNotifications, theme, setTheme } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  const isSuperAdmin = isSuperAdminUser(user);
  const isAdmin = isAdminUser(user);
  const pathname = usePathname() || '/';

  const nav = isAdmin
    ? adminNav.filter((item) => {
        if (item.to === '/admin/settings')
          return isSuperAdmin || user.capabilities?.includes('office_settings');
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

  const logout = async () => {
    try {
      await post('/auth/logout');
    } catch {}
    setUser(null);
  };

  const [photoError, setPhotoError] = useState(false);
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

  const userPhotoSrc = user?.profile_photo_available
    ? `${assetUrl('/account/profile/photo')}?v=${user.photo_version || '1'}`
    : user?.avatar_url || null;

  useEffect(() => {
    setPhotoError(false);
  }, [user?.photo_version, user?.avatar_url, user?.profile_photo_available]);

  useEffect(() => {
    setMobileOpen(false);
    setBellOpen(false);
    setCommandOpen(false);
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
  const [marker, setMarker] = useState<{ top: number; height: number } | null>(null);
  const links = [...nav, ...workNav].map((item) => item.to).join();
  useLayoutEffect(() => {
    const el = navRef.current?.querySelector<HTMLElement>('.nav-active');
    setMarker(el ? { top: el.offsetTop, height: el.offsetHeight } : null);
  }, [pathname, sidebarCollapsed, links]);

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
  const mobileItems: [string, string, React.ElementType][] = isAdmin
    ? [
        ['/admin', 'Overview', Gauge],
        ['/admin/attendance', 'Attendance', Clock3],
        ['/admin/approvals', 'Requests', ClipboardCheck],
        ['/admin/team', 'People', Users],
        ['/profile', 'Profile', CircleUserRound],
      ]
    : [
        ['/', 'Home', House],
        ['/attendance', 'Attendance', Fingerprint],
        ['/leave', 'Leave', CalendarDays],
        ['/notifications', 'Alerts', Bell],
        ['/profile', 'Profile', CircleUserRound],
      ];
  const role = roleInfo(user);
  const collapseLabel = sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar';

  return (
    <div className={`${styles.shell}${sidebarCollapsed ? ` ${styles.isCollapsed}` : ''} app-shell`}>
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
            aria-label={`Falchion Xeniaa ${isAdmin ? role.label : 'People portal'}`}
          >
            <span className={styles.mark}>
              <img src="/falchion-xeniaa-mark.svg" alt="" />
            </span>
            <span className={styles.wordmark}>
              <b>Falchion Xeniaa</b> <small>{isAdmin ? role.label : 'People portal'}</small>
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
            <span className="avatar">
              {userPhotoSrc && !photoError ? (
                <img src={userPhotoSrc} alt="" onError={() => setPhotoError(true)} />
              ) : (
                <span aria-hidden="true">{initials(user.full_name)}</span>
              )}
            </span>
            <span className={styles.personText}>
              <b aria-hidden="true">{user.full_name}</b>
              <small>My profile</small>
            </span>
          </Link>
          <button
            className={`${styles.signOut} icon-button`}
            onClick={logout}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={17} strokeWidth={1.8} />
          </button>
        </div>
      </aside>
      <main id="main-content" className={styles.main}>
        <header className={`${styles.topbar} topbar top-hub`}>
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
            className="icon-button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <div className={styles.bell}>
            <button
              className={`icon-button notification-button${bellOpen ? ' active' : ''}`}
              onClick={() => setBellOpen((v) => !v)}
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
        <div className={`${styles.page} page-wrap`}>
          <Suspense fallback={<PageSkeletonLoader />}>{children}</Suspense>
        </div>
        <nav className={`${styles.bottomNav} mobile-bottom-nav`} aria-label="Mobile navigation">
          {mobileItems.map(([to, label, Icon]) => {
            const active = isNavItemActive(pathname, to, to === '/' || to === '/admin');
            return (
              <Link
                key={to}
                href={to}
                className={`${styles.bottomItem}${active ? ` ${styles.isActive}` : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={20} strokeWidth={active ? 2.1 : 1.8} />
                <span>{label}</span>
                {/* Unread notifications only. Requests has no number: this is not how many wait. */}
                {to === '/notifications' && notifications.unread > 0 && (
                  <i>
                    {unreadBadge}
                    <span className="sr-only"> unread</span>
                  </i>
                )}
              </Link>
            );
          })}
        </nav>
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
