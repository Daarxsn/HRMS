'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { skyAt, type Sky } from '@/lib/pune-sky';
import styles from './login.module.css';

const everyMinute = (update: () => void) => {
  const timer = window.setInterval(update, 60_000);
  return () => window.clearInterval(timer);
};

/**
 * The photo, with the sky outside its window and the light on its wall emblem laid over it.
 * The photo itself is taken at sunset, so only the other three skies are pictures of their own, and
 * only the one in use is fetched. Until it has arrived, or if it never does, the sunset shows.
 */
export function LoginScene() {
  const sky = useSyncExternalStore<Sky>(
    everyMinute,
    () => skyAt(new Date()),
    () => 'sunset',
  );
  const [ready, setReady] = useState<Sky>('sunset');

  useEffect(() => {
    if (sky === 'sunset') return;
    const picture = new Image();
    picture.onload = () => setReady(sky);
    picture.src = `/login-sky-${sky}.webp`;
    return () => {
      picture.onload = null;
    };
  }, [sky]);

  return (
    <div className={`${styles.scene} login-scene`} data-sky={sky} aria-hidden="true">
      {sky !== 'sunset' && ready === sky && (
        <div
          key={sky}
          className={styles.sky}
          style={{ '--part': `url('/login-sky-${sky}.webp')` } as React.CSSProperties}
        />
      )}
      <div className={styles.wall} />
      <div className={`${styles.emblem} login-emblem`} />
    </div>
  );
}
