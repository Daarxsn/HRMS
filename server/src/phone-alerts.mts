// Phone alerts: a short message on someone's phone or computer when HRMS has news for them. They
// are off until PUSH_PUBLIC_KEY and PUSH_PRIVATE_KEY are set, and off for a person until they turn
// them on for a device.
//
// An alert can be read on a locked phone by anyone holding it, so it never repeats the
// notification: the wording comes from the list below, with no names, leave types, reasons or notes.
import crypto from 'node:crypto';
import { sendNotification } from 'web-push';
import { listDevices, removeDevices } from './store/alert-store.mts';

export type PhoneAlert = { title: string; body: string; url: string };

const SEND_TIMEOUT_MS = 4000;
const GENERAL: PhoneAlert = {
  title: 'You have a new notification',
  body: 'Open HRMS to see it.',
  url: '/notifications',
};
const REVIEW: Record<string, string> = {
  leave: 'A leave request needs your decision',
  wfh: 'A work from home request needs your decision',
  correction: 'An attendance correction needs your decision',
  flex: 'A flexible start needs your decision',
  late: 'A late arrival needs your decision',
};
const DECIDED: Record<string, [string, string]> = {
  leave: ['Your leave request', '/leave'],
  wfh: ['Your work from home request', '/wfh'],
  correction: ['Your attendance correction', '/attendance'],
  flex: ['Your flexible start', '/attendance'],
};
const NEWS: Record<string, [string, string]> = {
  late: ['HR reviewed your late arrival', '/attendance'],
  payslip: ['Your payslip is ready', '/documents'],
  policy: ['There is a policy to read and sign', '/policies'],
  cover: ['You are covering for a colleague', '/leave'],
  checkout: ['You have not checked out yet', '/attendance'],
};

/** What the phone shows for a notification, and the page it opens. Tapping never decides anything. */
export function alertFor(kind: string, entity: any): PhoneAlert {
  const type = String(entity?.type || '');
  if (kind === 'ANNOUNCEMENT') return { ...GENERAL, title: 'There is a new announcement' };
  if (kind === 'REQUEST') {
    if (type === 'encashment')
      return {
        ...GENERAL,
        title: 'A leave encashment needs your decision',
        url: '/admin/hr/encashments',
      };
    if (REVIEW[type] && entity.id)
      return {
        ...GENERAL,
        title: REVIEW[type],
        url: `/admin/approvals?${new URLSearchParams({ type, id: String(entity.id) })}`,
      };
    return GENERAL;
  }
  if (DECIDED[type] && ['APPROVED', 'REJECTED'].includes(entity.decision)) {
    const [what, url] = DECIDED[type];
    const answer = entity.decision === 'APPROVED' ? 'approved' : 'declined';
    return { ...GENERAL, title: `${what} was ${answer}`, url };
  }
  if (NEWS[type]) return { ...GENERAL, title: NEWS[type][0], url: NEWS[type][1] };
  return GENERAL;
}

// The push services of Chrome and Android, Firefox, Apple and Windows. HRMS sends to the address a
// browser gives it, so any other address is refused: it could point at a private server.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];
export function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      PUSH_HOSTS.some((host) => host.test(url.hostname))
    );
  } catch {
    return false;
  }
}

export const deviceId = (endpoint: string) =>
  crypto.createHash('sha256').update(endpoint).digest('hex');

const bytes = (value: string) => Buffer.from(value, 'base64url').length;

/** The keys, or null when they are missing or do not belong together: alerts are then simply off. */
export function pushKeys(env: NodeJS.ProcessEnv = process.env) {
  const publicKey = String(env.PUSH_PUBLIC_KEY || '').trim();
  const privateKey = String(env.PUSH_PRIVATE_KEY || '').trim();
  if (bytes(publicKey) !== 65 || bytes(privateKey) !== 32) return null;
  try {
    const pair = crypto.createECDH('prime256v1');
    pair.setPrivateKey(Buffer.from(privateKey, 'base64url'));
    if (pair.getPublicKey('base64url') !== publicKey) return null;
  } catch {
    return null;
  }
  const origin = String(env.APP_ORIGIN || '')
    .split(',')[0]
    .trim();
  // The push services want to know who is sending. A local address is refused, so tests use this one.
  const subject = origin.startsWith('https://') ? origin : 'mailto:hrms@example.com';
  return { subject, publicKey, privateKey };
}

/**
 * Sends the alert for a notification that was just saved. Never throws and never waits long: the
 * notification is already in HRMS, so a phone that cannot be reached must not fail the request.
 */
export async function sendPhoneAlerts(
  employeeIds: string[],
  kind: string,
  entity: any,
  send: typeof sendNotification = sendNotification,
) {
  const vapidDetails = pushKeys();
  const ids = (employeeIds || []).filter(Boolean);
  if (!vapidDetails || !ids.length) return;
  try {
    const devices = await listDevices(ids);
    const payload = JSON.stringify(alertFor(kind, entity));
    const gone = devices.filter((device) => !device.live).map((device) => device.id);
    await Promise.all(
      devices
        .filter((device) => device.live)
        .map(async (device) => {
          try {
            await send(
              { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
              payload,
              { vapidDetails, TTL: 12 * 3600, urgency: 'high', timeout: SEND_TIMEOUT_MS },
            );
          } catch (error: any) {
            // The browser was removed or alerts were turned off in its settings.
            if ([404, 410].includes(error?.statusCode)) gone.push(device.id);
            else logFailure(error);
          }
        }),
    );
    await removeDevices(gone);
  } catch (error) {
    logFailure(error);
  }
}

// The status only: the address of a device is private to its owner.
const logFailure = (error: any) =>
  console.warn(
    JSON.stringify({
      type: 'phone_alert_failed',
      status: error?.statusCode ?? null,
      code: error?.code ?? error?.name ?? null,
    }),
  );
