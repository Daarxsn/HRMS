import crypto from 'node:crypto';

/** Whether a request carries a secret we set, as `Authorization: Bearer …`. A short or missing secret never matches. */
export function bearerMatches(req: any, secret: string | undefined): boolean {
  const expected = Buffer.from(String(secret || ''));
  const authorization = String(req.get('Authorization') || '');
  if (expected.length < 32 || !authorization.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(authorization.slice(7));
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}
