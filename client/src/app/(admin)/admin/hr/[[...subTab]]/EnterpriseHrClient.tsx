'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  Activity,
  BriefcaseBusiness,
  CalendarClock,
  Check,
  FileText,
  GraduationCap,
  Laptop,
  LockKeyhole,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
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
import styles from './enterprise-hr.module.css';

const adminTabs: [string, string, React.ElementType][] = [
  ['overview', 'Command center', Activity],
  ['people', 'Lifecycle', Users],
  ['onboarding', 'Onboarding', Check],
  ['assets', 'Assets', Laptop],
  ['policies', 'Policies', FileText],
  ['learning', 'L&D Claims', GraduationCap],
  ['grievances', 'Grievances & PoSH', ShieldAlert],
  ['encashments', 'EL Encashments', CalendarClock],
  ['offboarding', 'Offboarding', BriefcaseBusiness],
  ['security', 'Security', LockKeyhole],
];

const VALID_TABS = [
  'overview',
  'people',
  'onboarding',
  'assets',
  'policies',
  'learning',
  'grievances',
  'encashments',
  'offboarding',
  'security',
];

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
    [modal, setModal] = useState<string | null>(null),
    [notice, setNotice] = useState('');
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
        setNotice(e.message || 'Could not load employee lifecycle.');
      }
    }
  };

  useEffect(() => {
    openTab.current = tab;
    void load();
  }, [tab]);

  useEffect(() => {
    if (tab === 'people' && selectedId && lifecycleFor.current !== selectedId)
      loadLifecycle(selectedId);
  }, [selectedId, tab]);

  // Keep the active tab visible when the strip scrolls sideways (narrow screens, last tabs).
  useEffect(() => {
    document
      .getElementById('hr-tab-' + tab)
      ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [tab, data]);

  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(''), 3500);
      return () => clearTimeout(t);
    }
  }, [notice]);

  const act = async (fn: () => Promise<any>) => {
    try {
      await fn();
      setNotice('Saved successfully.');
      await reload();
      if (openTab.current === 'people' && selectedId) await loadLifecycle(selectedId);
      setModal(null);
    } catch (e: any) {
      setNotice(e.message || 'Could not complete the action.');
    }
  };

  const activePeople =
    data.overview?.headcount?.active ??
    data.people?.filter((person: any) => person.status === 'ACTIVE').length;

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

  return (
    <div className={`${styles.page} enterprise-page`}>
      <section className={`${styles.hero} enterprise-hero`}>
        <div>
          <div className="eyebrow">ENTERPRISE OPERATIONS · WORKFORCE INTELLIGENCE</div>
          <h1>People operations, in one place.</h1>
          <p>
            Lifecycle records, onboarding, workforce intelligence, assets, policies, offboarding and
            security — designed as one operating layer.
          </p>
        </div>
        <div className="enterprise-hero-meta">
          <span>
            <i className="pulse-dot" /> Live controls
          </span>
          {activePeople !== undefined && <small>{activePeople} active people</small>}
        </div>
      </section>
      <div
        className={`${styles.tabs} enterprise-tabs`}
        role="tablist"
        aria-label="HR operations sections"
        onKeyDown={onTabKey}
      >
        {adminTabs.map(([key, label, Icon]) => (
          <button
            key={key}
            id={'hr-tab-' + key}
            role="tab"
            aria-selected={tab === key}
            aria-controls="hr-tabpanel"
            tabIndex={tab === key ? 0 : -1}
            className={tab === key ? 'active' : ''}
            onClick={() => setTab(key)}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="hr-tabpanel"
        aria-labelledby={'hr-tab-' + tab}
        className={styles.tabPanel}
        style={{ display: 'grid', gap: 'inherit' }}
      >
        {!tabReady &&
          (error ? (
            <section className="card">
              <div className="eyebrow">PEOPLE OPERATIONS</div>
              <h2>Workspace unavailable</h2>
              <p>{error}</p>
              <button className="button button-primary" onClick={() => void load()}>
                Retry
              </button>
            </section>
          ) : (
            <div className="loading-panel">
              <span className="spinner spinner-large" />
              <p>Loading HR command center…</p>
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
            openHistory={() => setModal('history')}
            openContact={() => setModal('contact')}
            openDocument={() => setModal('document')}
          />
        )}
        {tabReady && tab === 'onboarding' && (
          <Onboarding people={people} reload={reload} runAction={act} />
        )}
        {tabReady && tab === 'assets' && (
          <Assets assets={data.assets || []} people={people} reload={reload} runAction={act} />
        )}
        {tabReady && tab === 'policies' && (
          <Policies policies={data.policies || []} reload={reload} runAction={act} />
        )}
        {tab === 'learning' && <AdminLearningClaimsTab runAction={act} />}
        {tab === 'grievances' && <AdminGrievancesTab runAction={act} />}
        {tab === 'encashments' && <AdminLeaveEncashmentsTab runAction={act} />}
        {tabReady && tab === 'offboarding' && (
          <Offboarding
            rows={data.separations || []}
            people={people}
            reload={reload}
            runAction={act}
          />
        )}
        {tabReady && tab === 'security' && (
          <Security
            security={data.security}
            people={people}
            readiness={data.readiness}
            reload={reload}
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
          close={() => setModal(null)}
        />
      )}
      {modal === 'document' && (
        <DocumentModal
          save={(form) =>
            act(() => post('/enterprise/admin/employees/' + selectedId + '/documents', form))
          }
          close={() => setModal(null)}
        />
      )}
      {notice && (
        <div
          className={`${styles.toast} enterprise-toast`}
          role="status"
          onClick={() => setNotice('')}
        >
          {notice}
          <X size={14} />
        </div>
      )}
    </div>
  );
}
