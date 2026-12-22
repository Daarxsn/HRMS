'use client';

import { useEffect, useRef } from 'react';

/**
 * Runs `run` straight away, then every `everyMs` while the tab is visible, and on returning to the
 * tab if the last run was at least `returnAfterMs` ago. A changed `restartKey` runs it again.
 *
 * Every read is billed on Firestore, so before shortening an interval measure what it costs with
 * server/scripts/firestore-checks/measure-reads.mjs.
 */
export function useVisibleRefresh(
  run: () => void,
  everyMs: number,
  { returnAfterMs = 60_000, restartKey = '' }: { returnAfterMs?: number; restartKey?: string } = {},
) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    let lastRun = -Infinity;
    const runIfDue = (gapMs: number) => {
      if (document.visibilityState !== 'visible' || Date.now() - lastRun < gapMs) return;
      lastRun = Date.now();
      latest.current();
    };
    const onVisibilityChange = () => runIfDue(returnAfterMs);
    runIfDue(0);
    const timer = window.setInterval(() => runIfDue(0), everyMs);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [everyMs, returnAfterMs, restartKey]);
}
