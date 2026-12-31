'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Banknote,
  ChevronRight,
  FileUser,
  Gauge,
  GraduationCap,
  Laptop,
  LockKeyhole,
  ScrollText,
  ShieldAlert,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { get, post } from '@/lib/api';
import { ContactModal, DocumentModal, HistoryModal } from '@/components/hr/EnterpriseShared';
import { Overview } from '@/components/hr/HrOverviewTab';
import { People } from '@/components/hr/HrPeopleTab';
import { Onboarding } from '@/components/hr/HrOnboardingTab';
import { Assets } from '@/components/hr/HrAssetsTab';
import { Policies } from '@/components/hr/HrPoliciesTab';
import { Offboarding } from '@/components/hr/HrOffboardingTab';
import { Security } from '@/components/hr/HrSecurityTab';
import { AdminLearningClaimsTab } from '@/components/hr/HrLearningTab';
import { AdminGrievancesTab } from '@/components/hr/HrGrievancesTab';
import { AdminLeaveEncashmentsTab } from '@/components/hr/HrEncashmentsTab';
import { PageTitle } from '@/components/ui/PageTitle';
import { useApp } from '@/lib/app-context';
import { useIsPhone } from '@/lib/phone';
import styles from './enterprise-hr.module.css';

const adminTabs = [
  ['overview', 'Overview'],
  ['people', 'Records'],
  ['onboarding', 'Onboarding'],
  ['assets', 'Assets'],
  ['policies', 'Policies'],
  ['learning', 'Learning claims'],
  ['grievances', 'Grievances'],
  ['encashments', 'Leave encashment'],
  ['offboarding', 'Offboarding'],
  ['security', 'Security'],
];

// On a phone the sections are a list, each with a line on what it holds.
const SECTIONS: Record<string, [string, React.ElementType]> = {
  overview: ['What needs attention', Gauge],
  people: ['Job history, contacts and documents', FileUser],
  onboarding: ['Tasks for new people', UserPlus],
  assets: ['Laptops, phones and other equipment', Laptop],
  policies: ['What staff have to read', ScrollText],
  learning: ['Course costs to pay back', GraduationCap],
  grievances: ['Concerns staff have raised', ShieldAlert],
  encashments: ['Earned leave paid out', Banknote],
  offboarding: ['People who are leaving', UserMinus],
  security: ['Sign-ins and access', LockKeyhole],
};

const VALID_TABS = adminTabs.map(([key]) => key);

// Each tab loads only what it shows, when it is opened: the security summary alone reads a week of
// audit entries, and every read is billed.
const SOURCES: Record<string, () => Promise<any>> = {
  overview: () => get('/enterprise/admin/overview'),
  people: async () => (await get('/admin/users')).users || [],
  assets: async () => (await get('/enterprise/admin/assets')).assets || [],
  policies: async () => (await get('/enterprise/admin/policies')).policies || [],
  separations: async () => (await get('/enterprise/admin/separations')).separations || [],
  security: () => get('/enterprise/admin/security'),
  readiness: () => get('/enterprise/admin/readiness'),
};
// The tabs not listed here load their own data.
const TAB_NEEDS: Record<string, string[]> = {
  overview: ['overview', 'readiness'],
  people: ['people'],
  onboarding: ['people'],
  assets: ['assets', 'people'],
  policies: ['policies'],
  offboarding: ['separations', 'people'],
  security: ['security', 'people', 'readiness'],
};

export default function EnterpriseHrClient() {
  // [[...subTab]] route: the param arrives as an array (or undefined on /admin/hr itself).
  const rawTab = (useParams() as { subTab?: string | string[] } | null)?.subTab;
  const subTab = Array.isArray(rawTab) ? rawTab[0] : rawTab;
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchTab = searchParams?.get('tab');

  const resolveTab = () => {
    if (subTab && VALID_TABS.includes(subTab)) return subTab;
    if (searchTab && VALID_TABS.includes(searchTab)) return searchTab;
    return 'overview';
  };

  const [tab, setTabState] = useState(resolveTab);
  const isPhone = useIsPhone();
  const menu = isPhone && !subTab && !searchTab;

  // On narrower screens the tab bar scrolls sideways: keep the open tab in sight.
  useEffect(() => {
    const el = document.getElementById('hr-tab-' + tab);
    const bar = el?.parentElement;
    if (!el || !bar) return;
    const left = el.offsetLeft - bar.offsetLeft;
    if (left < bar.scrollLeft || left + el.offsetWidth > bar.scrollLeft + bar.clientWidth)
      bar.scrollLeft = left - (bar.clientWidth - el.offsetWidth) / 2;
  }, [tab]);

  useEffect(() => {
    setTabState(resolveTab());
  }, [subTab, searchTab]);

  const setTab = (nextTab: string) => {
    setTabState(nextTab);
    // Query string, not a path segment: a changed path param remounts the page (new segment key) and
    // drops the tabs already loaded, a changed query string does not.
    router.push(`/admin/hr?tab=${nextTab}`);
  };

  // Old path-style links (/admin/hr/<tab>) are served by the catch-all route; move them to the canonical form.
  useEffect(() => {
    if (subTab && VALID_TABS.includes(subTab)) {
      router.replace(`/admin/hr?tab=${subTab}`);
    }
  }, [subTab, router]);

  const [data, setData] = useState<any>({}),
    [error, setError] = useState(''),
    [selectedId, setSelectedId] = useState(''),
    [lifecycle, setLifecycle] = useState<any>(null),
    [lifecycleError, setLifecycleError] = useState(''),
    [saving, setSaving] = useState(false),
    [modal, setModal] = useState<string | null>(null);
  const { notify } = useApp();
  const people = data.people || [];
  const tabReady = (TAB_NEEDS[tab] || []).every((key) => data[key] !== undefined);

  // What has been asked for and not since invalidated. A change bumps the generation, so an answer
  // from before the change cannot overwrite one from after it.
  const requested = useRef(new Set<string>());
  const generation = useRef(0);
  // The tab open now, which may not be the one a slow save was started from.
  const openTab = useRef(tab);

  const load = async () => {
    setError('');
    const current = generation.current;
    await Promise.all(
      (TAB_NEEDS[openTab.current] || [])
        .filter((key) => !requested.current.has(key))
        .map(async (key) => {
          requested.current.add(key);
          try {
            const value = await SOURCES[key]();
            if (current !== generation.current) return;
            setData((all: any) => ({ ...all, [key]: value }));
            if (key === 'people') setSelectedId((id) => id || value[0]?.id || '');
          } catch (e: any) {
            if (current !== generation.current) return;
            requested.current.delete(key);
            setError(e.message || 'Could not load HR operations.');
          }
        }),
    );
  };

  /** After a change: refresh this tab now, and every other tab when it is next opened. */
  const reload = async () => {
    generation.current += 1;
    requested.current.clear();
    lifecycleFor.current = '';
    const needs = TAB_NEEDS[openTab.current] || [];
    setData((all: any) => Object.fromEntries(needs.map((key) => [key, all[key]])));
    await load();
  };

  const lifecycleRequest = useRef(0);
  const lifecycleFor = useRef('');
  const loadLifecycle = async (id: string) => {
    const requestId = ++lifecycleRequest.current;
    lifecycleFor.current = id;
    setLifecycleError('');
    if (!id) {
      setLifecycle(null);
      return;
    }
    setLifecycle(null);
    try {
      const result = await get('/enterprise/admin/employees/' + id + '/lifecycle');
      if (requestId === lifecycleRequest.current) setLifecycle(result);
    } catch (e: any) {
      if (requestId === lifecycleRequest.current) {
        setLifecycle(null);
        lifecycleFor.current = '';
        setLifecycleError(e.message || 'This record could not be loaded.');
      }
    }
  };

  useEffect(() => {
    openTab.current = tab;
    if (!menu) void load();
  }, [tab, menu]);

  useEffect(() => {
    if (tab === 'people' && selectedId && lifecycleFor.current !== selectedId)
      loadLifecycle(selectedId);
  }, [selectedId, tab]);

  // One change at a time, so a second click cannot save the same thing twice.
  const acting = useRef(false);
  const act = async (fn: () => Promise<any>) => {
    if (acting.current) return;
    acting.current = true;
    setSaving(true);
    try {
      await fn();
      notify('Saved.');
      await reload();
      if (openTab.current === 'people' && selectedId) await loadLifecycle(selectedId);
      setModal(null);
    } catch (e: any) {
      notify(e.message || 'That could not be saved. Try again.', 'error');
    } finally {
      acting.current = false;
      setSaving(false);
    }
  };

  // Tab pattern: roving tabindex, arrows move focus, Enter/Space (native button) opens the tab.
  const onTabKey = (e: React.KeyboardEvent) => {
    const i = adminTabs.findIndex(([k]) => k === tab);
    const to = (
      { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: adminTabs.length - 1 } as Record<
        string,
        number
      >
    )[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const focused = adminTabs.findIndex(
      ([k]) => document.getElementById('hr-tab-' + k) === document.activeElement,
    );
    const from = focused < 0 ? i : focused;
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? adminTabs.length - 1
          : (from + (e.key === 'ArrowRight' ? 1 : -1) + adminTabs.length) % adminTabs.length;
    document.getElementById('hr-tab-' + adminTabs[next][0])?.focus();
  };

  if (menu)
    return (
      <div className="fx-stack enterprise-page">
        <PageTitle title="HR operations" />
        <section className="card" aria-label="HR operations sections">
          <ul className="fx-menu">
            {adminTabs.map(([key, label]) => {
              const [about, Icon] = SECTIONS[key];
              return (
                <li key={key}>
                  <Link href={`/admin/hr?tab=${key}`}>
                    <i aria-hidden="true">
                      <Icon size={19} />
                    </i>
                    <span>
                      <b>{label}</b>
                      <small>{about}</small>
                    </span>
                    <ChevronRight size={17} aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    );

  return (
    <div className="fx-stack enterprise-page">
      <PageTitle title={isPhone ? adminTabs.find(([key]) => key === tab)![1] : 'HR operations'} />
      {!isPhone && (
        <div
          className={styles.tabs}
          role="tablist"
          aria-label="HR operations sections"
          onKeyDown={onTabKey}
        >
          {adminTabs.map(([key, label]) => (
            <button
              key={key}
              id={'hr-tab-' + key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              aria-controls="hr-tabpanel"
              tabIndex={tab === key ? 0 : -1}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div
        role={isPhone ? undefined : 'tabpanel'}
        id="hr-tabpanel"
        aria-labelledby={isPhone ? undefined : 'hr-tab-' + tab}
        className="fx-stack"
      >
        {!tabReady &&
          (error ? (
            <section className="card admin-empty-recovery" role="alert">
              <b>This section could not be loaded</b>
              <span>{error}</span>
              <button className="button button-soft" onClick={() => void load()}>
                Try again
              </button>
            </section>
          ) : (
            <div className="loading-panel" role="status">
              <span className="spinner" /> Loading…
            </div>
          ))}
        {tabReady && tab === 'overview' && (
          <Overview
            data={data}
            readiness={data.readiness}
            onOpenPerson={(id) => {
              setSelectedId(id);
              setTab('people');
            }}
          />
        )}
        {tabReady && tab === 'people' && (
          <People
            people={people}
            selectedId={selectedId}
            setSelectedId={setSelectedId}
            lifecycle={lifecycle}
            error={lifecycleError}
            retry={() => void loadLifecycle(selectedId)}
            openHistory={() => setModal('history')}
            openContact={() => setModal('contact')}
            openDocument={() => setModal('document')}
          />
        )}
        {tabReady && tab === 'onboarding' && <Onboarding people={people} runAction={act} />}
        {tabReady && tab === 'assets' && (
          <Assets assets={data.assets || []} people={people} runAction={act} />
        )}
        {tabReady && tab === 'policies' && (
          <Policies policies={data.policies || []} runAction={act} />
        )}
        {tab === 'learning' && <AdminLearningClaimsTab runAction={act} />}
        {tab === 'grievances' && <AdminGrievancesTab runAction={act} />}
        {tab === 'encashments' && <AdminLeaveEncashmentsTab runAction={act} />}
        {tabReady && tab === 'offboarding' && (
          <Offboarding
            rows={data.separations || []}
            people={people}

            runAction={act}
          />
        )}
        {tabReady && tab === 'security' && (
          <Security
            security={data.security}
            people={people}
            readiness={data.readiness}

            runAction={act}
          />
        )}
      </div>
      {modal === 'history' && (
        <HistoryModal
          employee={lifecycle?.employee}
          save={(body) =>
            act(() => post('/enterprise/admin/employees/' + selectedId + '/history', body))
          }
          busy={saving}
          close={() => setModal(null)}
        />
      )}
      {modal === 'contact' && (
        <ContactModal
          save={(body) =>
            act(() =>
              post('/enterprise/admin/employees/' + selectedId + '/emergency-contacts', body),
            )
          }
          busy={saving}
          close={() => setModal(null)}
        />
      )}
      {modal === 'document' && (
        <DocumentModal
          save={(form) =>
            act(() => post('/enterprise/admin/employees/' + selectedId + '/documents', form))
          }
          busy={saving}
          close={() => setModal(null)}
        />
      )}
    </div>
  );
}
