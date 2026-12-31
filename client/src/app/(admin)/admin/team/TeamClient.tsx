'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ChevronDown, CircleAlert, Plus, RefreshCw, Search, Lock, X } from 'lucide-react';
import { useRouter, useParams } from 'next/navigation';
import { company, exampleEmail } from '@/lib/company';
import { get, post, patch, put, formatDate, formatTime, initials, assetUrl } from '@/lib/api';
import { useApp, getToday } from '@/lib/app-context';
import { isSuperAdminUser } from '@/lib/auth-utils';
import { roleInfo } from '@/lib/role-info';
import { withMotion } from '@/lib/motion';
import { PHONE, useIsPhone } from '@/lib/phone';
import { PageTitle } from '@/components/ui/PageTitle';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { InlineError } from '@/components/ui/InlineError';
import { Modal } from '@/components/ui/Modal';
import { Drawer } from '@/components/ui/Drawer';
import { StatusPill } from '@/components/ui/StatusPill';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './team.module.css';

/** Their job in one line. "Employee" and "General" are only the form's defaults, so they add nothing. */
const jobLine = (p: any) =>
  [p.position || p.title, p.department]
    .filter((part) => part && !['Employee', 'General'].includes(part))
    .join(', ') || p.employee_code;

/** Where someone is today: a few words and a mark. Nothing for a day nobody is expected. */
function whereabouts(row: any): { line: string; mark: string; tone: string } | null {
  if (!row) return null;
  const away = row.check_in_method === 'WFH' ? ', remote' : '';
  if (row.check_out_at)
    return { line: `Left at ${formatTime(row.check_out_at)}`, mark: 'Left', tone: '' };
  if (row.check_in_at) {
    const late = row.status === 'LATE_ENTRY';
    return {
      line: `In since ${formatTime(row.check_in_at)}${away}`,
      mark: late ? 'Late' : 'In',
      tone: late ? 'status-warning' : 'status-success',
    };
  }
  if (row.status === 'ON_LEAVE') return { line: 'Away today', mark: 'On leave', tone: '' };
  if (row.status === 'ABSENT')
    return { line: 'No check-in today', mark: 'Absent', tone: 'status-danger' };
  return { line: `Not in yet${away}`, mark: 'Not in', tone: '' };
}

const listAvatar = (id: string) =>
  document.querySelector<HTMLElement>(`[data-person="${CSS.escape(String(id))}"] .avatar`);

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
  // People who left stay on record but are off the default list; "Inactive / left" shows them.
  const [filter, setFilter] = useState('ACTIVE');
  const [view, setView] = useState('cards');
  const [selected, setSelected] = useState<any>(null);
  const [photoVersion, setPhotoVersion] = useState(() => Date.now());
  const isPhone = useIsPhone();
  // Today's attendance by person, only on a phone, where the list says who is in.
  const [days, setDays] = useState<Map<string, any>>(new Map());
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
    if (window.matchMedia(PHONE).matches)
      get('/admin/attendance').then(
        (r) => setDays(new Map((r.records || []).map((row: any) => [row.employee_id, row]))),
        // Without it the list shows what people do instead.
        () => {},
      );
    return () => {
      peopleRequest.current += 1;
    };
  }, []);

  // The open person always comes from the loaded list, so a change shows what the server saved.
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
    const avatar = listAvatar(p.id);
    if (avatar) avatar.style.viewTransitionName = 'person-avatar';
    withMotion('person', () => {
      if (avatar) avatar.style.viewTransitionName = '';
      setSelected(p);
    });
    router.push('/admin/team/' + p.id);
  };

  // Stable, so the shared Drawer does not re-run its focus handling on every render.
  const openId = selected?.id;
  const closePerson = useCallback(() => {
    const avatar = openId ? listAvatar(openId) : null;
    withMotion(
      'person',
      () => {
        if (avatar) avatar.style.viewTransitionName = 'person-avatar';
        setSelected(null);
      },
      () => {
        if (avatar) avatar.style.viewTransitionName = '';
      },
    );
    router.push('/admin/team');
  }, [router, openId]);

  const removed = async (person: any) => {
    notify(person.full_name + ' was removed. Their record stays under “Inactive / left”.');
    await load();
  };

  const performUpdate = async (person: any, changes: any) => {
    setBusyId(person.id);
    setError('');
    try {
      await patch('/admin/users/' + person.id, changes);
      notify(person.full_name + '’s profile was updated.');
      await load();
    } catch (e: any) {
      setError(e.message);
      // The page-level banner sits behind the drawer backdrop, so toast it too.
      notify(e.message, 'error');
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
      // Same here: the photo control lives in the drawer.
      notify(e.message, 'error');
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

  const left = people.filter((p) => p.status === 'INACTIVE').length;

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
        title="People"
        action={
          <Button icon={Plus} onClick={() => setAddOpen(true)} aria-label="Add a person">
            {isPhone ? 'Add' : 'Add a person'}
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
      <Card className={`${styles.tableCard} people-table-card`} aria-busy={loading}>
        <div className="fx-toolbar">
          <div className="search-box">
            <Search size={16} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID or department"
              aria-label="Search people"
            />
          </div>
          {isPhone && left > 0 && (
            <div className="fx-chips" role="group" aria-label="Filter people by status">
              {(
                [
                  ['ACTIVE', 'Working here', people.length - left],
                  ['INACTIVE', 'Left', left],
                ] as const
              ).map(([key, label, count]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                >
                  {label} <small>{count}</small>
                </button>
              ))}
            </div>
          )}
          <div className="select-wrap" hidden={isPhone}>
            <select
              aria-label="Filter people by status"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="ACTIVE">Working here</option>
              <option value="INACTIVE">Inactive or left</option>
              <option value="ALL">Everyone</option>
            </select>
            <ChevronDown size={14} />
          </div>
          <div className="fx-toolbar-end" hidden={isPhone}>
            <span className={styles.count}>
              {filtered.length} of {people.length}
            </span>
            <div className="fx-segments" role="group" aria-label="Layout">
              <button
                type="button"
                aria-pressed={view === 'cards'}
                onClick={() => setViewMode('cards')}
                aria-label="Cards view"
              >
                Cards
              </button>
              <button
                type="button"
                aria-pressed={view === 'table'}
                onClick={() => setViewMode('table')}
                aria-label="Table view"
              >
                Table
              </button>
            </div>
          </div>
        </div>
        {isPhone || view === 'cards' ? (
          loading ? (
            <div className="loading-panel">
              <Spinner />
            </div>
          ) : filtered.length ? (
            <div className={styles.cardGrid}>
              {filtered.map((p) => {
                const photo = p.profile_photo_key
                  ? assetUrl('/admin/users/' + p.id + '/photo') + '?v=' + photoVersion
                  : null;
                const info = roleInfo(p);
                const now = isPhone && p.status === 'ACTIVE' ? whereabouts(days.get(p.id)) : null;
                return (
                  <button
                    type="button"
                    className={styles.person}
                    key={p.id}
                    data-person={p.id}
                    onClick={() => selectPerson(p)}
                  >
                    <span className="avatar">
                      {photo ? <img src={photo} alt="" /> : initials(p.full_name)}
                    </span>
                    <span className={styles.personText}>
                      <b>{p.full_name}</b>
                      <small>{now ? now.line : jobLine(p)}</small>
                    </span>
                    {now ? (
                      <span className={`status ${now.tone}`}>
                        <i className="status-dot" aria-hidden="true" />
                        {now.mark}
                      </span>
                    ) : p.status !== 'ACTIVE' ? (
                      <StatusPill value={p.status} />
                    ) : (
                      info.role !== 'EMPLOYEE' && (
                        <span className={styles.role}>
                          {info.role === 'ADMIN' ? 'Admin' : info.label}
                        </span>
                      )
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="table-message">No people match your search.</div>
          )
        ) : (
          <div className="table-scroll">
            <table aria-label="Company employee directory">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Role</th>
                  <th scope="col">Department</th>
                  <th scope="col">WFH</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="table-message">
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
                      <tr key={p.id} data-person={p.id} onClick={() => selectPerson(p)}>
                        <td>
                          <div className="person-cell">
                            <label
                              className={styles.photo}
                              title="Change photo"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span className="avatar">
                                {photo ? <img src={photo} alt="" /> : initials(p.full_name)}
                              </span>
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                aria-label={'Change photo of ' + p.full_name}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  uploadPhoto(p, f);
                                }}
                                disabled={busyId === p.id}
                              />
                            </label>
                            <span>
                              <button type="button" className="fx-row-open">
                                {p.full_name}
                              </button>
                              <small>{p.employee_code}</small>
                            </span>
                          </div>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {isLocked ? (
                            <span
                              className={`${styles.role} role-locked-badge`}
                              title={
                                p.role === 'SUPER_ADMIN' || p.user_type === 'SUPER_ADMIN'
                                  ? 'Only a Super Admin can change this account.'
                                  : 'You cannot change your own role.'
                              }
                            >
                              <Lock size={12} /> {info.label}
                            </span>
                          ) : (
                            <div className={`select-wrap ${styles.roleSelect}`}>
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
                              <ChevronDown size={14} />
                            </div>
                          )}
                        </td>
                        <td>{p.department || 'General'}</td>
                        <td>
                          <button
                            className={'toggle' + (p.wfh_enabled ? ' toggle-on' : '')}
                            role="switch"
                            aria-checked={Boolean(p.wfh_enabled)}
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
                    <td colSpan={6}>
                      <div className="table-message">No people match your search.</div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {selected && (
        <PersonDrawer
          person={selected}
          close={closePerson}
          onUpdate={update}
          onRemoved={removed}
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
        return 'A Super Admin can change office settings, read the audit trail and change anyone’s role, including other administrators.';
      case 'ADMIN':
        return 'An administrator can manage people, review attendance, decide leave and WFH requests, and use HR operations and reports.';
      case 'EMPLOYEE':
        return 'An employee can check in, ask for leave and WFH, and see their own profile and policies.';
      case 'INTERN':
        return 'An intern can check in and see policies. Intern leave rules apply: 1 day a month at most, and no earned leave.';
      default:
        return 'This changes what they can open.';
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
      title="Change this role?"
      subtitle={`${person?.full_name}: ${current.label} to ${next.label}`}
      close={close}
    >
      <div className="form-stack">
        <div className="inline-alert alert-warning" role="alert">
          <div>
            <strong>They will be signed out on every device.</strong>
            <p className={styles.modalNote}>
              {person?.full_name} has to sign in again to get the new access.
            </p>
          </div>
        </div>

        <p className={styles.muted}>{getImpactDescription(targetRole)}</p>

        {error && <InlineError>{error}</InlineError>}

        <div className="form-modal-actions">
          <Button variant="soft" type="button" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" onClick={handleConfirm} loading={busy}>
            Change role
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
    <Modal title="Deactivate this account?" subtitle={person?.email} close={close}>
      <ValidatedForm className="form-stack" onSubmit={handleSubmit}>
        <div className="inline-alert alert-warning" role="alert">
          <div>
            <strong>{person?.full_name} will be signed out now.</strong>
            <p className={styles.modalNote}>
              They cannot sign in, check in or ask for leave until you reactivate the account.
            </p>
          </div>
        </div>
        {error && <InlineError>{error}</InlineError>}
        <label className="form-field">
          <span>
            Type <strong>{person?.full_name}</strong> to confirm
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
  onRemoved,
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

  // Employment history and any exit case come from the existing lifecycle endpoint.
  const [lifecycle, setLifecycle] = useState<any>(null);
  const [lifecycleError, setLifecycleError] = useState('');
  const [removing, setRemoving] = useState(false);
  const lifecycleRequest = useRef(0);

  const loadLifecycle = async () => {
    const requestId = ++lifecycleRequest.current;
    setLifecycleError('');
    try {
      const r = await get(
        '/enterprise/admin/employees/' + encodeURIComponent(person.id) + '/lifecycle',
      );
      if (requestId === lifecycleRequest.current) setLifecycle(r);
    } catch (e: any) {
      if (requestId === lifecycleRequest.current)
        setLifecycleError(e.message || 'History could not be loaded.');
    }
  };

  useEffect(() => {
    setLifecycle(null);
    void loadLifecycle();
    return () => {
      lifecycleRequest.current += 1;
    };
  }, [person.id]);

  const separation = lifecycle?.separation;
  // Someone taken on again after leaving is not shown as having left.
  const left =
    separation?.status === 'COMPLETED' && person.status === 'INACTIVE' ? separation : null;
  const openCase =
    separation && ['OPEN', 'IN_PROGRESS'].includes(separation.status) ? separation : null;
  const history: any[] = lifecycle?.history || [];
  const joined = person.joined_on ? String(person.joined_on).slice(0, 10) : '';
  const busy = busyId === person.id;
  const canRemove = !left && !isSelf && (isSuperAdmin || !isTargetSuper);
  const mayChange = isSuperAdmin || !isTargetSuper;
  const active = person.status === 'ACTIVE';

  return (
    <>
      <Drawer
        isOpen
        onClose={close}
        title={person.full_name}
        subtitle={jobLine(person)}
        badge={<StatusPill value={person.status} />}
        footer={
          <>
            <Button
              variant="soft"
              size="small"
              disabled={busy || !mayChange}
              onClick={() => onUpdate(person, { wfhEnabled: !person.wfh_enabled })}
            >
              {person.wfh_enabled ? 'Disable' : 'Enable'} WFH
            </Button>
            <Button
              variant="soft"
              size="small"
              disabled={busy || !mayChange || (isSelf && active)}
              onClick={() => onUpdate(person, { status: active ? 'INACTIVE' : 'ACTIVE' })}
            >
              {active ? 'Deactivate' : 'Reactivate'}
            </Button>
            {canRemove && (
              <Button
                variant="danger"
                size="small"
                disabled={busy}
                onClick={() => setRemoving(true)}
              >
                Remove employee
              </Button>
            )}
          </>
        }
      >
        <div className={styles.profileTop}>
          <span className={`avatar ${styles.drawerAvatar}`} data-person-avatar>
            {photo ? <img src={photo} alt="" /> : initials(person.full_name)}
          </span>
          <div>
            <b>{person.email}</b>
            <small>{person.employee_code}</small>
          </div>
        </div>

        {left && (
          <p className={styles.leftNote} role="note">
            <b>Left on {formatDate(left.last_working_date)}.</b>{' '}
            {separationLabel(left.separation_type)}
            {left.reason ? ': ' + left.reason : ''}
          </p>
        )}
        {openCase && (
          <p className={styles.muted}>
            Exit in progress. Last working day: {formatDate(openCase.last_working_date)}.
          </p>
        )}

        <section className={styles.section} aria-label="Employment details">
          <h3>Employment</h3>
          <dl className={styles.facts}>
            <div>
              <dt>Position</dt>
              <dd>{person.position || person.title || 'Employee'}</dd>
            </div>
            <div>
              <dt>Department</dt>
              <dd>{person.department || 'General'}</dd>
            </div>
            <div>
              <dt>Joined on</dt>
              <dd>
                {joined ? formatDate(joined) : '—'}
                {joined && (
                  <small>
                    {tenure(joined, left ? String(left.last_working_date).slice(0, 10) : '')}
                  </small>
                )}
              </dd>
            </div>
            <div>
              <dt>{left ? 'Last working day' : 'Probation ends'}</dt>
              <dd>
                {left
                  ? formatDate(left.last_working_date)
                  : person.probation_end_date
                    ? formatDate(person.probation_end_date)
                    : '—'}
              </dd>
            </div>
            <div>
              <dt>Branch</dt>
              <dd>{person.branch || company.city}</dd>
            </div>
            <div>
              <dt>Access</dt>
              <dd>{info.fullLabel}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{person.phone || '—'}</dd>
            </div>
            <div>
              <dt>Late in the last 30 days</dt>
              <dd>{person.late_count ?? 0}</dd>
            </div>
          </dl>
        </section>

        <LeaveSummary
          key={person.id + joined + String(person.probation_end_date || '')}
          personId={person.id}
          personName={person.full_name}
          canEdit={canModifyRole}
        />

        <section className={styles.section} aria-label="Employment history" aria-busy={!lifecycle}>
          <h3>History</h3>
          {lifecycleError ? (
            <InlineError>{lifecycleError}</InlineError>
          ) : !lifecycle ? (
            <Spinner />
          ) : history.length ? (
            <ol className={styles.history}>
              {history.map((h) => (
                <li key={h.id}>
                  <time dateTime={String(h.effective_date).slice(0, 10)}>
                    {formatDate(h.effective_date)}
                  </time>
                  <div>
                    <b>{HISTORY_LABELS[h.event_type] || 'Update'}</b>
                    {(h.title || h.department) && (
                      <span>{[h.title, h.department].filter(Boolean).join(', ')}</span>
                    )}
                    {h.notes && <small>{h.notes}</small>}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className={styles.muted}>No history recorded yet.</p>
          )}
        </section>

        {canModifyRole && (
          <JoiningDateField
            key={person.id + joined}
            joined={joined}
            busy={busy}
            onSave={(joinedOn: string) => {
              // Move probation too, unless HR gave this person their own date.
              const ends = String(person.probation_end_date || '').slice(0, 10);
              const usual = !ends || (joined && ends === fourMonthsAfter(joined));
              onUpdate(person, {
                joinedOn,
                ...(usual ? { probationEndDate: fourMonthsAfter(joinedOn) } : {}),
              });
            }}
          />
        )}

        {isSuperAdmin && ['SUPER_ADMIN', 'ADMIN'].includes(person.role) && (
          <label className="form-field">
            <span>Attendance and leave</span>
            <div className="select-wrap">
              <select
                value={person.works_as || ''}
                onChange={(e) => onUpdate(person, { worksAs: e.target.value || null })}
                disabled={busy}
                aria-label="Attendance and leave"
              >
                <option value="EMPLOYEE">Employee rules</option>
                <option value="INTERN">Intern rules</option>
                <option value="">Not tracked (shared account)</option>
              </select>
              <ChevronDown size={14} />
            </div>
            <small>
              Their administrator access stays the same. Not tracked means they are left out of
              attendance and reports.
            </small>
          </label>
        )}

        {canModifyRole ? (
          <label className="form-field">
            <span>Role</span>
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
        ) : (
          <p className={styles.muted}>
            {info.fullLabel}.{' '}
            {isSelf
              ? 'You cannot change your own role.'
              : 'Only a Super Admin can change this account.'}
          </p>
        )}
      </Drawer>
      {removing && (
        <RemoveEmployeeModal
          person={person}
          openCase={openCase}
          close={() => setRemoving(false)}
          onDone={async () => {
            setRemoving(false);
            await onRemoved(person);
            await loadLifecycle();
          }}
        />
      )}
    </>
  );
}

const fourMonthsAfter = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + 4);
  // 31 October has no 31 February to land on: use the last day of that month.
  if (d.getUTCDate() !== day) d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
};

function JoiningDateField({ joined, busy, onSave }: any) {
  const [value, setValue] = useState(joined);
  return (
    <div className={styles.joiningDate}>
      <label className="form-field">
        <span>Joining date</span>
        <input
          type="date"
          aria-label="Correct joining date"
          value={value}
          max={getToday()}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <Button
        variant="soft"
        size="small"
        disabled={busy || !value || value === joined}
        onClick={() => onSave(value)}
      >
        Save date
      </Button>
      <small>This changes their leave, so check the earned leave opening balance afterwards.</small>
    </div>
  );
}

const SEPARATION_TYPES = [
  ['RESIGNATION', 'Resigned'],
  ['TERMINATION', 'Terminated'],
  ['CONTRACT_END', 'Contract ended'],
  ['RETIREMENT', 'Retired'],
  ['OTHER', 'Other'],
];
const separationLabel = (type: string) =>
  SEPARATION_TYPES.find(([value]) => value === type)?.[1] || 'Left';

const HISTORY_LABELS: Record<string, string> = {
  JOINED: 'Joined',
  PROMOTED: 'Promoted',
  TRANSFERRED: 'Transferred',
  ROLE_CHANGED: 'Role changed',
  PROBATION_COMPLETED: 'Probation completed',
  STATUS_CHANGED: 'Status changed',
  OTHER: 'Note',
};

// "2 yrs 3 mos" between two YYYY-MM-DD dates; `to` defaults to today.
function tenure(from: string, to = '') {
  const a = new Date(from + 'T00:00:00');
  const b = to ? new Date(to + 'T00:00:00') : new Date();
  const months =
    (b.getFullYear() - a.getFullYear()) * 12 +
    b.getMonth() -
    a.getMonth() -
    (b.getDate() < a.getDate() ? 1 : 0);
  if (!(months >= 1)) return 'Under a month';
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y && `${y} yr${y > 1 ? 's' : ''}`, m && `${m} mo${m > 1 ? 's' : ''}`]
    .filter(Boolean)
    .join(' ');
}

// "Remove" = the existing HR separation flow: open a case (or reuse an open one), then complete it.
// Completing sets the account INACTIVE and signs them out; attendance, leave and history are kept.
function RemoveEmployeeModal({ person, openCase, close, onDone }: any) {
  const [type, setType] = useState(openCase?.separation_type || 'RESIGNATION');
  const [date, setDate] = useState(
    openCase ? String(openCase.last_working_date).slice(0, 10) : getToday(),
  );
  const [reason, setReason] = useState(openCase?.reason || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Kept if completing it fails, so trying again finishes this exit instead of opening another.
  const startedCase = useRef('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      let caseId = openCase?.id || startedCase.current;
      if (!caseId) {
        const r = await post('/enterprise/admin/separations', {
          employeeId: person.id,
          separationType: type,
          lastWorkingDate: date,
          reason: reason.trim() || null,
        });
        caseId = r.id;
        startedCase.current = r.id;
      }
      await patch('/enterprise/admin/separations/' + caseId, { status: 'COMPLETED' });
      await onDone();
    } catch (err: any) {
      setError(err?.message || 'The employee could not be removed.');
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Remove employee"
      subtitle={`${person.full_name}, ${person.employee_code}`}
      close={close}
    >
      <ValidatedForm className="form-stack" onSubmit={submit}>
        <div className="inline-alert alert-warning" role="alert">
          <div>
            <strong>Their record is kept.</strong>
            <p className={styles.modalNote}>
              {person.full_name} leaves the active list and can no longer sign in. Attendance, leave
              and history stay on file with the date they left.
            </p>
          </div>
        </div>
        {openCase && (
          <p className={styles.muted}>
            This person already has an open exit case. It will be completed.
          </p>
        )}
        {error && <InlineError>{error}</InlineError>}
        <label className="form-field">
          <span>Reason for leaving</span>
          <div className="select-wrap">
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              disabled={!!openCase}
              aria-label="Reason for leaving"
            >
              {SEPARATION_TYPES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </div>
        </label>
        <label className="form-field">
          <span>Last working day</span>
          <input
            type="date"
            required
            max={getToday()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            disabled={!!openCase}
          />
        </label>
        <label className="form-field">
          <span>Note (optional)</span>
          <textarea
            maxLength={1000}
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={!!openCase}
          />
        </label>
        <div className="form-modal-actions">
          <Button variant="soft" type="button" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" loading={busy}>
            Remove employee
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}

// .5 shows as 3.5, whole numbers as 3.
const num = (n: any) => String(Math.round(Number(n || 0) * 100) / 100);

function LeaveSummary({ personId, personName, canEdit }: any) {
  const { notify } = useApp();
  const [row, setRow] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [opening, setOpening] = useState('0');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const request = useRef(0);

  const load = async () => {
    const requestId = ++request.current;
    setLoading(true);
    setError('');
    try {
      const r = await get('/admin/leave-attendance-summary/' + encodeURIComponent(personId));
      if (requestId !== request.current) return;
      setRow(r.row);
      setOpening(num(r.row?.earned?.opening));
    } catch (e: any) {
      if (requestId === request.current)
        setError(e.message || 'Leave and attendance could not be loaded.');
    } finally {
      if (requestId === request.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    return () => {
      request.current += 1;
    };
  }, [personId]);

  const days = Number(opening);
  const valid = opening.trim() !== '' && days >= 0 && days <= 365 && (days * 2) % 1 === 0;
  const changed = row ? days !== Number(row.earned.opening) : false;

  const saveOpening = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError('');
    try {
      await put('/admin/employees/' + encodeURIComponent(personId) + '/el-opening-balance', {
        days,
      });
      notify(personName + '’s opening earned leave balance was updated.');
      await load();
    } catch (err: any) {
      setSaveError(err.message || 'The opening balance could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const el = row?.earned;
  const cs = row?.casualSick;
  const fl = row?.floating;
  const at = row?.attendance;

  return (
    <section className={styles.leave} aria-label="Leave and attendance" aria-busy={loading}>
      <h3>Leave and attendance this year</h3>
      {error && (
        <>
          <InlineError>{error}</InlineError>
          <Button variant="soft" size="small" onClick={() => void load()} loading={loading}>
            Retry
          </Button>
        </>
      )}
      {!row && loading && <Spinner />}
      {row && (
        <>
          <dl className={styles.stats}>
            <div>
              <dt>Earned leave left</dt>
              <dd>{num(el.remaining)}</dd>
            </div>
            <div>
              <dt>Casual and sick left</dt>
              <dd>
                {num(cs.remaining)} <small>of {num(cs.entitlement)}</small>
              </dd>
            </div>
            <div>
              <dt>Floating left</dt>
              <dd>
                {num(fl.remaining)} <small>of {num(fl.entitlement)}</small>
              </dd>
            </div>
          </dl>
          <p className={styles.muted}>
            Earned leave: opening {num(el.opening)}, earned {num(el.accrued)}, used {num(el.used)},
            encashed {num(el.encashed)}, pending {num(el.pending)}.
          </p>
          <dl className={styles.stats}>
            <div>
              <dt>Present</dt>
              <dd>{num(at.present)}</dd>
            </div>
            <div>
              <dt>Late</dt>
              <dd>{num(at.late)}</dd>
            </div>
            <div>
              <dt>Half days</dt>
              <dd>{num(at.halfDays)}</dd>
            </div>
            <div>
              <dt>Absent</dt>
              <dd>{num(at.absent)}</dd>
            </div>
            <div>
              <dt>Leave days</dt>
              <dd>{num(at.leaveDays)}</dd>
            </div>
          </dl>
          {canEdit && (
            <form className={styles.opening} onSubmit={saveOpening}>
              <label htmlFor="el-opening-balance">Opening earned leave balance</label>
              <div className={styles.openingRow}>
                <input
                  id="el-opening-balance"
                  className={`input ${styles.openingInput}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={365}
                  step={0.5}
                  value={opening}
                  onChange={(e) => {
                    setOpening(e.target.value);
                    setSaveError('');
                  }}
                />
                <Button type="submit" size="small" disabled={!valid || !changed} loading={saving}>
                  Save
                </Button>
              </div>
              <p className={styles.muted}>Days carried in from before this system.</p>
              {saveError && <InlineError>{saveError}</InlineError>}
            </form>
          )}
        </>
      )}
    </section>
  );
}

function AddPersonModal({ close, onDone, isSuperAdmin }: any) {
  const defaultJoined = getToday();
  const defaultProbation = fourMonthsAfter(defaultJoined);
  const [values, setValues] = useState({
    employeeCode: '',
    fullName: '',
    email: '',
    userType: 'EMPLOYEE',
    title: 'Employee',
    position: 'Employee',
    branch: company.city,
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
      title="Add a person"
      subtitle="They can sign in with Google once their email is added."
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
            <span>Role</span>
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
            placeholder={exampleEmail}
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
              placeholder={company.city}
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
          <span>Probation ends</span>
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
          <span>Can ask to work from home</span>
        </label>
        <div className="form-modal-actions">
          <Button type="button" variant="soft" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Create account
          </Button>
        </div>
      </ValidatedForm>
    </Modal>
  );
}
