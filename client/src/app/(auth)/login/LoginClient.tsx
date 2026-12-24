'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { GoogleLogin } from '@react-oauth/google';
import { post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { getSafeReturnUrl } from '@/lib/auth-utils';
import { InlineError } from '@/components/ui/InlineError';
import { Spinner } from '@/components/ui/Spinner';
import styles from './login.module.css';

export default function LoginClient() {
  const { setUser } = useApp();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  // Google draws its own button at a fixed width, so it is told what fits a narrow phone.
  const [buttonWidth] = useState(() =>
    typeof window === 'undefined' ? 320 : Math.min(320, window.innerWidth - 48),
  );

  const googleClientId =
    typeof process !== 'undefined'
      ? process.env?.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
        process.env?.VITE_GOOGLE_CLIENT_ID ||
        process.env?.GOOGLE_CLIENT_ID
      : '';

  const signIn = async (credential: string) => {
    setBusy(true);
    setError('');
    try {
      const result = await post('/auth/google', { credential, rememberMe });
      setUser(result.user);
      const destination = getSafeReturnUrl(result.user.platform);
      router.replace(destination);
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <div className={`${styles.page} login-page`}>
      <section className={`${styles.art} login-art`}>
        <img src="/falchion-xeniaa-horizontal.svg" alt="Falchion Xeniaa" />
        <h1>The workplace builds people.</h1>
      </section>
      <main className={`${styles.panel} login-panel`}>
        <div className={`${styles.form} login-panel-inner`}>
          <h2>Welcome back</h2>
          <p>Use the Google account your administrator added.</p>
          <div className={`${styles.google} login-auth-card`}>
            {!googleClientId ? (
              <p className={styles.note}>
                Google sign-in is not set up on this site yet. Ask your administrator to add it.
              </p>
            ) : busy ? (
              <span className={styles.busy} role="status">
                <Spinner /> Signing you in…
              </span>
            ) : (
              <GoogleLogin
                onSuccess={(r) =>
                  r.credential
                    ? signIn(r.credential)
                    : (setBusy(false),
                      setError('Google did not return a sign-in credential. Please try again.'))
                }
                onError={() => {
                  setBusy(false);
                  setError('Google sign-in could not start. Please try again.');
                }}
                size="large"
                shape="rectangular"
                theme="outline"
                text="continue_with"
                width={String(buttonWidth)}
              />
            )}
          </div>
          {error && <InlineError>{error}</InlineError>}
          <label className={styles.remember}>
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            <span>Keep me signed in on this device for 30 days</span>
          </label>
        </div>
        <footer className={`${styles.footer} login-footer`}>
          <p>Your location is used only when you check in.</p>
          <p>No access yet? Contact your administrator.</p>
        </footer>
      </main>
    </div>
  );
}
