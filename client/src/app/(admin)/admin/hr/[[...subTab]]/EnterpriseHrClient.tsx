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
    // Query string, not a path segment: a changed path param remounts the page (new segment key) and refetches
    // every HR endpoint, a changed query string does not.
    router.push(`/admin/hr?tab=${nextTab}`);
  };

  // Old path-style links (/admin/hr/<tab>) are served by the catch-all route; move them to the canonical form.
  useEffect(() => {
    if (subTab && VALID_TABS.includes(subTab)) {
      router.replace(`/admin/hr?tab=${subTab}`);
    }
  }, [subTab, router]);

  const [data, setData] = useState<any>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [selectedId, setSelectedId] = useState(''),
    [lifecycle, setLifecycle] = useState<any>(null),
    [modal, setModal] = useState<string | null>(null),
    [notice, setNotice] = useState('');
  const people = data?.people || [];

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [overview, peopleRows, assets, policies, separations, security, readiness] =
        await Promise.all([
          get('/enterprise/admin/overview'),
          get('/admin/users'),
          get('/enterprise/admin/assets'),
          get('/enterprise/admin/policies'),
          get('/enterprise/admin/separations'),
          get('/enterprise/admin/security'),
          get('/enterprise/admin/readiness'),
        ]);
      setData({
        overview,
        people: peopleRows.users || [],
        assets: assets.assets || [],
        policies: policies.policies || [],
        separations: separations.separations || [],
        security,
        readiness,
      });
      setSelectedId((current) => current || peopleRows.users?.[0]?.id || '');
    } catch (e: any) {
      setError(e.message || 'Could not load HR operations.');
    } finally {
      setLoading(false);
    }
  };

  const lifecycleRequest = useRef(0);
  const loadLifecycle = async (id: string) => {
    const requestId = ++lifecycleRequest.current;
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
        setNotice(e.message || 'Could not load employee lifecycle.');
      }
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (selectedId) loadLifecycle(selectedId);
  }, [selectedId]);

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
      await load();
      if (selectedId) await loadLifecycle(selectedId);
      setModal(null);
    } catch (e: any) {
      setNotice(e.message || 'Could not complete the action.');
    }
  };

  if (loading && !data)
    return (
      <div className="loading-panel">
        <span className="spinner spinner-large" />
        <p>Loading HR command center…</p>
      </div>
    );
  if (error && !data)
    return (
      <section className="card">
        <div className="eyebrow">PEOPLE OPERATIONS</div>
        <h2>Workspace unavailable</h2>
        <p>{error}</p>
        <button className="button button-primary" onClick={load}>
          Retry
        </button>
      </section>
    );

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
          <small>{data?.overview?.headcount?.active || 0} active people</small>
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
        {tab === 'overview' && (
          <Overview
            data={data}
            readiness={data.readiness}
            onOpenPerson={(id) => {
              setSelectedId(id);
              setTab('people');
            }}
          />
        )}
        {tab === 'people' && (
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
        {tab === 'onboarding' && <Onboarding people={people} reload={load} runAction={act} />}
        {tab === 'assets' && (
          <Assets assets={data.assets || []} people={people} reload={load} runAction={act} />
        )}
        {tab === 'policies' && (
          <Policies policies={data.policies || []} reload={load} runAction={act} />
        )}
        {tab === 'learning' && <AdminLearningClaimsTab runAction={act} />}
        {tab === 'grievances' && <AdminGrievancesTab runAction={act} />}
        {tab === 'encashments' && <AdminLeaveEncashmentsTab runAction={act} />}
        {tab === 'offboarding' && (
          <Offboarding
            rows={data.separations || []}
            people={people}
            reload={load}
            runAction={act}
          />
        )}
        {tab === 'security' && (
          <Security
            security={data.security}
            people={people}
            readiness={data.readiness}
            reload={load}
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
