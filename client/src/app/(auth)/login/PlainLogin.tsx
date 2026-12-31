'use client';

import React from 'react';
import { GoogleLogin } from '@react-oauth/google';
import { company } from '@/lib/company';
import { InlineError } from '@/components/ui/InlineError';
import { Spinner } from '@/components/ui/Spinner';
import { useGoogleSignIn } from './use-google-sign-in';
import styles from './plain-login.module.css';

/** The sign-in page of every company except Falchion Xeniaa: its logo, its name and one button. */
export default function PlainLogin() {
  const {
    busy,
    setBusy,
    error,
    setError,
    rememberMe,
    setRememberMe,
    buttonWidth,
    buttonSpace,
    googleClientId,
    signIn,
  } = useGoogleSignIn();

  return (
    <main className={`${styles.page} login-page`}>
      <section className={`card ${styles.panel}`} aria-labelledby="sign-in-title">
        {/* On white in both themes: a company's logo is made for paper. */}
        <span className={styles.logo}>
          <img src="/brand/horizontal.svg" alt={company.name} />
        </span>
        <h1 id="sign-in-title">Sign in to {company.name}</h1>
        <p>Use your work Google account to see your attendance, leave and requests.</p>
        {googleClientId ? (
          <div ref={buttonSpace} className={`${styles.google} google-login-wrap`}>
            {busy ? (
              <span className={styles.checking} role="status">
                <Spinner /> Checking your account…
              </span>
            ) : (
              <GoogleLogin
                onSuccess={(r) => {
                  if (r.credential) return void signIn(r.credential);
                  setBusy(false);
                  setError('Google did not return a sign-in credential. Please try again.');
                }}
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
        ) : (
          <p className={`${styles.note} setup-note`}>
            Google sign-in works once an administrator adds the Google client ID in the settings.
          </p>
        )}
        {error && <InlineError>{error}</InlineError>}
        <label className={styles.remember}>
          <input
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
          />
          <span>Keep me signed in on this device for 30 days</span>
        </label>
        <p className={styles.help}>Cannot sign in? Ask your administrator to add your account.</p>
      </section>
    </main>
  );
}
