'use client';

import React, { useState } from 'react';
import { patch, post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { Button } from '@/components/ui/Button';
import { InlineError } from '@/components/ui/InlineError';
import ValidatedForm from '@/components/ui/ValidatedForm';
import styles from './CompleteDetails.module.css';

export const detailsMissing = (user: any) => Boolean(user) && (!user.joined_on || !user.phone);

// Shown in place of the portal until the person has given their phone number and joining date.
// `onSkip` is passed only for administrators who are not tracked as staff, such as a shared account.
export function CompleteDetails({ onSkip }: { onSkip?: () => void }) {
  const { user, setUser, notify, today } = useApp();
  const askJoined = !user.joined_on;
  const [phone, setPhone] = useState(user.phone || '');
  const [joinedOn, setJoinedOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { profile } = await patch('/account/profile', {
        phone: phone.trim(),
        ...(askJoined ? { joinedOn } : {}),
      });
      setUser((current: any) => ({ ...current, ...profile }));
      notify('Your details were saved.');
    } catch (err: any) {
      setError(err.message || 'Your details could not be saved.');
      setBusy(false);
    }
  };

  const signOut = async () => {
    try {
      await post('/auth/logout');
    } catch {}
    setUser(null);
  };

  return (
    <main className={styles.page}>
      <section className={`card ${styles.panel}`} aria-labelledby="complete-details-title">
        <img className={styles.logo} src="/falchion-xeniaa-horizontal.svg" alt="Falchion Xeniaa" />
        <h1 id="complete-details-title">
          Welcome, {String(user.full_name || '').split(' ')[0] || 'there'}
        </h1>
        <p>Add these details to finish setting up your account.</p>
        <ValidatedForm className="form-stack" onSubmit={save}>
          <label className="form-field">
            <span>Phone number</span>
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              value={phone}
              maxLength={32}
              pattern="[+0-9][0-9 \-]{7,}"
              title="Use digits, such as +91 98765 43210."
              placeholder="+91 …"
              onChange={(e) => setPhone(e.target.value)}
              required
            />
          </label>
          {askJoined && (
            <label className="form-field">
              <span>Joining date</span>
              <input
                name="joinedOn"
                type="date"
                autoComplete="off"
                value={joinedOn}
                min="1970-01-01"
                max={today}
                onChange={(e) => setJoinedOn(e.target.value)}
                aria-describedby="complete-details-joined-help"
                required
              />
              <small id="complete-details-joined-help">
                Check it before you save. It decides your leave, and only an administrator can
                change it later.
              </small>
            </label>
          )}
          {error && <InlineError>{error}</InlineError>}
          <div className={styles.actions}>
            <Button type="submit" loading={busy}>
              Save and continue
            </Button>
            {onSkip && (
              <Button variant="soft" onClick={onSkip} disabled={busy}>
                Not now
              </Button>
            )}
            <Button variant="soft" onClick={signOut} disabled={busy}>
              Sign out
            </Button>
          </div>
        </ValidatedForm>
      </section>
    </main>
  );
}
