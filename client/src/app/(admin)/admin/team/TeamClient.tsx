'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  CircleAlert,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useRouter, useParams } from 'next/navigation';
import { get, post, patch, put, formatDate, initials, assetUrl } from '@/lib/api';
import { useApp, today } from '@/lib/app-context';
import { isSuperAdminUser } from '@/lib/auth-utils';
import { roleInfo } from '@/lib/role-info';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { InlineError } from '@/components/ui/InlineError';
import { Modal } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/StatusPill';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './team.module.css';

export default function TeamClient() {
  const { user, notify } = useApp();
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const routePersonId = params?.id;
  const isSuperAdmin = isSuperAdminUser(user);
  const [people, setPeople] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [deactivatingPerson, setDeactivatingPerson] = useState<any>(null);
  const [roleChangeTarget, setRoleChangeTarget] = useState<any>(null);
  const [filter, setFilter] = useState('ALL');
  const [view, setView] = useState('cards');
  const [selected, setSelected] = useState<any>(null);
  const [photoVersion, setPhotoVersion] = useState(() => Date.now());
  const peopleRequest = useRef(0);
  const peopleLoaded = useRef(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('hrms-people-view');
      if (saved === 'cards' || saved === 'table') setView(saved);
    } catch {}
  }, []);

  const load = async () => {
    const requestId = ++peopleRequest.current;
    if (!peopleLoaded.current) setLoading(true);
    setError('');
    try {
      const r = await get('/admin/users');
      if (requestId !== peopleRequest.current) return;
      setPeople(Array.isArray(r.users) ? r.users : []);
      setPhotoVersion(Date.now());
      peopleLoaded.current = true;
    } catch (e: any) {
      if (requestId === peopleRequest.current)
        setError(e.message || 'The people directory could not be loaded.');
    } finally {
      if (requestId === peopleRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    return () => {
      peopleRequest.current += 1;
    };
  }, []);

  useEffect(() => {
    if (routePersonId && people.length > 0) {
      const found = people.find(
        (p: any) =>
          p.id === routePersonId ||
          String(p.employee_code || '').toLowerCase() === routePersonId.toLowerCase(),
      );
      if (found) setSelected(found);
    } else if (!routePersonId && selected) {
      setSelected(null);
    }
  }, [routePersonId, people]);

  const selectPerson = (p: any) => {
    setSelected(p);
    try {
      if (p) router.push('/admin/team/' + p.id);
      else router.push('/admin/team');
    } catch {}
  };

  const performUpdate = async (person: any, changes: any) => {
    setBusyId(person.id);
    setError('');
    try {
      await patch('/admin/users/' + person.id, changes);
      notify(person.full_name + '’s profile was updated.');
      await load();
      if (selected?.id === person.id) setSelected({ ...person, ...changes });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const update = async (person: any, changes: any) => {
    if (changes.status === 'INACTIVE') {
      setDeactivatingPerson(person);
      return;
    }
    await performUpdate(person, changes);
  };

  const confirmDeactivate = async () => {
    if (!deactivatingPerson) return;
    setBusyId(deactivatingPerson.id);
    try {
      await patch('/admin/users/' + deactivatingPerson.id, { status: 'INACTIVE' });
      notify(deactivatingPerson.full_name + '’s account was deactivated.');
      await load();
      if (selected?.id === deactivatingPerson.id) setSelected({ ...selected, status: 'INACTIVE' });
      setDeactivatingPerson(null);
    } catch (e: any) {
      setError(e.message);
      throw e;
    } finally {
      setBusyId(null);
    }
  };

  const confirmRoleChange = async (targetRole: string) => {
    if (!roleChangeTarget) return;
    setBusyId(roleChangeTarget.person.id);
    try {
      await put('/admin/employees/' + roleChangeTarget.person.id + '/role', { role: targetRole });
      notify(
        roleChangeTarget.person.full_name +
          '’s role was updated to ' +
          roleInfo(targetRole).label +
          '. Active sessions refreshed.',
      );
      await load();
      if (selected?.id === roleChangeTarget.person.id) {
        setSelected({ ...selected, role: targetRole, user_type: targetRole });
      }
      setRoleChangeTarget(null);
    } catch (e: any) {
      setError(e.message || 'Could not update role.');
      throw e;
    } finally {
      setBusyId(null);
    }
  };

  const uploadPhoto = async (person: any, file?: File) => {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setError('Profile photos must be 4 MB or smaller.');
      return;
    }
    setBusyId(person.id);
    setError('');
    try {
      const form = new FormData();
      form.append('photo', file);
      await post('/admin/users/' + person.id + '/photo', form);
      notify(person.full_name + '’s profile photo was updated.');
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const filtered = people.filter(
    (p) =>
      (
        (p.full_name || '') +
        ' ' +
        (p.employee_code || '') +
        ' ' +
        (p.email || '') +
        ' ' +
        (p.department || '') +
        ' ' +
        (p.position || '')
      )
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (filter === 'ALL' || (filter === 'ACTIVE' ? p.status === 'ACTIVE' : p.status === 'INACTIVE')),
  );

  const setViewMode = (mode: string) => {
    setView(mode);
    try {
      localStorage.setItem('hrms-people-view', mode);
    } catch {
      /* Keep the selected view for this session if storage is unavailable. */
    }
  };

  const getRoleOptionsFor = (targetPerson: any) => {
    if (isSuperAdmin) {
      return [
        { value: 'SUPER_ADMIN', label: 'Super Admin' },
        { value: 'ADMIN', label: 'Administrator' },
        { value: 'EMPLOYEE', label: 'Employee' },
        { value: 'INTERN', label: 'Intern' },
      ];
    }
    if (
      targetPerson.role === 'SUPER_ADMIN' ||
      targetPerson.user_type === 'SUPER_ADMIN' ||
      targetPerson.id === user?.id
    ) {
      return [];
    }
    return [
      { value: 'ADMIN', label: 'Administrator' },
      { value: 'EMPLOYEE', label: 'Employee' },
      { value: 'INTERN', label: 'Intern' },
    ];
  };

  return (
    <div className={styles.teamPage}>
      <PageTitle
        eyebrow="A PEOPLE-FIRST WORKPLACE"
        title="People"
        description="A living directory of your workplace, access and organization."
        action={
          <Button icon={Plus} onClick={() => setAddOpen(true)}>
            Add a person
          </Button>
        }
      />
      {error && (
        <div className="admin-page-error" role="alert">
          <CircleAlert size={16} />
          <span>{error}</span>
          <button
            type="button"
            className="button button-soft button-small"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={14} />
            {loading ? 'Refreshing…' : 'Retry people'}
          </button>
        </div>
      )}
      <div className={`${styles.heroStrip} people-hero-strip`} aria-busy={loading}>
        <div>
          <span className="eyebrow">WORKFORCE DIRECTORY</span>
          <b>{people.filter((p) => p.status === 'ACTIVE').length} active people</b>
          <small>
            {people.filter((p) => p.wfh_enabled).length} enabled for WFH ·{' '}
            {people.filter((p) => p.role === 'SUPER_ADMIN' || p.user_type === 'SUPER_ADMIN').length}{' '}
            super admins ·{' '}
            {
              people.filter(
                (p) =>
                  (p.role === 'ADMIN' || p.user_type === 'ADMIN') &&
                  p.role !== 'SUPER_ADMIN' &&
                  p.user_type !== 'SUPER_ADMIN',
              ).length
            }{' '}
            administrators
          </small>
        </div>
        <div className="people-strip-stats">
          <span>
            <b>{people.length}</b>
            <small>Total</small>
          </span>
          <span>
            <b>
              {
                people.filter(
                  (p) =>
                    p.role === 'SUPER_ADMIN' ||
                    p.user_type === 'SUPER_ADMIN' ||
                    p.role === 'ADMIN' ||
                    p.user_type === 'ADMIN',
                ).length
              }
            </b>
            <small>Admins</small>
          </span>
          <span>
            <b>{people.filter((p) => p.user_type === 'INTERN' || p.role === 'INTERN').length}</b>
            <small>Interns</small>
          </span>
          <span>
            <b>{new Set(people.map((p) => p.department).filter(Boolean)).size || 0}</b>
            <small>Departments</small>
          </span>
        </div>
      </div>
      <Card className={`${styles.tableCard} people-table-card`}>
        <div className="table-toolbar people-toolbar">
          <div className="search-box">
            <Search size={16} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, department…"
              aria-label="Search people"
            />
          </div>
          <div className="toolbar-right">
            <div className="view-toggle">
              <button
                className={view === 'cards' ? 'active' : ''}
                onClick={() => setViewMode('cards')}
                aria-label="Cards view"
              >
                Cards
              </button>
              <button
                className={view === 'table' ? 'active' : ''}
                onClick={() => setViewMode('table')}
                aria-label="Table view"
              >
                Table
              </button>
            </div>
            <div className="select-wrap select-small">
              <select
                aria-label="Filter people by status"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="ALL">All people</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
              <ChevronDown size={14} />
            </div>
            <button className="button button-soft button-small" onClick={load}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        </div>
        {view === 'cards' ? (
          <div className={`${styles.cardGrid} people-card-grid`}>
            {loading ? (
              <div className="people-loading-grid">
                <Spinner />
              </div>
            ) : filtered.length ? (
              filtered.map((p) => {
                const photo = p.profile_photo_key
                  ? assetUrl('/admin/users/' + p.id + '/photo') + '?v=' + photoVersion
                  : null;
                const info = roleInfo(p);
                const isLocked = getRoleOptionsFor(p).length === 0;
                return (
                  <button className="person-card" key={p.id} onClick={() => selectPerson(p)}>
                    <div className="person-card-top">
                      <span
                        className={
                          'avatar person-card-avatar ' +
                          (info.avatarClass || (p.role === 'ADMIN' ? 'avatar-admin' : ''))
                        }
                      >
                        {photo ? <img src={photo} alt="" /> : initials(p.full_name)}
                      </span>
                      <span className="person-card-arrow">
                        <ArrowUpRight size={15} />
                      </span>
                    </div>
                    <div className="person-card-name">{p.full_name}</div>
                    <div className="person-card-role">
                      {p.position || p.title || 'Employee'} ·{' '}
                      <span
                        className={
                          'role-chip ' +
                          (info.className || '') +
                          (isLocked ? ' role-locked-badge' : '')
                        }
                      >
                        {info.label}
                      </span>
                    </div>
                    <div className="person-card-meta">
                      <span>{p.department || 'General'}</span>
                      <span>{p.branch || 'Pune'}</span>
                    </div>
                    <div className="person-card-footer">
                      <span
                        className={'person-live-dot ' + (p.status === 'ACTIVE' ? 'on' : 'off')}
                      />
                      <span>{p.status === 'ACTIVE' ? 'Active' : 'Inactive'}</span>
                      <span className="person-card-code">{p.employee_code}</span>
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="table-message">No people match your search.</div>
            )}
          </div>
        ) : (
          <div className="table-scroll">
            <table aria-label="Company employee directory">
              <thead>
                <tr>
                  <th scope="col">PERSON</th>
                  <th scope="col">ROLE</th>
                  <th scope="col">BRANCH</th>
                  <th scope="col">DEPARTMENT</th>
                  <th scope="col">POSITION</th>
                  <th scope="col">EMAIL</th>
                  <th scope="col">WFH</th>
                  <th scope="col">STATUS</th>
                  <th scope="col">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={9} className="table-message">
                      <Spinner />
                    </td>
                  </tr>
                ) : filtered.length ? (
                  filtered.map((p) => {
                    const photo = p.profile_photo_key
                      ? assetUrl('/admin/users/' + p.id + '/photo') + '?v=' + photoVersion
                      : null;
                    const info = roleInfo(p);
                    const options = getRoleOptionsFor(p);
                    const isLocked = options.length === 0;
                    const currentVal =
                      p.role === 'SUPER_ADMIN' || p.user_type === 'SUPER_ADMIN'
                        ? 'SUPER_ADMIN'
                        : p.role === 'ADMIN'
                          ? 'ADMIN'
                          : p.user_type === 'INTERN' || p.role === 'INTERN'
                            ? 'INTERN'
                            : 'EMPLOYEE';
                    return (
                      <tr key={p.id} onClick={() => selectPerson(p)} className="table-row-click">
                        <td>
                          <div className="person-cell">
                            <label
                              className="table-avatar-photo"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span
                                className={
                                  'avatar avatar-table ' +
                                  (info.avatarClass || (p.role === 'ADMIN' ? 'avatar-admin' : ''))
                                }
                              >
                                {photo ? <img src={photo} alt="" /> : initials(p.full_name)}
                              </span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  uploadPhoto(p, f);
                                }}
                                disabled={busyId === p.id}
                              />
                            </label>
                            <span>
                              <b>{p.full_name}</b>
                              <small>{p.employee_code}</small>
                            </span>
                          </div>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {isLocked ? (
                            <span
                              className={
                                'role-chip ' + (info.className || '') + ' role-locked-badge'
                              }
                              title={
                                p.role === 'SUPER_ADMIN' || p.user_type === 'SUPER_ADMIN'
                                  ? 'Super Administrator accounts can only be modified by Super Administrators.'
                                  : 'You cannot change your own administrative account role.'
                              }
                            >
                              <ShieldCheck size={12} /> {info.label}
                            </span>
                          ) : (
                            <div className="role-select-inline">
                              <select
                                value={currentVal}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  if (nextVal !== currentVal) {
                                    setRoleChangeTarget({ person: p, targetRole: nextVal });
                                  }
                                }}
                                disabled={busyId === p.id}
                                aria-label={'Change role for ' + p.full_name}
                              >
                                {options.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              <ChevronDown size={12} />
                            </div>
                          )}
                        </td>
                        <td>{p.branch || 'Pune'}</td>
                        <td>{p.department || 'General'}</td>
                        <td>{p.position || p.title}</td>
                        <td className="email-cell">{p.email}</td>
                        <td>
                          <button
                            className={'toggle' + (p.wfh_enabled ? ' toggle-on' : '')}
                            role="switch"
                            aria-checked={p.wfh_enabled}
                            aria-label={'Toggle WFH for ' + p.full_name}
                            onClick={(e) => {
                              e.stopPropagation();
                              update(p, { wfhEnabled: !p.wfh_enabled });
                            }}
                            disabled={busyId === p.id}
                          >
                            <i />
                          </button>
                        </td>
                        <td>
                          <StatusPill value={p.status} />
                        </td>
                        <td>
                          <button
                            className="text-button"
                            onClick={(e) => {
                              e.stopPropagation();
                              update(p, { status: p.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' });
                            }}
                            disabled={busyId === p.id}
                          >
                            {busyId === p.id
                              ? 'Updating…'
                              : p.status === 'ACTIVE'
                                ? 'Deactivate'
                                : 'Reactivate'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={9}>
                      <div className="table-message">No people match your search.</div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        <div className="table-bottom">
          <span>
            Showing {filtered.length} of {people.length} people
          </span>
          <span>Click a profile to open details.</span>
        </div>
      </Card>
      <div className="team-notice">
        <ShieldCheck size={16} />
        <span>
          Google access is granted only after an administrator provisions the employee’s email.
        </span>
      </div>
      {selected && (
        <PersonDrawer
          person={selected}
          close={() => selectPerson(null)}
          onUpdate={update}
          onRoleChange={(person: any, role: string) =>
            setRoleChangeTarget({ person, targetRole: role })
          }
          isSuperAdmin={isSuperAdmin}
          currentUser={user}
          busyId={busyId}
        />
      )}
      {addOpen && (
        <AddPersonModal
          close={() => setAddOpen(false)}
          onDone={() => {
            setAddOpen(false);
            notify('The new account is ready for Google sign-in.');
            load();
          }}
          isSuperAdmin={isSuperAdmin}
        />
      )}
      {deactivatingPerson && (
        <DeactivateConfirmModal
          person={deactivatingPerson}
          close={() => setDeactivatingPerson(null)}
          onConfirm={confirmDeactivate}
          busy={busyId === deactivatingPerson.id}
        />
      )}
      {roleChangeTarget && (
        <RoleChangeConfirmModal
          person={roleChangeTarget.person}
          targetRole={roleChangeTarget.targetRole}
          close={() => setRoleChangeTarget(null)}
          onConfirm={confirmRoleChange}
          busy={busyId === roleChangeTarget.person.id}
        />
      )}
    </div>
  );
}

function RoleChangeConfirmModal({ person, targetRole, close, onConfirm, busy }: any) {
  const [error, setError] = useState('');
  const current = roleInfo(person);
  const next = roleInfo(targetRole);

  const getImpactDescription = (newRole: string) => {
    switch (newRole) {
      case 'SUPER_ADMIN':
        return 'Grants full root authority: company settings, geofence configuration, audit trails, and authority to promote or demote any administrative account.';
      case 'ADMIN':
        return 'Grants standard administrative permissions: workforce management, attendance reviews, leave and WFH approvals, HR operations, and reporting.';
      case 'EMPLOYEE':
        return 'Grants standard workforce workspace access: attendance check-in, leave requests, WFH requests, profile, and policy center access.';
      case 'INTERN':
        return 'Grants intern workspace access: attendance check-in, policy center, and intern leave policy (max 1 day/month accrual; 0 Earned Leave).';
      default:
        return 'Updates organizational permissions.';
    }
  };

  const handleConfirm = async () => {
    setError('');
    try {
      await onConfirm(targetRole);
    } catch (err: any) {
      setError(err?.message || 'Could not update employee role.');
    }
  };

  return (
    <Modal
      title="Confirm Role Change"
      subtitle={'Updating organizational tier for ' + (person?.full_name || 'employee')}
      close={close}
    >
      <div className="form-stack">
        <div
          className="inline-alert alert-warning"
          role="alert"
          style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}
        >
          <ShieldAlert size={20} style={{ flexShrink: 0, marginTop: '2px', color: '#b45309' }} />
          <div>
            <strong>Privilege & Session Impact:</strong>
            <p style={{ margin: '4px 0 0 0', fontSize: '12px', lineHeight: 1.5 }}>
              Changing <b>{person?.full_name}</b> from{' '}
              <span className={'role-chip ' + (current.className || '')}>{current.label}</span> to{' '}
              <span className={'role-chip ' + (next.className || '')}>{next.label}</span> will
              immediately invalidate all active login sessions for this account. The user will be
              required to sign in again to receive updated permissions.
            </p>
          </div>
        </div>

        <div
          style={{
            padding: '12px 14px',
            borderRadius: '8px',
            background: 'var(--color-bg-subtle,#f8fafc)',
            border: '1px solid var(--color-border,#e2e8f0)',
            fontSize: '12px',
          }}
        >
          <b style={{ display: 'block', marginBottom: '4px', color: 'var(--color-text,#1e293b)' }}>
            Target Tier Privileges:
          </b>
          <p style={{ margin: 0, color: 'var(--color-text-muted,#64748b)', lineHeight: 1.5 }}>
            {getImpactDescription(targetRole)}
          </p>
        </div>

        {error && <InlineError>{error}</InlineError>}

        <div className="form-modal-actions">
          <Button variant="soft" type="button" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={handleConfirm} loading={busy} icon={ShieldCheck}>
            Confirm & update role
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function DeactivateConfirmModal({ person, close, onConfirm, busy }: any) {
  const [typedName, setTypedName] = useState('');
  const [error, setError] = useState('');
  const isMatch = typedName.trim() === (person?.full_name || '').trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMatch) {
      setError('Typed name does not match the employee name.');
      return;
    }
    setError('');
    try {
      await onConfirm();
    } catch (err: any) {
      setError(err?.message || 'Could not deactivate employee.');
    }
  };

  return (
    <Modal
      title="Deactivate employee account"
      subtitle={'Revoking access for ' + (person?.full_name || 'employee')}
      close={close}
    >
      <ValidatedForm className="form-stack" onSubmit={handleSubmit}>
        <div
          className="inline-alert alert-warning"
          role="alert"
          style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}
        >
          <CircleAlert size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <strong>Important safeguard:</strong>
            <p style={{ margin: '4px 0 0 0', fontSize: '12px' }}>
              Deactivating this account will immediately revoke all active sessions for{' '}
              <b>{person?.full_name}</b> ({person?.email}). They will no longer be able to log in or
              submit attendance and leave requests.
            </p>
          </div>
        </div>
        {error && <InlineError>{error}</InlineError>}
        <label className="form-field">
          <span>
            To confirm, please type <strong>{person?.full_name}</strong> below:
          </span>
          <input
            aria-label="Confirm employee full name"
            value={typedName}
            onChange={(e) => {
              setTypedName(e.target.value);
              setError('');
            }}
            placeholder={person?.full_name}
            autoFocus
            required
          />
        </label>
        <div className="form-modal-actions">
          <Button variant="soft" type="button" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            className="button-danger"
            disabled={!isMatch || busy}
            loading={busy}
          >
            Deactivate account
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}

function PersonDrawer({
  person,
  close,
  onUpdate,
  onRoleChange,
  isSuperAdmin,
  currentUser,
  busyId,
}: any) {
  const photo = person.profile_photo_key
    ? assetUrl('/admin/users/' + person.id + '/photo') + '?v=' + Date.now()
    : null;
  const info = roleInfo(person);
  const isTargetSuper = person.role === 'SUPER_ADMIN' || person.user_type === 'SUPER_ADMIN';
  const isSelf = person.id === currentUser?.id;
  const canModifyRole = isSuperAdmin ? true : !isTargetSuper && !isSelf;
  const options = isSuperAdmin
    ? [
        { value: 'SUPER_ADMIN', label: 'Super Admin' },
        { value: 'ADMIN', label: 'Administrator' },
        { value: 'EMPLOYEE', label: 'Employee' },
        { value: 'INTERN', label: 'Intern' },
      ]
    : [
        { value: 'ADMIN', label: 'Administrator' },
        { value: 'EMPLOYEE', label: 'Employee' },
        { value: 'INTERN', label: 'Intern' },
      ];
  const currentVal = isTargetSuper
    ? 'SUPER_ADMIN'
    : person.role === 'ADMIN'
      ? 'ADMIN'
      : person.user_type === 'INTERN' || person.role === 'INTERN'
        ? 'INTERN'
        : 'EMPLOYEE';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <aside
        className={`${styles.drawer} person-drawer`}
        role="dialog"
        aria-modal="true"
        aria-label={person.full_name + ' details'}
      >
        <div className="drawer-cover">
          <button className="icon-button drawer-close" onClick={close} aria-label="Close">
            <X size={18} />
          </button>
          <div className="drawer-avatar">
            {photo ? <img src={photo} alt="" /> : initials(person.full_name)}
          </div>
        </div>
        <div className="drawer-body">
          <div className="drawer-heading">
            <div>
              <span className="eyebrow">EMPLOYEE PROFILE</span>
              <h2>{person.full_name}</h2>
              <p>
                {person.position || person.title || 'Employee'} ·{' '}
                <span className={'role-chip ' + (info.className || '')}>{info.fullLabel}</span>
              </p>
            </div>
            <StatusPill value={person.status} />
          </div>
          <div className="drawer-tags">
            <span>{person.employee_code}</span>
            <span>{person.department || 'General'}</span>
            <span>{person.branch || 'Pune'}</span>
          </div>
          <div className="drawer-section">
            <span className="eyebrow">WORKPLACE</span>
            <div className="drawer-facts">
              <div>
                <small>Email</small>
                <b>{person.email}</b>
              </div>
              <div>
                <small>Position</small>
                <b>{person.position || person.title}</b>
              </div>
              <div>
                <small>WFH access</small>
                <b>{person.wfh_enabled ? 'Enabled' : 'Not enabled'}</b>
              </div>
              <div>
                <small>Joined</small>
                <b>{person.joined_on ? formatDate(person.joined_on) : '—'}</b>
              </div>
              <div>
                <small>Probation</small>
                <b>{person.probation_end_date ? formatDate(person.probation_end_date) : '—'}</b>
              </div>
              <div>
                <small>Late entries · 30d</small>
                <b>{person.late_count ?? 0}</b>
              </div>
            </div>
          </div>
          <div className="drawer-section">
            <span className="eyebrow">ROLE & PERMISSIONS</span>
            <div className="drawer-facts">
              <div>
                <small>System Tier</small>
                <span className={'role-chip ' + (info.className || '')}>{info.fullLabel}</span>
              </div>
              <div>
                <small>Authority</small>
                <b>
                  {isTargetSuper
                    ? 'Full Root Authority'
                    : person.role === 'ADMIN'
                      ? 'Workforce Administration'
                      : info.role === 'INTERN'
                        ? 'Intern Quota Enforced'
                        : 'Standard Employee'}
                </b>
              </div>
            </div>
            {canModifyRole ? (
              <div style={{ marginTop: '12px' }}>
                <label className="form-field">
                  <span>Change organizational role</span>
                  <div className="select-wrap">
                    <select
                      value={currentVal}
                      onChange={(e) => {
                        if (e.target.value !== currentVal && onRoleChange)
                          onRoleChange(person, e.target.value);
                      }}
                      disabled={busyId === person.id}
                      aria-label="Change employee role"
                    >
                      {options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={14} />
                  </div>
                </label>
              </div>
            ) : (
              <div
                style={{
                  marginTop: '10px',
                  fontSize: '12px',
                  color: 'var(--color-text-muted,#71717a)',
                  display: 'flex',
                  gap: '6px',
                  alignItems: 'center',
                }}
              >
                <ShieldCheck size={14} style={{ color: 'var(--fx-gold,#DAAF51)' }} />
                <span>
                  {isSelf
                    ? 'Self-privilege alteration is restricted.'
                    : 'Super Administrator accounts are protected.'}
                </span>
              </div>
            )}
          </div>
          <div className="drawer-section">
            <span className="eyebrow">ACCOUNT</span>
            <div className="drawer-actions">
              <button
                className="button button-soft"
                onClick={() => onUpdate(person, { wfhEnabled: !person.wfh_enabled })}
              >
                {person.wfh_enabled ? 'Disable' : 'Enable'} WFH
              </button>
              <button
                className={
                  'button ' + (person.status === 'ACTIVE' ? 'button-danger' : 'button-primary')
                }
                onClick={() =>
                  onUpdate(person, { status: person.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' })
                }
              >
                {person.status === 'ACTIVE' ? 'Deactivate' : 'Reactivate'}
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}

function AddPersonModal({ close, onDone, isSuperAdmin }: any) {
  const defaultJoined = today;
  const defaultProbation = (() => {
    const d = new Date(`${defaultJoined}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 4);
    return d.toISOString().slice(0, 10);
  })();
  const [values, setValues] = useState({
    employeeCode: '',
    fullName: '',
    email: '',
    userType: 'EMPLOYEE',
    title: 'Employee',
    position: 'Employee',
    branch: 'Pune',
    department: 'General',
    phone: '',
    joinedOn: defaultJoined,
    wfhEnabled: false,
    probationEndDate: defaultProbation,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: string, value: any) => setValues((v) => ({ ...v, [key]: value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('/admin/users', { ...values, probationEndDate: values.probationEndDate || null });
      onDone();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Add someone to the team"
      subtitle="Provision their organization record and Google Sign-In access."
      close={close}
    >
      <ValidatedForm className="form-stack" onSubmit={submit}>
        {error && <InlineError>{error}</InlineError>}
        <div className="form-two">
          <label className="form-field">
            <span>Employee ID</span>
            <input
              aria-label="Employee ID"
              name="employeeCode"
              autoComplete="off"
              value={values.employeeCode}
              maxLength={24}
              onChange={(e) => set('employeeCode', e.target.value)}
              placeholder="FX-0012"
              required
            />
          </label>
          <label className="form-field">
            <span>Employee tier</span>
            <div className="select-wrap">
              <select value={values.userType} onChange={(e) => set('userType', e.target.value)}>
                <option value="EMPLOYEE">Employee</option>
                <option value="INTERN">Intern</option>
                <option value="ADMIN">Administrator</option>
                {isSuperAdmin && <option value="SUPER_ADMIN">Super Administrator</option>}
              </select>
              <ChevronDown size={14} />
            </div>
          </label>
        </div>
        <label className="form-field">
          <span>Full name</span>
          <input
            aria-label="Full name"
            name="fullName"
            autoComplete="off"
            value={values.fullName}
            maxLength={120}
            onChange={(e) => set('fullName', e.target.value)}
            required
          />
        </label>
        <label className="form-field">
          <span>Google account email</span>
          <input
            aria-label="Google account email"
            name="email"
            autoComplete="off"
            type="email"
            value={values.email}
            maxLength={254}
            onChange={(e) => set('email', e.target.value)}
            placeholder="name@falchionxeniaa.com"
            required
          />
        </label>
        <div className="form-three">
          <label className="form-field">
            <span>Branch</span>
            <input
              aria-label="Branch"
              name="branch"
              autoComplete="off"
              value={values.branch}
              onChange={(e) => set('branch', e.target.value)}
              placeholder="Pune"
              required
            />
          </label>
          <label className="form-field">
            <span>Department</span>
            <input
              aria-label="Department"
              name="department"
              autoComplete="off"
              value={values.department}
              onChange={(e) => set('department', e.target.value)}
              placeholder="General"
              required
            />
          </label>
          <label className="form-field">
            <span>Position</span>
            <input
              aria-label="Position"
              name="position"
              autoComplete="off"
              value={values.position}
              onChange={(e) => {
                set('position', e.target.value);
                set('title', e.target.value);
              }}
              placeholder="Employee"
              required
            />
          </label>
        </div>
        <div className="form-two">
          <label className="form-field">
            <span>Mobile number</span>
            <input
              aria-label="Mobile number"
              name="phone"
              autoComplete="off"
              type="tel"
              value={values.phone}
              maxLength={32}
              onChange={(e) => set('phone', e.target.value)}
              placeholder="+91 …"
            />
          </label>
          <label className="form-field">
            <span>Joined on</span>
            <input
              aria-label="Joined on"
              name="joinedOn"
              autoComplete="off"
              type="date"
              value={values.joinedOn}
              onChange={(e) => {
                const next = e.target.value;
                set('joinedOn', next);
                const d = new Date(`${next}T12:00:00Z`);
                d.setUTCMonth(d.getUTCMonth() + 4);
                set('probationEndDate', d.toISOString().slice(0, 10));
              }}
              required
            />
          </label>
        </div>
        <label className="form-field">
          <span>
            Provision / probation ends <small>(4 months)</small>
          </span>
          <input
            name="probationEndDate"
            autoComplete="off"
            type="date"
            value={values.probationEndDate}
            onChange={(e) => set('probationEndDate', e.target.value)}
            required
          />
        </label>
        <label className="checkbox-line">
          <input
            type="checkbox"
            checked={values.wfhEnabled}
            onChange={(e) => set('wfhEnabled', e.target.checked)}
          />
          <span>Enable WFH request access</span>
        </label>
        <div className="form-modal-actions">
          <Button type="button" variant="soft" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} icon={Plus}>
            Create account
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}
