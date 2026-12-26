'use client';

import React, { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { type AlertState, readAlerts, turnOffAlerts, turnOnAlerts } from '@/lib/phone-alerts';
import { Button } from '@/components/ui/Button';
import { InlineError } from '@/components/ui/InlineError';
import styles from './notifications.module.css';

const TEXT: Record<Exclude<AlertState, 'hidden'>, string> = {
  on: 'On for this device. An alert says what happened, never the details, and opens the right page.',
  off: 'Get an alert on this device when a request is answered or needs you, even when HRMS is closed.',
  blocked:
    'Alerts are blocked for HRMS in this browser. Allow notifications for this site in the browser’s settings, then reload this page.',
  install:
    'On an iPhone or iPad, add HRMS to the Home Screen first: open it in Safari, tap Share, then Add to Home Screen. Open HRMS from there and turn on alerts on this page.',
  unsupported: 'This browser cannot show alerts. Try Chrome, Edge, Firefox or Safari.',
};

export function PhoneAlerts() {
  const { user, notify } = useApp();
  const [state, setState] = useState<AlertState>('hidden');
  const [publicKey, setPublicKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    readAlerts()
      .then((alerts) => {
        if (!live) return;
        setPublicKey(alerts.publicKey);
        setState(alerts.state);
      })
      // The list below still works, so a switch that could not load is simply not offered.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const change = async () => {
    setBusy(true);
    setError('');
    try {
      if (state === 'on') {
        await turnOffAlerts();
        setState('off');
        notify('Phone alerts are off for this device.');
      } else {
        const next = await turnOnAlerts(publicKey, user.id);
        setState(next);
        if (next === 'on') notify('Phone alerts are on for this device.');
      }
    } catch (e: any) {
      setError(e?.status ? e.message : 'This browser could not turn on alerts. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (state === 'hidden') return null;
  return (
    <section className={`card ${styles.alerts}`} aria-labelledby="phone-alerts-title">
      <BellRing size={20} aria-hidden="true" />
      <div>
        <h2 id="phone-alerts-title">Phone alerts</h2>
        <p>{TEXT[state]}</p>
        {error && <InlineError>{error}</InlineError>}
      </div>
      {(state === 'on' || state === 'off') && (
        <Button
          variant={state === 'on' ? 'soft' : 'primary'}
          onClick={() => void change()}
          loading={busy}
          disabled={busy}
        >
          {state === 'on' ? 'Turn off phone alerts' : 'Turn on phone alerts'}
        </Button>
      )}
    </section>
  );
}
