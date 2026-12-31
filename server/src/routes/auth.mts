import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import {
  claimGoogleSignIn,
  createSession,
  getActiveEmployeeByEmail,
  listActiveEmployeesForDemo,
  listActiveSessions,
  revokeOtherSessions,
  revokeOwnSession,
  revokeSessionBySid,
  signOutEverywhere,
} from '../store/auth-store.mts';
import { authCookieOptions, signToken, audit, publicUser, parseDeviceName } from '../security.mts';
import { requireAuth } from '../security.mts';
import { ruleBook } from '../store/rules-store.mts';
import { asyncRoute } from '../validate.mts';

const router = Router();
// Keep login attempts stricter than authenticated session-management requests.
// Counts failed sign-ins only: staff share the office IP, so counting successes would cap
// the whole office at 10 sign-ins per 15 minutes.
const googleLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
});
const googleClient = new OAuth2Client();

/** What the pages start from: who is signed in, and every version of the company's rules. */
const startOf = async (user: any) => ({ user: publicUser(user), rules: await ruleBook() });

async function createAndPersistSession(user: any, req: any, rememberMe: boolean) {
  const sessionId = crypto.randomUUID();
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 500);
  const ipAddress = String(req.ip || '').slice(0, 45);
  const deviceName = parseDeviceName(userAgent);
  const maxAgeMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 8 * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + maxAgeMs).toISOString().slice(0, 19).replace('T', ' ');

  try {
    await createSession({
      id: sessionId,
      employeeId: user.id,
      deviceName,
      userAgent,
      ipAddress,
      rememberMe,
      expiresAt,
    });
  } catch (err: any) {
    console.warn(
      JSON.stringify({ type: 'session_persistence_skipped', error: String(err?.message || err) }),
    );
  }

  const token = signToken(user, rememberMe, sessionId);
  return { token, sessionId, rememberMe };
}

router.get(
  '/demo-users',
  asyncRoute(async (req, res) => {
    if (process.env.NODE_ENV === 'production' || process.env.DEMO_AUTH_ENABLED !== 'true')
      return res.json({ enabled: false, users: [] });
    const users = await listActiveEmployeesForDemo();
    res.json({ enabled: true, users });
  }),
);

router.post(
  '/demo',
  asyncRoute(async (req, res) => {
    if (process.env.NODE_ENV === 'production' || process.env.DEMO_AUTH_ENABLED !== 'true')
      return res.status(404).json({ error: 'Demo sign-in is disabled.' });
    const email = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    const rememberMe = req.body?.rememberMe === undefined ? true : Boolean(req.body?.rememberMe);
    const user = await getActiveEmployeeByEmail(email);
    if (!user) return res.status(401).json({ error: 'This demo account is not available.' });
    const start = await startOf(user);
    const session = await createAndPersistSession(user, req, rememberMe);
    res.cookie('fx_session', session.token, authCookieOptions(rememberMe)).json(start);
    await audit({
      actorId: user.id,
      action: 'AUTH_DEMO_SIGN_IN',
      entityType: 'employee',
      entityId: user.id,
      details: { rememberMe, sessionId: session.sessionId },
      ipAddress: req.ip,
    });
  }),
);

router.post(
  '/google',
  googleLoginLimiter,
  asyncRoute(async (req, res) => {
    const credential = req.body?.credential;
    const rememberMe = req.body?.rememberMe === undefined ? true : Boolean(req.body?.rememberMe);
    if (typeof credential !== 'string' || credential.length > 5000)
      return res.status(400).json({ error: 'Google sign-in token is missing.' });
    if (!process.env.GOOGLE_CLIENT_ID)
      return res.status(503).json({ error: 'Google Sign-In is not configured yet.' });
    let ticket;
    try {
      ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
    } catch {
      throw Object.assign(new Error('Google could not verify this sign-in. Please try again.'), {
        status: 401,
      });
    }
    const claims = ticket.getPayload();
    if (!claims?.email || claims.email_verified !== true || !claims.sub)
      return res.status(401).json({ error: 'Google could not verify this account.' });
    const email = claims.email.trim().toLowerCase();
    const googlePicture =
      typeof claims.picture === 'string' && claims.picture.startsWith('https://')
        ? claims.picture
        : null;
    const user: any = await claimGoogleSignIn(email, claims.sub);
    if (googlePicture && !user.profile_photo_key) {
      user.avatar_url = googlePicture;
    }
    const start = await startOf(user);
    const session = await createAndPersistSession(user, req, rememberMe);
    res.cookie('fx_session', session.token, authCookieOptions(rememberMe)).json(start);
    await audit({
      actorId: user.id,
      action: 'AUTH_GOOGLE_SIGN_IN',
      entityType: 'employee',
      entityId: user.id,
      details: { rememberMe, sessionId: session.sessionId },
      ipAddress: req.ip,
    });
  }),
);

router.get(
  '/me',
  requireAuth,
  asyncRoute(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.json(await startOf(req.user));
  }),
);

router.get(
  '/sessions',
  requireAuth,
  asyncRoute(async (req, res) => {
    try {
      res.json({ sessions: await listActiveSessions(req.user.id, req.sessionId) });
    } catch {
      res.json({
        sessions: [
          {
            id: req.sessionId || 'current',
            deviceName: parseDeviceName(req.headers['user-agent']),
            ipAddress: req.ip,
            isRememberMe: Boolean(req.sessionRememberMe),
            createdAt: new Date().toISOString(),
            lastActiveAt: new Date().toISOString(),
            expiresAt: new Date(
              Date.now() + (req.sessionRememberMe ? 30 : 8 / 24) * 86400000,
            ).toISOString(),
            isCurrent: true,
          },
        ],
      });
    }
  }),
);

router.delete(
  '/sessions/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const sessionId = String(req.params.id || '');
    if (sessionId === req.sessionId) {
      try {
        await revokeSessionBySid(req.sessionId);
      } catch {}
      res.clearCookie('fx_session', authCookieOptions()).json({ ok: true, signedOut: true });
      return;
    }
    if (!(await revokeOwnSession(sessionId, req.user.id)))
      throw Object.assign(new Error('Session not found or already revoked.'), { status: 404 });
    await audit({
      actorId: req.user.id,
      action: 'SESSION_REVOKED_REMOTE',
      entityType: 'employee_session',
      entityId: sessionId,
      ipAddress: req.ip,
    });
    res.json({ ok: true, signedOut: false });
  }),
);

router.delete(
  '/sessions',
  requireAuth,
  asyncRoute(async (req, res) => {
    const revokedCount = await revokeOtherSessions(req.user.id, req.sessionId);
    await audit({
      actorId: req.user.id,
      action: 'ALL_OTHER_SESSIONS_REVOKED',
      entityType: 'employee',
      entityId: req.user.id,
      details: { revokedCount },
      ipAddress: req.ip,
    });
    res.json({ ok: true, revokedCount });
  }),
);

router.post(
  '/logout',
  requireAuth,
  asyncRoute(async (req, res) => {
    const allDevices = Boolean(req.body?.allDevices);
    if (req.sessionId) {
      try {
        await revokeSessionBySid(req.sessionId);
      } catch {}
    }
    if (allDevices || !req.sessionId) await signOutEverywhere(req.user.id);
    await audit({
      actorId: req.user.id,
      action: allDevices ? 'AUTH_LOGOUT_ALL_DEVICES' : 'AUTH_LOGOUT',
      entityType: 'employee',
      entityId: req.user.id,
      ipAddress: req.ip,
    });
    res.clearCookie('fx_session', authCookieOptions()).json({ ok: true });
  }),
);

export default router;
