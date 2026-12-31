// Turning phone alerts on and off for this browser. The server side is server/src/phone-alerts.mts;
// what an alert looks like when it arrives is in public/sw.js.
import { del, get, post } from './api';

export type AlertState =
  | 'hidden' // not set up on the server
  | 'install' // an iPhone or iPad that has to add HRMS to the Home Screen first
  | 'unsupported'
  | 'blocked'
  | 'off'
  | 'on';

/** Whose alerts this browser gets. Kept here so the next person to sign in does not get them too. */
const OWNER = 'hrms-alerts-owner';

const supported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const onApple = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  // iPads introduce themselves as a Mac.
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const currentSubscription = async () =>
  (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null;

async function idOf(endpoint: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const keyBytes = (key: string) =>
  Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

export async function readAlerts(): Promise<{ state: AlertState; publicKey: string }> {
  const { publicKey, devices } = await get('/account/alerts');
  if (!publicKey) return { state: 'hidden', publicKey: '' };
  if (!supported()) return { state: onApple() ? 'install' : 'unsupported', publicKey };
  if (Notification.permission === 'denied') return { state: 'blocked', publicKey };
  const subscription = await currentSubscription();
  const on = Boolean(subscription) && devices.includes(await idOf(subscription!.endpoint));
  return { state: on ? 'on' : 'off', publicKey };
}

/** Asks the browser for permission, so it must be called straight from a tap. */
export async function turnOnAlerts(publicKey: string, userId: string): Promise<AlertState> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  // One left from before may belong to someone else or to an old key.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  });
  try {
    const { endpoint, keys } = subscription.toJSON();
    await post('/account/alerts', { endpoint, keys });
  } catch (error) {
    await subscription.unsubscribe().catch(() => {});
    throw error;
  }
  try {
    localStorage.setItem(OWNER, userId);
  } catch {}
  await registration
    .showNotification('Phone alerts are on', {
      body: 'This is what an alert from HRMS looks like.',
      icon: '/brand/icon-192.png',
      tag: 'hrms-on',
      data: { url: '/notifications' },
    })
    .catch(() => {});
  return 'on';
}

/** Stops alerts in this browser. What was sent to it before stops working by itself. */
export async function forgetAlerts() {
  try {
    localStorage.removeItem(OWNER);
    if (supported()) await (await currentSubscription())?.unsubscribe();
  } catch {}
}

export async function turnOffAlerts() {
  const subscription = await currentSubscription();
  if (subscription) await del(`/account/alerts/${await idOf(subscription.endpoint)}`);
  await forgetAlerts();
}

/** Someone else signed in here: the alerts of the person before them stop. */
export async function keepAlertsPrivate(userId: string) {
  let owner: string | null = null;
  try {
    owner = localStorage.getItem(OWNER);
  } catch {}
  if (owner && owner !== userId) await forgetAlerts();
}
