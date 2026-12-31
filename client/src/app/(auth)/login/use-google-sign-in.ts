import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { post } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { getSafeReturnUrl } from '@/lib/auth-utils';
import { withMotion } from '@/lib/motion';

// Google draws its button at a fixed width, between these two.
const BUTTON_WIDTH = { least: 200, most: 320 };

/**
 * Resolves once the home page has taken the place of this screen. It gives up after a moment, so a
 * slow connection never holds anyone at the door: the page then simply appears when it is ready.
 */
const homeShown = () =>
  new Promise<boolean>((resolve) => {
    const shown = () => !document.querySelector('.login-page, .loading-screen');
    const finish = (result: boolean) => {
      watch.disconnect();
      window.clearTimeout(limit);
      resolve(result);
    };
    const watch = new MutationObserver(() => shown() && finish(true));
    const limit = window.setTimeout(() => finish(shown()), 900);
    watch.observe(document.body, { childList: true, subtree: true });
    if (shown()) finish(true);
  });

/** Signing in with Google, for Falchion's screen and for the plain one other companies get. */
export function useGoogleSignIn() {
  const { setUser } = useApp();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [buttonWidth, setButtonWidth] = useState(BUTTON_WIDTH.most);
  const buttonSpace = useRef<HTMLDivElement>(null);

  // The button takes the room its box has, so it never runs past the edge.
  useLayoutEffect(() => {
    const space = buttonSpace.current;
    if (!space) return;
    const fit = () =>
      setButtonWidth(
        Math.max(
          BUTTON_WIDTH.least,
          Math.min(BUTTON_WIDTH.most, Math.floor(space.getBoundingClientRect().width)),
        ),
      );
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(space);
    return () => watch.disconnect();
  }, []);

  // The home pages are fetched while Google checks the account, so the way in is short.
  useEffect(() => {
    if (!busy) return;
    router.prefetch('/');
    router.prefetch('/admin');
  }, [busy, router]);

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
      const destination = getSafeReturnUrl(result.user.platform);
      withMotion(
        'sign-in',
        () => {
          setUser(result.user);
          router.replace(destination);
        },
        undefined,
        homeShown,
      );
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };

  return {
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
  };
}
