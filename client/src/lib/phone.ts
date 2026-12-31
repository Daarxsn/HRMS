'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/** The width below which the app has tabs, sheets and one column. The stylesheets use the same number. */
export const PHONE = '(max-width: 760px)';

const watch = (changed: () => void) => {
  const query = window.matchMedia(PHONE);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};

/** True on a phone. Only for a screen that is put together differently there; looks belong in CSS. */
export function useIsPhone() {
  return useSyncExternalStore(
    watch,
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

/** A light tap you can feel, where the phone allows it. */
export function buzz() {
  try {
    navigator.vibrate?.(14);
  } catch {
    /* Only a nicety. */
  }
}

/**
 * The Request button opens a page with ?ask=…, and the page answers by opening that form. The question
 * is taken out of the address at once, so going back or reloading does not ask it again.
 */
export function useAsk(answer: (what: string) => void) {
  const ask = useSearchParams().get('ask');
  const router = useRouter();
  const pathname = usePathname();
  const latest = useRef(answer);
  useEffect(() => {
    latest.current = answer;
  });
  useEffect(() => {
    if (!ask) return;
    latest.current(ask);
    router.replace(pathname, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);
}

const openNow: (() => void)[] = [];

/**
 * On a phone the Back button closes what is open on top, instead of leaving the page. Browsers tell the
 * page about Back with CloseWatcher; the Android app has no such thing, so it calls window.closeTop
 * first (MainActivity.java) and goes back a page only if nothing was open.
 */
export function closeOnBack(close: () => void) {
  openNow.push(close);
  (window as any).closeTop = () => {
    const top = openNow.at(-1);
    top?.();
    return Boolean(top);
  };
  const CloseWatcher = (window as any).CloseWatcher;
  const watcher = CloseWatcher && window.matchMedia(PHONE).matches ? new CloseWatcher() : undefined;
  if (watcher) watcher.onclose = close;
  return () => {
    openNow.splice(openNow.lastIndexOf(close), 1);
    watcher?.destroy();
  };
}
