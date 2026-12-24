'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { GoogleLogin } from '@react-oauth/google';
import { CalendarDays, CircleAlert, MapPin, ShieldCheck, Users } from 'lucide-react';
import { post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { getSafeReturnUrl } from '@/lib/auth-utils';
import { IconLogo } from '@/components/ui/IconLogo';
import { Spinner } from '@/components/ui/Spinner';
import styles from './login.module.css';

// Google draws its button at a fixed width. Below 476px the full 320px does not fit, so it gets what
// is left after the side spacing set for phones in login.module.css (58px a side).
const googleButtonWidth = () =>
  typeof window === 'undefined' || window.innerWidth >= 476
    ? 320
    : Math.max(200, Math.min(320, window.innerWidth - 116));

function LockKeyholeIcon() {
  return <ShieldCheck size={14} />;
}

export default function LoginClient() {
  const { setUser } = useApp();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [buttonWidth, setButtonWidth] = useState(googleButtonWidth);

  useEffect(() => {
    const fit = () => setButtonWidth(googleButtonWidth());
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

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
    <div className={`${styles.loginPage} login-page`}>
      <section
        className={`${styles.loginArt} login-art`}
        aria-label="Welcome to the Falchion Xeniaa people portal"
      >
        <div className="login-art-top">
          <img
            className="login-reference-brand"
            src="/falchion-xeniaa-horizontal.svg"
            alt="Falchion Xeniaa"
          />
          <span className="login-brand-divider" />
          <span className="login-brand-caption">
            PEOPLE
            <br /> & CULTURE
          </span>
        </div>
        <div className="login-art-copy">
          <div className="art-label">
            <span className="pulse-dot" /> PEOPLE · WORKPLACE · TRUST
          </div>
          <h1>
            THE
            <br />
            WORKPLACE
            <br />
            BUILDS
            <br />
            <em>PEOPLE.</em>
          </h1>
          <p>A modern HR platform for teams that aim higher.</p>
          <div className="login-feature-row" aria-label="People portal features">
            <div className="login-feature">
              <span className="login-feature-icon">
                <CalendarDays size={17} />
              </span>
              <span>
                <b>Your time</b>
                <small>Attendance & leave</small>
              </span>
            </div>
            <div className="login-feature">
              <span className="login-feature-icon">
                <Users size={17} />
              </span>
              <span>
                <b>Your people</b>
                <small>Team & workplace</small>
              </span>
            </div>
            <div className="login-feature">
              <span className="login-feature-icon">
                <ShieldCheck size={17} />
              </span>
              <span>
                <b>Your space</b>
                <small>Secure by design</small>
              </span>
            </div>
          </div>
        </div>
        <div className="login-art-footer">
          <span>CULTURE TODAY. STRONGER TOMORROW.</span>
          <span>EST. PUNE · INDIA</span>
        </div>
      </section>
      <section className={`${styles.loginPanel} login-panel`} aria-label="Sign in">
        <div className="login-panel-inner">
          <div className="mobile-login-brand">
            <IconLogo />
            <span>FALCHION XENIAA</span>
          </div>
          <div className="login-access-mark">
            <span className="login-access-icon">
              <ShieldCheck size={17} />
            </span>
            <span>YOUR WORKSPACE, SECURED</span>
          </div>
          <div className="eyebrow">THE PEOPLE PORTAL</div>
          <h2>
            Welcome back<span className="login-title-period">.</span>
          </h2>
          <p className="login-lede">
            Sign in with your Google account to access Falchion Xeniaa HRMS.
          </p>
          <div className="login-auth-card">
            <div className="login-auth-card-heading">
              <span className="login-google-g">G</span>
              <span>
                <b>Continue with Google</b>
                <small>Use your authorised work account</small>
              </span>
              <ShieldCheck size={17} className="login-auth-shield" />
            </div>
            {googleClientId ? (
              <div className="google-login-wrap">
                {busy ? (
                  <div className="google-loading">
                    <Spinner /> Verifying your account…
                  </div>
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
            ) : (
              <div className="setup-note">
                <ShieldCheck size={18} />
                <span>
                  Google Sign-In becomes available after an administrator adds OAuth client details
                  in the deployment settings.
                </span>
              </div>
            )}
            {error && (
              <div className="inline-alert alert-error">
                <CircleAlert size={17} />
                {error}
              </div>
            )}
            <label className={`${styles.rememberToggle} login-remember-toggle`}>
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                aria-label="Keep me signed in on this device for 30 days"
                className={styles.rememberCheckbox}
              />
              <span>Keep me signed in on this device for 30 days</span>
            </label>
            <div className="login-auth-assurance">
              <LockKeyholeIcon /> Your account is verified securely by Google.
            </div>
          </div>
        </div>
        <div className="login-trust">
          <span aria-label="Secure Google sign-in">
            <ShieldCheck size={14} /> Secure Google sign-in
          </span>
          <span>
            <LockKeyholeIcon /> Encrypted data
          </span>
          <span>
            <MapPin size={14} /> Location only when you check in
          </span>
        </div>
        <div className="login-footer">
          <span>Need access?</span> Contact your Falchion Xeniaa administrator.
        </div>
      </section>
    </div>
  );
}
