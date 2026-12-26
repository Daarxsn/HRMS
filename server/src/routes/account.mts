import { Router } from 'express';
import { Readable } from 'node:stream';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  getManagerName,
  getProfilePhoto,
  countUnreadNotifications,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  saveOwnDetails,
  swapProfilePhoto,
  updatePhone,
} from '../store/account-store.mts';
import { listDeviceIds, removeOwnDevice, saveDevice } from '../store/alert-store.mts';
import { getEmployeeById } from '../store/auth-store.mts';
import { audit, requireAuth, publicUser } from '../security.mts';
import { asyncRoute, dateSchema, validate } from '../validate.mts';
import { getSetting } from '../store/workplace-store.mts';
import { worksAsIntern } from '../people.mts';
import { earnedLeaveAccrual, indiaDate, POLICY, probationAfter } from '../policy.mts';
import { deviceId, isPushEndpoint, pushKeys } from '../phone-alerts.mts';
import {
  profilePhotoUpload,
  saveProfilePhoto,
  deleteProfilePhoto,
  readProfilePhoto,
  verifyImageSignature,
} from '../profile-photo.mts';

const router = Router();
router.use(requireAuth);

router.post(
  '/profile/photo',
  profilePhotoUpload.single('photo'),
  asyncRoute(async (req, res) => {
    if (!req.file)
      throw Object.assign(new Error('Choose a JPG, PNG, or WebP profile photo up to 4 MB.'), {
        status: 400,
      });
    verifyImageSignature(req.file.buffer, req.file.mimetype);
    const saved = await saveProfilePhoto(req.user.id, req.file);
    let previousKey: string | null;
    try {
      previousKey = await swapProfilePhoto(req.user.id, saved);
    } catch (error) {
      await deleteProfilePhoto(saved.key);
      throw error;
    }
    await deleteProfilePhoto(previousKey);
    await audit({
      actorId: req.user.id,
      action: 'PROFILE_PHOTO_UPDATED',
      entityType: 'employee',
      entityId: req.user.id,
      details: { content_type: req.file.mimetype },
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true });
  }),
);

router.delete(
  '/profile/photo',
  asyncRoute(async (req, res) => {
    const key = await swapProfilePhoto(req.user.id, null);
    if (!key) return res.json({ ok: true });
    await deleteProfilePhoto(key);
    await audit({
      actorId: req.user.id,
      action: 'PROFILE_PHOTO_REMOVED',
      entityType: 'employee',
      entityId: req.user.id,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

router.get(
  '/profile/photo',
  asyncRoute(async (req, res) => {
    const photo = await getProfilePhoto(req.user.id);
    if (!photo?.profile_photo_key) return res.status(404).end();
    const file = await readProfilePhoto(photo.profile_photo_key);
    res.setHeader('Content-Type', photo.profile_photo_content_type || 'image/jpeg');
    res.setHeader(
      'Content-Disposition',
      `inline; filename*=UTF-8''${encodeURIComponent(photo.profile_photo_filename || 'profile-photo')}`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    if (file.kind === 'buffer') {
      Readable.from(file.buffer).pipe(res);
    } else {
      file.stream
        .on('error', () => {
          console.error(
            JSON.stringify({ type: 'profile_photo_stream_failed', request_id: req.requestId }),
          );
          if (!res.headersSent)
            res.status(503).json({
              error: 'Private document storage is temporarily unavailable.',
              requestId: req.requestId,
            });
          else res.destroy();
        })
        .pipe(res);
    }
  }),
);

router.get(
  '/profile',
  asyncRoute(async (req, res) => {
    const manager = await getManagerName(req.user.id);
    res.json({ profile: { ...publicUser(req.user), manager } });
  }),
);
router.patch(
  '/profile',
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({
        phone: z.string().trim().max(32).nullable().optional(),
        joinedOn: dateSchema.optional(),
      }),
      req.body,
    );
    if (input.phone === undefined && input.joinedOn === undefined)
      throw Object.assign(new Error('Update at least one profile detail.'), { status: 400 });
    if (input.joinedOn === undefined) await updatePhone(req.user.id, input.phone || null);
    else {
      // People enter their joining date once; it decides their leave, so only an administrator can
      // change it afterwards.
      if (input.joinedOn > indiaDate())
        throw Object.assign(new Error('Your joining date cannot be in the future.'), {
          status: 400,
        });
      if (input.joinedOn < '1970-01-01')
        throw Object.assign(new Error('Check the year of your joining date.'), { status: 400 });
      const [carryFrom, entitlement] = await Promise.all([
        getSetting('leave_el_carry_from_year'),
        getSetting('leave_earned_entitlement'),
      ]);
      const saved = await saveOwnDetails(req.user.id, {
        phone: input.phone === undefined ? undefined : input.phone || null,
        joined: input.joinedOn,
        probation: probationAfter(input.joinedOn),
        // Earned Leave is counted from `carryFrom`; this is the balance brought into that year.
        openingLeave: (probation) =>
          worksAsIntern(req.user)
            ? 0
            : earnedLeaveAccrual(
                `${(Number(carryFrom) || POLICY.elCarryFromYear) - 1}-12-31`,
                input.joinedOn,
                probation,
                Number(entitlement ?? POLICY.leaveEntitlements.EARNED),
              ),
      });
      if (!saved)
        throw Object.assign(
          new Error('Your joining date is already recorded. Ask an administrator to change it.'),
          { status: 409 },
        );
    }
    await audit({
      actorId: req.user.id,
      action: 'PROFILE_UPDATED',
      entityType: 'employee',
      entityId: req.user.id,
      details: { fields: Object.keys(input) },
      ipAddress: req.ip,
    });
    const updated = { ...(await getEmployeeById(req.user.id)), avatar_url: req.user.avatar_url };
    res.json({ ok: true, profile: publicUser(updated) });
  }),
);
router.get(
  '/notifications',
  asyncRoute(async (req, res) => {
    const [rows, unread] = await Promise.all([
      listNotifications(req.user.id),
      countUnreadNotifications(req.user.id),
    ]);
    res.json({
      notifications: rows.map((r) => ({
        ...r,
        entity: typeof r.entity_json === 'string' ? JSON.parse(r.entity_json) : r.entity_json,
      })),
      unread,
    });
  }),
);
// Polled by the bell on every screen, so it must stay cheap: the list loads when the bell is opened.
router.get(
  '/notifications/unread',
  asyncRoute(async (req, res) => {
    res.json({ unread: await countUnreadNotifications(req.user.id) });
  }),
);
router.post(
  '/notifications/:id/read',
  asyncRoute(async (req, res) => {
    await markNotificationRead(req.params.id, req.user.id);
    res.json({ ok: true });
  }),
);
router.post(
  '/notifications/read-all',
  asyncRoute(async (req, res) => {
    await markAllNotificationsRead(req.user.id);
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------- phone alerts

const alertLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: any) => `user:${req.user.id}`,
});
const endpointSchema = z
  .string()
  .max(1000)
  .refine(isPushEndpoint, 'This browser’s alert service is not supported.');

/** Whether alerts are set up, the key a browser needs, and which devices are on (as hashes of their address). */
router.get(
  '/alerts',
  asyncRoute(async (req, res) => {
    const keys = pushKeys();
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      publicKey: keys?.publicKey ?? null,
      devices: keys ? await listDeviceIds(req.user.id) : [],
    });
  }),
);
router.post(
  '/alerts',
  alertLimiter,
  asyncRoute(async (req, res) => {
    if (!pushKeys())
      throw Object.assign(new Error('Phone alerts are not set up yet.'), { status: 503 });
    // Alerts stop when the sign-in they were turned on from ends, so there has to be one.
    if (!req.sessionId)
      throw Object.assign(new Error('Sign out and in again, then turn on phone alerts.'), {
        status: 409,
      });
    const input = validate(
      z.object({
        endpoint: endpointSchema,
        keys: z.object({
          p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}={0,2}$/),
          auth: z.string().regex(/^[A-Za-z0-9_-]{20,30}={0,2}$/),
        }),
      }),
      req.body,
    );
    const id = deviceId(input.endpoint);
    await saveDevice({
      id,
      employee_id: req.user.id,
      session_id: req.sessionId,
      endpoint: input.endpoint,
      ...input.keys,
    });
    await audit({
      actorId: req.user.id,
      action: 'PHONE_ALERTS_TURNED_ON',
      entityType: 'employee',
      entityId: req.user.id,
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true });
  }),
);
router.delete(
  '/alerts/:id',
  alertLimiter,
  asyncRoute(async (req, res) => {
    const id = validate(z.string().regex(/^[a-f0-9]{64}$/), req.params.id);
    await removeOwnDevice(id, req.user.id);
    await audit({
      actorId: req.user.id,
      action: 'PHONE_ALERTS_TURNED_OFF',
      entityType: 'employee',
      entityId: req.user.id,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);
export default router;
