'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bell,
  CalendarDays,
  ChevronDown,
  CircleUserRound,
  ClipboardCheck,
  Clock3,
  Command,
  Fingerprint,
  Gauge,
  House,
  LogOut,
  Menu,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  ShieldCheck,
  Sun,
  Users,
} from 'lucide-react';
import { assetUrl, initials, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { isAdminUser, isSuperAdminUser } from '@/lib/auth-utils';
import { adminNav, employeeNav, pageLabelFor, type NavItem } from '@/lib/nav';
import { roleInfo } from '@/lib/role-info';
import { IconLogo } from '@/components/ui/IconLogo';
import { PageSkeletonLoader } from '@/components/ui/PageSkeletonLoader';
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

  const [sideAvatarError, setSideAvatarError] = useState(false);
  const [topAvatarError, setTopAvatarError] = useState(false);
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

  const [clockTime, setClockTime] = useState(() =>
    new Date().toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    }),
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setClockTime(
        new Date().toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
        }),
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const userPhotoSrc = user?.profile_photo_available
    ? `${assetUrl('/account/profile/photo')}?v=${user.photo_version || '1'}`
    : user?.avatar_url || null;

  useEffect(() => {
    setSideAvatarError(false);
    setTopAvatarError(false);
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
      root.querySelectorAll('table').forEach((t) => {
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

  const navLink = (item: NavItem) => {
    const Icon = item.icon;
    const active = isNavItemActive(pathname, item.to, item.to === '/' || item.to === '/admin');
    return (
      <Link
        key={item.to}
        href={item.to}
        className={`nav-link${active ? ' nav-active' : ''}`}
        aria-current={active ? 'page' : undefined}
        aria-label={item.label}
        title={sidebarCollapsed ? item.label : undefined}
      >
        <Icon size={18} strokeWidth={1.8} />
        {!sidebarCollapsed && <span>{item.label}</span>}
      </Link>
    );
  };

  const pageName = pageLabelFor(pathname);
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

  return (
    <div className={`${styles.shell} app-shell`}>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      {mobileOpen && (
        <button
          className="mobile-scrim"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
        />
      )}
      <aside
        id="primary-navigation"
        className={`sidebar${sidebarCollapsed ? ' collapsed' : ''}${mobileOpen ? ' sidebar-open' : ''}`}
        aria-label="Primary navigation"
      >
        <div className="sidebar-brand">
          <Link
            href={isAdmin ? '/admin' : '/'}
            className="sidebar-brand-link"
            aria-label="Falchion Xeniaa People Portal"
          >
            <span className="brand-logo-wrap">
              <IconLogo />
            </span>
            {!sidebarCollapsed && (
              <span className="brand-wordmark">
                <b>Falchion Xeniaa</b>
                <small>
                  {isSuperAdmin ? 'SUPER ADMIN' : isAdmin ? 'ADMINISTRATOR' : 'PEOPLE PORTAL'}
                </small>
              </span>
            )}
          </Link>
          <button
            className="sidebar-collapse"
            aria-label="Close menu"
            aria-expanded={mobileOpen}
            aria-controls="primary-navigation"
            onClick={() => setMobileOpen(false)}
          >
            <PanelLeftClose size={17} />
          </button>
          <button
            type="button"
            className="sidebar-toggle-desktop icon-button"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={toggleSidebar}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <PanelLeftClose
              size={17}
              style={{
                transform: sidebarCollapsed ? 'rotate(180deg)' : 'none',
                transition: 'transform 0.2s ease',
              }}
            />
          </button>
        </div>
        <div className="workspace-chip" title="Falchion Xeniaa · Pune HQ">
          <span className="workspace-avatar">FX</span>
          {!sidebarCollapsed && (
            <span>
              <b>Falchion Xeniaa</b>
              <small>
                Pune · {isSuperAdmin ? 'Super Admin' : isAdmin ? 'Administrator' : 'People'}
              </small>
            </span>
          )}
          {!sidebarCollapsed && <ChevronDown size={14} />}
        </div>
        {!sidebarCollapsed && <div className="nav-caption">WORKSPACE</div>}
        <nav className="main-nav" aria-label="Workspace">
          {nav.map(navLink)}
          {workNav.length > 0 && (
            <>
              {!sidebarCollapsed && (
                <div className={`nav-caption ${styles.workCaption}`}>MY WORK</div>
              )}
              {workNav.map(navLink)}
            </>
          )}
        </nav>
        <div className="nav-bottom">
          {!sidebarCollapsed && <div className="nav-caption">ACCOUNT</div>}
          <Link
            href="/profile"
            className={`nav-link${isNavItemActive(pathname, '/profile') ? ' nav-active' : ''}`}
            aria-current={isNavItemActive(pathname, '/profile') ? 'page' : undefined}
            title={sidebarCollapsed ? 'My profile' : undefined}
          >
            <CircleUserRound size={18} strokeWidth={1.8} />
            {!sidebarCollapsed && <span>My profile</span>}
          </Link>
          <button
            className="nav-link nav-logout"
            onClick={logout}
            title={sidebarCollapsed ? 'Sign out' : undefined}
          >
            <LogOut size={18} strokeWidth={1.8} />
            {!sidebarCollapsed && <span>Sign out</span>}
          </button>
        </div>
        {!sidebarCollapsed && (
          <div className="sidebar-note">
            <div className="note-spark">
              <ShieldCheck size={16} />
            </div>
            <p>
              <b>Sovereign Privacy Architecture</b>
              <br />
              Presence is logged only on explicit check-in. Zero background tracking.
            </p>
          </div>
        )}
        <div className="sidebar-user" title={user.full_name}>
          <div
            className={`avatar avatar-sand${userPhotoSrc && !sideAvatarError ? ' avatar-with-photo' : ''}`}
          >
            {userPhotoSrc && !sideAvatarError ? (
              <img
                src={userPhotoSrc}
                alt=""
                loading="lazy"
                decoding="async"
                onError={() => setSideAvatarError(true)}
              />
            ) : (
              initials(user.full_name)
            )}
          </div>
          {!sidebarCollapsed && (
            <div className="user-lines">
              <b>{user.full_name}</b>
              <small>{roleInfo(user).fullLabel}</small>
            </div>
          )}
          {!sidebarCollapsed && (
            <button className="icon-button user-more" onClick={logout} title="Sign out">
              <MoreHorizontal size={19} />
            </button>
          )}
        </div>
      </aside>
      <main id="main-content" className={`main-shell${sidebarCollapsed ? ' collapsed' : ''}`}>
        <header className="topbar top-hub">
          <div className="topbar-left">
            <button
              className="mobile-menu icon-button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
              aria-controls="primary-navigation"
            >
              <Menu size={20} />
            </button>
            <button
              type="button"
              className="sidebar-toggle-btn icon-button"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              <PanelLeftClose
                size={18}
                style={{
                  transform: sidebarCollapsed ? 'rotate(180deg)' : 'none',
                  transition: 'transform 0.2s ease',
                }}
              />
            </button>
            <div className="topbar-breadcrumb" aria-label="Breadcrumb">
              <span className="crumb-segment">Falchion</span>
              <span className="crumb-divider">/</span>
              <span className="crumb-segment">{isAdmin ? 'Admin' : 'Portal'}</span>
              <span className="crumb-divider">/</span>
              <b className="crumb-current">{pageName}</b>
            </div>
          </div>

          <div className="topbar-right">
            <div className="top-quick-punch">
              <span className="top-quick-clock">
                <Clock3 size={13} /> {clockTime} IST
              </span>
              <Link href={punches ? '/attendance' : '/admin/attendance'} className="top-punch-btn">
                <Fingerprint size={13} /> <span>{punches ? 'Punch Desk' : 'Live Register'}</span>
              </Link>
            </div>
            <button
              className="command-trigger"
              onClick={() => setCommandOpen(true)}
              aria-label="Search"
            >
              <Command size={15} />
              <span>Search</span>
              <kbd aria-hidden="true">⌘ K</kbd>
            </button>
            <button
              className="icon-button theme-toggle"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className="notification-wrap">
              <button
                className={`icon-button notification-button${bellOpen ? ' active' : ''}`}
                onClick={() => setBellOpen((v) => !v)}
                aria-label="Notifications"
              >
                <Bell size={19} />
                {notifications.unread > 0 && <span className="notification-dot" />}
              </button>
              {bellOpen && (
                <NotificationPopover
                  close={() => setBellOpen(false)}
                  refresh={refreshNotifications}
                />
              )}
            </div>
            <Link
              href="/profile"
              className={`avatar avatar-top${userPhotoSrc && !topAvatarError ? ' avatar-with-photo' : ''}`}
              aria-label="My profile"
            >
              {userPhotoSrc && !topAvatarError ? (
                <img src={userPhotoSrc} alt="" onError={() => setTopAvatarError(true)} />
              ) : (
                <span aria-hidden="true">{initials(user.full_name)}</span>
              )}
            </Link>
          </div>
        </header>
        <div className="page-wrap">
          <Suspense fallback={<PageSkeletonLoader />}>{children}</Suspense>
        </div>
        <footer className="app-footer">
          <span>Falchion Xeniaa · People portal</span>
          <span>
            Built on trust <span className="footer-dot">·</span> {new Date().getFullYear()}
          </span>
        </footer>
        <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
          {mobileItems.map(([to, label, Icon]) => {
            const active = isNavItemActive(pathname, to, to === '/' || to === '/admin');
            return (
              <Link
                key={to}
                href={to}
                className={`mobile-bottom-item${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={18} />
                <span>{label}</span>
                {(to === '/notifications' || to === '/admin/approvals') &&
                  notifications.unread > 0 && (
                    <i>{notifications.unread > 9 ? '9+' : notifications.unread}</i>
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
