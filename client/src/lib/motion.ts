import { flushSync } from 'react-dom';

/**
 * Lets the browser carry the old picture into the new one while React changes the page.
 * The styles for each kind are at the end of system.css. Where the browser cannot do it, or the
 * person asked for less motion, the change simply happens.
 */
export type MotionKind = 'theme' | 'person' | 'queue' | 'check-in' | 'check-out' | 'sign-in';

type ViewTransition = {
  finished: Promise<void>;
  ready: Promise<void>;
  skipTransition: () => void;
};
type Transitions = Document & {
  startViewTransition?: (update: () => void | Promise<void>) => ViewTransition;
};

let latest = 0;

/**
 * `arrived` is for a change that ends on another page: the movement waits for it, and is left out if
 * it answers false. The page is held still meanwhile, so it must answer within a second.
 */
export function withMotion(
  kind: MotionKind,
  update: () => void,
  after?: () => void,
  arrived?: () => Promise<boolean>,
) {
  const page = document as Transitions;
  if (
    !page.startViewTransition ||
    document.hidden ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    update();
    after?.();
    return;
  }
  const turn = ++latest;
  const root = document.documentElement;
  root.dataset.motion = kind;
  // Lets one part of the page turn into another: the styles name the first before, the second after.
  root.dataset.motionStep = 'before';
  const transition = page.startViewTransition(() => {
    flushSync(update);
    if (!arrived) {
      root.dataset.motionStep = 'after';
      return;
    }
    return arrived().then((there) => {
      root.dataset.motionStep = 'after';
      if (!there) transition.skipTransition();
    });
  });
  // A newer change replaces this one; that is expected, not a fault.
  transition.ready.catch(() => {});
  const done = () => {
    if (turn === latest) {
      delete root.dataset.motion;
      delete root.dataset.motionStep;
    }
    after?.();
  };
  transition.finished.then(done, done);
}

/** Where a theme change opens from: the control that was used, or the top right corner. */
export function setMotionOrigin(control: Element | null) {
  const box = control && control !== document.body ? control.getBoundingClientRect() : null;
  const seen = box && box.width > 0 && box.bottom > 0 && box.top < window.innerHeight;
  const x = seen ? box.left + box.width / 2 : window.innerWidth;
  const y = seen ? box.top + box.height / 2 : 0;
  const reach = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const { style } = document.documentElement;
  style.setProperty('--motion-x', `${x}px`);
  style.setProperty('--motion-y', `${y}px`);
  style.setProperty('--motion-r', `${Math.ceil(reach)}px`);
}
