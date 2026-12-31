import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import multer from 'multer';
import { z } from 'zod';
import {
  audit,
  notify,
  requireAuth,
  requireAdmin,
  isAdmin,
  isSuperAdmin,
  notifyMany,
} from '../security.mts';
import { asyncRoute, dateSchema, validate } from '../validate.mts';
import {
  saveObject,
  deleteObject,
  readObject,
  getObjectStorageReadiness,
} from '../object-storage.mts';
import { indiaDate, isBirthdayToday } from '../policy.mts';
import { enqueueHrNotificationEmail } from '../email-outbox.mts';
import { dispatchWorkflowRequestEmails, dispatchWorkflowStatusEmail } from '../email-routing.mts';
import {
  employeeExists,
  listActiveStaffIds,
  updateEmployee,
  type Authorize,
} from '../store/admin-store.mts';
import { isOwnAttachment } from '../store/leave-store.mts';
import {
  acknowledgePolicy,
  createOnboardingTask,
  createSeparation,
  getDocument,
  getHrOverview,
  getLifecycle,
  getOwnDocument,
  getSecuritySummary,
  insertAsset,
  insertDocument,
  insertEmergencyContact,
  insertHistory,
  insertPolicy,
  listAcknowledgements,
  listAssets,
  listOwnDocuments,
  listPolicies,
  listPublishedPolicies,
  listSeparations,
  probe,
  updateAsset,
  updateOnboardingTask,
  updatePolicy,
  updateSeparation,
} from '../store/hr-store.mts';
import {
  createClaim,
  ensureBirthdayPass,
  getDateOfBirth,
  insertGrievance,
  listClaims,
  listGrievances,
  listOwnClaims,
  reviewClaim,
  trackGrievance,
  updateGrievance,
} from '../store/benefits-store.mts';
import { company } from '../company.mts';

const router = Router();
router.use(requireAuth);
// Central protection applies to every current and future /admin enterprise endpoint.
router.use('/admin', requireAdmin);
// Writes and the HR document download are limited per admin. Plain reads are not: the HR page loads several of
// them on every visit, and they already sit under the global /api limiter (same convention as routes/admin.mts).
const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 160,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `enterprise:${req.user.id}`,
});
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    cb(
      allowed.includes(file.mimetype)
        ? null
        : Object.assign(new Error('HR documents must be PDF, JPG, PNG, or WebP files.'), {
            status: 400,
          }),
      allowed.includes(file.mimetype),
    );
  },
});
const adminOnly = (req) => {
  if (!isAdmin(req.user))
    throw Object.assign(new Error('Administrator access is required.'), { status: 403 });
};
// A separation ends in employees.status='INACTIVE', so it must honour the same protections the
// user routes already enforce: a plain Admin cannot take down a Super Administrator, nobody can
// separate their own account, and the last active Super Administrator cannot be removed.
// Runs inside the transaction that makes the change, on the locked employee.
const mayDeactivate =
  (req): Authorize =>
  async (target, countActiveSuperAdmins) => {
    if (!target) throw Object.assign(new Error('Employee not found.'), { status: 404 });
    if (target.id === req.user.id)
      throw Object.assign(new Error('You cannot separate your own administrator account.'), {
        status: 400,
      });
    if (target.role !== 'SUPER_ADMIN' && target.user_type !== 'SUPER_ADMIN') return;
    if (!isSuperAdmin(req.user))
      throw Object.assign(
        new Error('Only a Super Administrator can separate another Super Administrator account.'),
        { status: 403 },
      );
    if ((await countActiveSuperAdmins()) <= 1)
      throw Object.assign(
        new Error('Cannot separate the last active Super Administrator in the organization.'),
        { status: 400 },
      );
  };
const assertEmployeeExists = async (id) => {
  if (!(await employeeExists(id)))
    throw Object.assign(new Error('Employee not found.'), { status: 404 });
};
const signatureOk = (buffer, contentType) => {
  if (contentType === 'application/pdf') return buffer.subarray(0, 4).equals(Buffer.from('%PDF'));
  if (contentType === 'image/jpeg')
    return buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  if (contentType === 'image/png')
    return buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === 'image/webp')
    return (
      buffer.subarray(0, 4).equals(Buffer.from('RIFF')) &&
      buffer.subarray(8, 12).equals(Buffer.from('WEBP'))
    );
  return false;
};
const safeFilename = (value) => value.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 180) || 'document';
const progress = (tasks) => {
  const total = tasks.length;
  const completed = tasks.filter((t) => t.status === 'COMPLETED').length;
  return { total, completed, percent: total ? Math.round((completed * 100) / total) : 0 };
};

router.get(
  '/employee/documents',
  asyncRoute(async (req, res) => {
    const rows = await listOwnDocuments(req.user.id);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ documents: rows });
  }),
);
router.get(
  '/employee/documents/:id',
  asyncRoute(async (req, res) => {
    const document = await getOwnDocument(req.params.id, req.user.id);
    if (!document?.object_key)
      throw Object.assign(new Error('Document not found.'), { status: 404 });
    const file = await readObject(document.object_key);
    res.setHeader(
      'Content-Type',
      document.content_type || file.contentType || 'application/octet-stream',
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(document.original_filename || 'document')}`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    if (file.kind === 'buffer') {
      Readable.from(file.buffer).pipe(res);
    } else {
      file.stream
        .on('error', () => {
          console.error(
            JSON.stringify({ type: 'private_document_stream_failed', request_id: req.requestId }),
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
  '/policies',
  asyncRoute(async (req, res) => {
    const rows = await listPublishedPolicies(req.user.id);
    res.json({ policies: rows });
  }),
);
router.post(
  '/policies/:id/acknowledge',
  asyncRoute(async (req, res) => {
    const userAgent = req.get('user-agent')?.slice(0, 500) || null;
    const title = await acknowledgePolicy({
      policyId: req.params.id,
      employeeId: req.user.id,
      ip: req.ip,
      userAgent,
    });
    if (title === null)
      throw Object.assign(new Error('Policy not found or not published.'), { status: 404 });
    await audit({
      actorId: req.user.id,
      action: 'POLICY_ACKNOWLEDGED',
      entityType: 'company_policy',
      entityId: req.params.id,
      details: { title, userAgent },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);
router.get(
  '/admin/policies/:id/acknowledgements',
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const rows = await listAcknowledgements(req.params.id);
    res.json({ acknowledgements: rows });
  }),
);

router.get(
  '/admin/overview',
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const {
      headcount,
      departments,
      attendance,
      attendanceTrend: attendanceTrendRows,
      leave,
      onboarding,
      assets,
      policies,
      separations,
      upcomingProbation: upcoming,
      missingDocuments: missingDocs,
    } = await getHrOverview();
    const onboardingSummary = onboarding.reduce((a, r) => {
      a[r.status] = Number(r.total);
      return a;
    }, {});
    const assetSummary = assets.reduce((a, r) => {
      a[r.status] = Number(r.total);
      return a;
    }, {});
    const attendanceTrend = attendanceTrendRows.map((x) => ({
      ...x,
      present: Number(x.present || 0),
      late: Number(x.late || 0),
      absent: Number(x.absent || 0),
    }));
    const leaveSummary = leave.map((x) => ({
      ...x,
      approved: Number(x.approved || 0),
      pending: Number(x.pending || 0),
      committed: Number(x.committed || 0),
    }));
    const policySummary = policies.map((p) => ({
      ...p,
      active_people: Number(p.active_people),
      acknowledgements: Number(p.acknowledgements),
      acknowledgement_percent: p.active_people
        ? Math.round((Number(p.acknowledgements) * 100) / Number(p.active_people))
        : 0,
    }));
    res.json({
      headcount: {
        total: Number(headcount?.total || 0),
        active: Number(headcount?.active || 0),
        admins: Number(headcount?.admins || 0),
      },
      departments: departments.map((x) => ({ ...x, total: Number(x.total) })),
      attendance30d: {
        present: Number(attendance?.present || 0),
        late: Number(attendance?.late || 0),
        absent: Number(attendance?.absent || 0),
      },
      attendanceTrend,
      leave: leaveSummary,
      onboarding: { summary: onboardingSummary, progressPercent: progress(onboarding).percent },
      assets: assetSummary,
      policies: policySummary,
      separations,
      upcomingProbation: upcoming,
      missingDocuments: missingDocs,
    });
  }),
);

router.get(
  '/admin/employees/:id/lifecycle',
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const record = await getLifecycle(req.params.id);
    if (!record) throw Object.assign(new Error('Employee not found.'), { status: 404 });
    res.json({ ...record, onboardingProgress: progress(record.tasks) });
  }),
);

router.post(
  '/admin/employees/:id/onboarding',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        title: z.string().trim().min(2).max(180),
        category: z.string().trim().min(2).max(80).default('GENERAL'),
        dueDate: dateSchema.nullable().optional(),
        notes: z.string().trim().max(1000).nullable().optional(),
      }),
      req.body,
    );
    await assertEmployeeExists(req.params.id);
    const id = crypto.randomUUID();
    await createOnboardingTask(
      {
        id,
        employeeId: req.params.id,
        title: input.title,
        category: input.category,
        dueDate: input.dueDate || null,
        notes: input.notes || null,
        actorId: req.user.id,
      },
      {
        actorId: req.user.id,
        action: 'ONBOARDING_TASK_CREATED',
        entityType: 'onboarding_task',
        entityId: id,
        details: { employee_id: req.params.id, title: input.title },
        ipAddress: req.ip,
      },
    );
    res.status(201).json({ ok: true, id });
  }),
);
router.patch(
  '/admin/onboarding/:id',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED']),
        notes: z.string().trim().max(1000).nullable().optional(),
      }),
      req.body,
    );
    const updated = await updateOnboardingTask(
      req.params.id,
      { status: input.status, notes: input.notes || null },
      {
        actorId: req.user.id,
        action: 'ONBOARDING_TASK_UPDATED',
        entityType: 'onboarding_task',
        entityId: req.params.id,
        details: { status: input.status },
        ipAddress: req.ip,
      },
    );
    if (!updated) throw Object.assign(new Error('Onboarding task not found.'), { status: 404 });
    res.json({ ok: true });
  }),
);

router.post(
  '/admin/employees/:id/history',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        eventType: z.enum([
          'JOINED',
          'PROMOTED',
          'TRANSFERRED',
          'ROLE_CHANGED',
          'PROBATION_COMPLETED',
          'STATUS_CHANGED',
          'OTHER',
        ]),
        effectiveDate: dateSchema,
        title: z.string().trim().max(120).nullable().optional(),
        department: z.string().trim().max(120).nullable().optional(),
        branch: z.string().trim().max(100).nullable().optional(),
        notes: z.string().trim().max(1000).nullable().optional(),
      }),
      req.body,
    );
    await assertEmployeeExists(req.params.id);
    const id = crypto.randomUUID();
    await insertHistory({
      id,
      employeeId: req.params.id,
      eventType: input.eventType,
      effectiveDate: input.effectiveDate,
      title: input.title || null,
      department: input.department || null,
      branch: input.branch || null,
      notes: input.notes || null,
      actorId: req.user.id,
    });
    await audit({
      actorId: req.user.id,
      action: 'EMPLOYMENT_HISTORY_ADDED',
      entityType: 'employment_history',
      entityId: id,
      details: { employee_id: req.params.id, event_type: input.eventType },
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true, id });
  }),
);

router.post(
  '/admin/employees/:id/emergency-contacts',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        contactName: z.string().trim().min(2).max(120),
        relationship: z.string().trim().min(2).max(80),
        phone: z.string().trim().min(5).max(32),
        email: z.string().trim().email().nullable().optional(),
        isPrimary: z.boolean().default(false),
      }),
      req.body,
    );
    await assertEmployeeExists(req.params.id);
    const id = crypto.randomUUID();
    await insertEmergencyContact({
      id,
      employeeId: req.params.id,
      name: input.contactName,
      relationship: input.relationship,
      phone: input.phone,
      email: input.email || null,
      primary: input.isPrimary,
    });
    await audit({
      actorId: req.user.id,
      action: 'EMERGENCY_CONTACT_ADDED',
      entityType: 'employee_emergency_contact',
      entityId: id,
      details: { employee_id: req.params.id },
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true, id });
  }),
);

router.post(
  '/admin/employees/:id/documents',
  adminLimiter,
  upload.single('document'),
  asyncRoute(async (req, res) => {
    adminOnly(req);
    if (!req.file)
      throw Object.assign(new Error('Choose a PDF, JPG, PNG, or WebP document up to 10 MB.'), {
        status: 400,
      });
    if (!signatureOk(req.file.buffer, req.file.mimetype))
      throw Object.assign(new Error('The uploaded file signature is invalid.'), { status: 400 });
    const input = validate(
      z.object({
        documentType: z.string().trim().min(2).max(80),
        title: z.string().trim().min(2).max(180),
        description: z.string().trim().max(1000).nullable().optional(),
        issuedOn: dateSchema.nullable().optional(),
        expiresOn: dateSchema.nullable().optional(),
      }),
      req.body,
    );
    if (input.issuedOn && input.expiresOn && input.expiresOn < input.issuedOn)
      throw Object.assign(
        new Error('Document expiry date cannot be earlier than its issue date.'),
        { status: 400 },
      );
    await assertEmployeeExists(req.params.id);
    const id = crypto.randomUUID();
    const key = req.params.id + '/hr-documents/' + id + '-' + safeFilename(req.file.originalname);
    await saveObject(key, req.file.buffer, req.file.mimetype);
    try {
      await insertDocument({
        id,
        employeeId: req.params.id,
        type: input.documentType,
        title: input.title,
        description: input.description || null,
        key,
        filename: req.file.originalname.slice(0, 255),
        contentType: req.file.mimetype,
        size: req.file.size,
        issuedOn: input.issuedOn || null,
        expiresOn: input.expiresOn || null,
        actorId: req.user.id,
      });
    } catch (error) {
      await deleteObject(key);
      throw error;
    }
    await audit({
      actorId: req.user.id,
      action: 'HR_DOCUMENT_UPLOADED',
      entityType: 'employee_document',
      entityId: id,
      details: { employee_id: req.params.id, document_type: input.documentType },
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true, id });
  }),
);
router.get(
  '/admin/documents/:id',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const document = await getDocument(req.params.id);
    if (!document?.object_key) return res.status(404).end();
    const file = await readObject(document.object_key);
    res.setHeader(
      'Content-Type',
      document.content_type || file.contentType || 'application/octet-stream',
    );
    res.setHeader(
      'Content-Disposition',
      `inline; filename*=UTF-8''${encodeURIComponent(document.original_filename || 'document')}`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    if (file.kind === 'buffer') {
      Readable.from(file.buffer).pipe(res);
    } else {
      file.stream
        .on('error', () => {
          console.error(
            JSON.stringify({ type: 'private_document_stream_failed', request_id: req.requestId }),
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
  '/admin/assets',
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const rows = await listAssets();
    res.json({ assets: rows });
  }),
);
router.post(
  '/admin/assets',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        assetTag: z.string().trim().min(2).max(80),
        name: z.string().trim().min(2).max(180),
        category: z.string().trim().min(2).max(80),
        serialNumber: z.string().trim().max(160).nullable().optional(),
        notes: z.string().trim().max(1000).nullable().optional(),
      }),
      req.body,
    );
    const id = crypto.randomUUID();
    await insertAsset({
      id,
      tag: input.assetTag,
      name: input.name,
      category: input.category,
      serial: input.serialNumber || null,
      notes: input.notes || null,
      actorId: req.user.id,
    });
    await audit({
      actorId: req.user.id,
      action: 'ASSET_CREATED',
      entityType: 'company_asset',
      entityId: id,
      details: { asset_tag: input.assetTag },
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true, id });
  }),
);
router.patch(
  '/admin/assets/:id',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        status: z.enum(['AVAILABLE', 'ASSIGNED', 'REPAIR', 'RETIRED']).optional(),
        assignedEmployeeId: z.string().uuid().nullable().optional(),
        notes: z.string().trim().max(1000).nullable().optional(),
      }),
      req.body,
    );
    const result = await updateAsset(req.params.id, async (holder, isActiveStaff) => {
      const assigned =
        input.assignedEmployeeId === undefined ? holder : input.assignedEmployeeId || null;
      if (assigned && !(await isActiveStaff(assigned)))
        throw Object.assign(new Error('Assigned employee not found or inactive.'), { status: 400 });
      const status = input.status || (assigned ? 'ASSIGNED' : 'AVAILABLE');
      if (status === 'ASSIGNED' && !assigned)
        throw Object.assign(
          new Error(
            'Assign this asset to an active employee before setting its status to Assigned.',
          ),
          { status: 400 },
        );
      if ((status === 'REPAIR' || status === 'RETIRED') && assigned)
        throw Object.assign(
          new Error('Unassign this asset before moving it to repair or retiring it.'),
          { status: 409 },
        );
      if (status === 'AVAILABLE' && assigned)
        throw Object.assign(new Error('Unassign this asset before marking it Available.'), {
          status: 409,
        });
      return { status, holder: assigned, notes: input.notes ?? null };
    });
    if (!result) throw Object.assign(new Error('Asset not found.'), { status: 404 });
    await audit({
      actorId: req.user.id,
      action: 'ASSET_UPDATED',
      entityType: 'company_asset',
      entityId: req.params.id,
      details: { status: result.status, assigned_employee_id: result.holder },
      ipAddress: req.ip,
    });
    if (result.handedOver)
      await notify(
        result.holder,
        'Company asset assigned',
        'A company asset has been assigned to you.',
        'UPDATE',
        { type: 'asset', id: req.params.id },
      );
    res.json({ ok: true });
  }),
);

router.get(
  '/admin/policies',
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const rows = await listPolicies();
    res.json({
      policies: rows.map((p) => ({
        ...p,
        acknowledgements: Number(p.acknowledgements),
        active_people: Number(p.active_people),
      })),
    });
  }),
);
router.post(
  '/admin/policies',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        title: z.string().trim().min(3).max(180),
        category: z.string().trim().min(2).max(80),
        version: z.string().trim().min(1).max(40),
        body: z.string().trim().min(20).max(20000),
      }),
      req.body,
    );
    const id = crypto.randomUUID();
    await insertPolicy({
      id,
      title: input.title,
      category: input.category,
      version: input.version,
      body: input.body,
      actorId: req.user.id,
    });
    await audit({
      actorId: req.user.id,
      action: 'POLICY_CREATED',
      entityType: 'company_policy',
      entityId: id,
      details: { title: input.title, version: input.version },
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true, id });
  }),
);
router.patch(
  '/admin/policies/:id',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        title: z.string().trim().min(3).max(180).optional(),
        category: z.string().trim().min(2).max(80).optional(),
        version: z.string().trim().min(1).max(40).optional(),
        body: z.string().trim().min(20).max(20000).optional(),
        status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
      }),
      req.body,
    );
    if (!Object.keys(input).length)
      throw Object.assign(new Error('Make at least one change.'), { status: 400 });
    const editsPublishedContent = ['title', 'category', 'version', 'body'].some(
      (key) => input[key] !== undefined,
    );
    const policy = await updatePolicy(req.params.id, input, ({ status, acknowledged }) => {
      if ((status === 'PUBLISHED' || acknowledged) && editsPublishedContent)
        throw Object.assign(
          new Error(
            'Published or acknowledged policy content is immutable. Create a new policy version to preserve the content employees acknowledged.',
          ),
          { status: 409 },
        );
    });
    if (!policy) throw Object.assign(new Error('Policy not found.'), { status: 404 });
    if (input.status === 'PUBLISHED') {
      await notifyMany(
        await listActiveStaffIds(),
        'New HR policy published',
        `${policy.title} · version ${policy.version}`,
        'ANNOUNCEMENT',
        { type: 'policy', id: req.params.id },
      );
    }
    await audit({
      actorId: req.user.id,
      action: 'POLICY_UPDATED',
      entityType: 'company_policy',
      entityId: req.params.id,
      details: { fields: Object.keys(input) },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

router.get(
  '/admin/separations',
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const rows = await listSeparations();
    res.json({ separations: rows });
  }),
);
router.post(
  '/admin/separations',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        employeeId: z.string().uuid(),
        separationType: z.enum([
          'RESIGNATION',
          'TERMINATION',
          'CONTRACT_END',
          'RETIREMENT',
          'OTHER',
        ]),
        reason: z.string().trim().max(1000).nullable().optional(),
        lastWorkingDate: dateSchema,
        notes: z.string().trim().max(2000).nullable().optional(),
      }),
      req.body,
    );
    const id = crypto.randomUUID();
    await createSeparation(
      {
        id,
        employeeId: input.employeeId,
        type: input.separationType,
        reason: input.reason || null,
        lastDate: input.lastWorkingDate,
        notes: input.notes || null,
        actorId: req.user.id,
      },
      mayDeactivate(req),
    );
    await audit({
      actorId: req.user.id,
      action: 'SEPARATION_STARTED',
      entityType: 'separation_case',
      entityId: id,
      details: {
        employee_id: input.employeeId,
        type: input.separationType,
        last_working_date: input.lastWorkingDate,
      },
      ipAddress: req.ip,
    });
    await notify(
      input.employeeId,
      'HR separation workflow started',
      'Please review the next steps shared by your administrator.',
      'UPDATE',
      { type: 'separation', id },
    );
    res.status(201).json({ ok: true, id });
  }),
);
router.patch(
  '/admin/separations/:id',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        status: z.enum(['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']),
        notes: z.string().trim().max(2000).nullable().optional(),
      }),
      req.body,
    );
    const previousStatus = await updateSeparation(
      req.params.id,
      { status: input.status, notes: input.notes ?? null, actorId: req.user.id },
      {
        assertTransition: (current) => {
          if (current.status === 'COMPLETED' && input.status !== 'COMPLETED')
            throw Object.assign(
              new Error(
                'A completed separation cannot be reopened or cancelled. Create a new HR case if a correction is required.',
              ),
              { status: 409 },
            );
        },
        authorizeExit: mayDeactivate(req),
        exitNote: (current) => {
          const type = String(current.separation_type || 'OTHER')
            .replaceAll('_', ' ')
            .toLowerCase();
          const reason = current.reason ? ' ' + current.reason : '';
          return `Left the company (${type}).${reason}`.slice(0, 1000);
        },
      },
    );
    if (previousStatus === null)
      throw Object.assign(new Error('Separation case not found.'), { status: 404 });
    await audit({
      actorId: req.user.id,
      action: 'SEPARATION_UPDATED',
      entityType: 'separation_case',
      entityId: req.params.id,
      details: { status: input.status, previous_status: previousStatus },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

router.get(
  '/admin/security',
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const { recentActions, ...accountSummary } = await getSecuritySummary();
    res.json({ accountSummary, recentActions });
  }),
);
router.post(
  '/admin/security/revoke/:employeeId',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    if (req.params.employeeId === req.user.id)
      throw Object.assign(new Error('Use sign out instead of revoking your own current session.'), {
        status: 400,
      });
    // Bumps session_version and revokes every open session together.
    await updateEmployee(
      req.params.employeeId,
      {},
      (target) => {
        if (target?.status !== 'ACTIVE')
          throw Object.assign(new Error('Active employee not found.'), { status: 404 });
        if (isSuperAdmin(target) && !isSuperAdmin(req.user))
          throw Object.assign(
            new Error('Only a Super Administrator can sign out another Super Administrator.'),
            { status: 403 },
          );
      },
      { endSessions: true },
    );
    await audit({
      actorId: req.user.id,
      action: 'SESSION_REVOKED',
      entityType: 'employee',
      entityId: req.params.employeeId,
      details: { reason: 'administrator_revocation' },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);
router.get(
  '/admin/readiness',
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const checks = [];
    const add = (key, status, detail) => checks.push({ key, status, detail });
    const checksMap: Array<[string, Parameters<typeof probe>[0], string]> = [
      ['database', undefined, 'Database is reachable.'],
      ['employee_directory', 'employees', 'Employee directory is queryable.'],
      ['audit_trail', 'audit_logs', 'Audit log is queryable.'],
      ['hr_documents', 'employee_documents', 'HR document storage metadata is queryable.'],
      ['policy_center', 'company_policies', 'Policy center is queryable.'],
      ['asset_register', 'company_assets', 'Asset register is queryable.'],
    ];
    for (const item of checksMap) {
      try {
        await probe(item[1]);
        add(item[0], 'PASS', item[2]);
      } catch {
        add(
          item[0],
          'FAIL',
          item[2]
            .replace('is queryable', 'is unavailable')
            .replace('is reachable', 'connectivity check failed.'),
        );
      }
    }
    const storage = getObjectStorageReadiness();
    add('private_object_storage', storage.status, storage.detail);
    res.json({
      status: checks.every((x) => x.status === 'PASS') ? 'READY' : 'DEGRADED',
      checks,
      checkedAt: new Date().toISOString(),
    });
  }),
);

// ==========================================
// Phase 7: Learning & Development Allowance
// ==========================================
router.get(
  '/learning/budget',
  asyncRoute(async (req, res) => {
    const today = indiaDate();
    const currentYear = Number(today.slice(0, 4));
    const claims = await listOwnClaims(req.user.id, currentYear);
    let approved = 0;
    let pending = 0;
    for (const c of claims) {
      const amt = Number(c.amount_inr || 0);
      if (c.status === 'APPROVED') approved += amt;
      else if (c.status === 'PENDING') pending += amt;
    }
    const annualAllowance = 24000;
    const remaining = Math.max(0, annualAllowance - approved - pending);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      fiscal_year: currentYear,
      annual_allowance: annualAllowance,
      approved_amount: approved,
      pending_amount: pending,
      remaining_balance: remaining,
      claims,
    });
  }),
);

router.post(
  '/learning/claims',
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({
        title: z.string().trim().min(2).max(180),
        provider: z.string().trim().min(2).max(120),
        amount_inr: z.number().positive().max(24000),
        invoice_attachment_id: z.string().uuid().nullable().optional(),
        notes: z.string().trim().max(1000).nullable().optional(),
      }),
      req.body,
    );

    const today = indiaDate();
    const currentYear = Number(today.slice(0, 4));

    if (
      input.invoice_attachment_id &&
      !(await isOwnAttachment(input.invoice_attachment_id, req.user.id))
    )
      throw Object.assign(new Error('Supporting receipt is not available for your account.'), {
        status: 403,
      });

    const id = crypto.randomUUID();
    await createClaim(
      {
        id,
        employeeId: req.user.id,
        year: currentYear,
        title: input.title,
        provider: input.provider,
        amount: input.amount_inr,
        attachmentId: input.invoice_attachment_id || null,
        notes: input.notes || null,
      },
      (committed) => {
        const annualAllowance = 24000;
        const remaining = Math.max(0, annualAllowance - committed);
        if (input.amount_inr > remaining)
          throw Object.assign(
            new Error(
              `Claim of ₹${input.amount_inr} exceeds remaining annual learning budget (₹${remaining} available).`,
            ),
            { status: 400 },
          );
      },
    );

    await audit({
      actorId: req.user.id,
      action: 'LEARNING_CLAIM_SUBMITTED',
      entityType: 'learning_allowance',
      entityId: id,
      details: { title: input.title, amount: input.amount_inr, provider: input.provider },
      ipAddress: req.ip,
    });
    try {
      await dispatchWorkflowRequestEmails({
        requestId: id,
        requestType: 'learning_claim',
        employeeId: req.user.id,
        title: 'Learning & Development Reimbursement Claim',
        summaryDetails: [
          { label: 'Course / Certification', value: input.title },
          { label: 'Provider / Institution', value: input.provider },
          { label: 'Reimbursement Amount', value: `₹${input.amount_inr.toLocaleString('en-IN')}` },
        ],
        reason: input.notes || null,
        portalRoute: '/profile',
        adminApprovalRoute: `/admin/hr?tab=learning&id=${id}`,
      });
    } catch (e: any) {
      console.error(
        JSON.stringify({
          type: 'learning_claim_email_dispatch_failed',
          claim_id: id,
          error: String(e?.message || e),
        }),
      );
    }

    res.status(201).json({ ok: true, id });
  }),
);

router.get(
  '/admin/learning/claims',
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const statusFilter =
      req.query.status && ['PENDING', 'APPROVED', 'REJECTED'].includes(String(req.query.status))
        ? String(req.query.status)
        : null;
    const rows = await listClaims(statusFilter);
    res.json({ claims: rows });
  }),
);

router.post(
  '/admin/learning/claims/:id/review',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        status: z.enum(['APPROVED', 'REJECTED']),
        rejection_reason: z.string().trim().max(1000).nullable().optional(),
      }),
      req.body,
    );
    const review = await reviewClaim(req.params.id, {
      status: input.status,
      actorId: req.user.id,
      reason: input.rejection_reason || null,
    });
    if (!review) throw Object.assign(new Error('Claim not found.'), { status: 404 });
    if (!review.decided)
      throw Object.assign(new Error('Only pending claims can be reviewed.'), { status: 409 });
    const { claim } = review;
    await audit({
      actorId: req.user.id,
      action: `LEARNING_CLAIM_${input.status}`,
      entityType: 'learning_allowance',
      entityId: req.params.id,
      details: { status: input.status, reason: input.rejection_reason },
      ipAddress: req.ip,
    });
    await notify(
      claim.employee_id,
      `L&D claim ${input.status.toLowerCase()}`,
      `Your claim for "${claim.title}" was ${input.status.toLowerCase()}.`,
      'UPDATE',
      { type: 'learning_claim', id: req.params.id },
    );

    try {
      await dispatchWorkflowStatusEmail({
        requestId: req.params.id,
        requestType: 'learning_claim',
        employeeId: claim.employee_id,
        title: 'Learning & Development Claim',
        decision: input.status,
        summaryDetails: [
          { label: 'Course / Certification', value: claim.title },
          {
            label: 'Reimbursement Amount',
            value: `₹${Number(claim.amount_inr).toLocaleString('en-IN')}`,
          },
        ],
        reviewerNote: input.rejection_reason || null,
        portalRoute: '/profile',
      });
    } catch (e: any) {
      console.error(
        JSON.stringify({
          type: 'learning_claim_status_email_failed',
          claim_id: req.params.id,
          error: String(e?.message || e),
        }),
      );
    }

    res.json({ ok: true });
  }),
);

// ==========================================
// Phase 7: Birthday Early Sign-Off Pass
// ==========================================
router.get(
  '/birthday-pass',
  asyncRoute(async (req, res) => {
    const dob = await getDateOfBirth(req.user.id);
    const isBirthday = isBirthdayToday(dob);
    const today = indiaDate();

    if (!isBirthday) {
      return res.json({ isBirthday: false, pass: null });
    }

    try {
      const pass = await ensureBirthdayPass(req.user.id, today);
      res.json({ isBirthday: true, pass: { ...pass, hours_early: 2 } });
    } catch (err: any) {
      console.warn('Birthday pass check skipped:', String(err?.message || err));
      res.json({ isBirthday: true, pass: null });
    }
  }),
);

router.post(
  '/birthday-pass/claim',
  asyncRoute(async (req, res) => {
    const dob = await getDateOfBirth(req.user.id);
    if (!isBirthdayToday(dob)) {
      throw Object.assign(new Error('Birthday pass is valid only on your birthday.'), {
        status: 400,
      });
    }
    const today = indiaDate();
    const pass = await ensureBirthdayPass(req.user.id, today, { claim: true });
    await audit({
      actorId: req.user.id,
      action: 'BIRTHDAY_PASS_CLAIMED',
      entityType: 'birthday_pass',
      entityId: pass.id,
      details: { pass_date: today },
      ipAddress: req.ip,
    });
    res.json({ ok: true, status: 'CLAIMED', pass_date: today, hours_early: 2 });
  }),
);

// ==========================================
// Phase 7: Confidential Grievances & Speak-Up
// ==========================================
router.post(
  '/grievances',
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({
        category: z.enum(['POSH', 'GOOD_SAMARITAN', 'GENERAL_GRIEVANCE']),
        subject: z.string().trim().min(3).max(180),
        description: z.string().trim().min(10).max(5000),
        is_anonymous: z.boolean().default(true),
      }),
      req.body,
    );

    const reference_code =
      'FX-GRIEV-' +
      crypto.randomBytes(3).toString('hex').toUpperCase() +
      '-' +
      crypto.randomBytes(3).toString('hex').toUpperCase();
    const id = crypto.randomUUID();
    const assigned_to_icc = input.category === 'POSH' || input.category === 'GOOD_SAMARITAN';

    await insertGrievance({
      id,
      reference: reference_code,
      category: input.category,
      subject: input.subject,
      description: input.description,
      anonymous: input.is_anonymous,
      reporter: input.is_anonymous
        ? null
        : { id: req.user.id, name: req.user.full_name, email: req.user.email },
      icc: assigned_to_icc,
    });

    await audit({
      actorId: input.is_anonymous ? null : req.user.id,
      action: 'CONFIDENTIAL_GRIEVANCE_SUBMITTED',
      entityType: 'confidential_grievance',
      entityId: id,
      details: { reference_code, category: input.category, is_anonymous: input.is_anonymous },
      ipAddress: input.is_anonymous ? 'REDACTED' : req.ip,
    });

    try {
      const notifySubject = `Confidential grievance [${input.category}] · ${reference_code}`;
      const reportIdentity = input.is_anonymous
        ? 'Anonymous submission'
        : `${req.user.full_name} (${req.user.email})`;
      await enqueueHrNotificationEmail(
        {
          subject: notifySubject,
          text: `${company.name} HRMS · Confidential Grievance & Speak-Up Channel\n\nA confidential report has been submitted.\nReference code: ${reference_code}\nCategory: ${input.category}\nReporter: ${reportIdentity}\nSubject: ${input.subject}\nAssigned to ICC: ${assigned_to_icc ? 'YES' : 'NO'}\n\nPlease inspect securely in the HRMS Admin Grievance Portal.`,
          html: `<p>A new confidential grievance has been submitted under category <strong>${input.category}</strong>. Reference code: <code>${reference_code}</code>.</p>`,
          replyTo: input.is_anonymous ? undefined : req.user.email,
          fromName: `${company.name} Speak-Up Channel`,
        },
        `grievance:${id}`,
      );
    } catch {}

    res.status(201).json({
      ok: true,
      reference_code,
      category: input.category,
      status: 'OPEN',
      message:
        'Your report has been submitted with cryptographic confidentiality. Please copy your reference code to check progress.',
    });
  }),
);

router.get(
  '/grievances/track/:code',
  asyncRoute(async (req, res) => {
    const code = String(req.params.code || '')
      .trim()
      .toUpperCase();
    const row = await trackGrievance(code);
    if (!row)
      throw Object.assign(new Error('Grievance with that reference code was not found.'), {
        status: 404,
      });
    res.json({ grievance: row });
  }),
);

router.get(
  '/admin/grievances',
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const rows = await listGrievances();
    res.json({ grievances: rows });
  }),
);

router.patch(
  '/admin/grievances/:id',
  adminLimiter,
  asyncRoute(async (req, res) => {
    adminOnly(req);
    const input = validate(
      z.object({
        status: z.enum(['OPEN', 'UNDER_INVESTIGATION', 'RESOLVED', 'CLOSED']).optional(),
        assigned_to_icc: z.boolean().optional(),
        resolution_notes: z.string().trim().max(2000).nullable().optional(),
      }),
      req.body,
    );

    const updated = await updateGrievance(req.params.id, {
      status: input.status || null,
      icc: input.assigned_to_icc ?? null,
      notes: input.resolution_notes ?? null,
      resolved: input.status === 'RESOLVED' || input.status === 'CLOSED',
    });
    if (!updated) throw Object.assign(new Error('Grievance not found.'), { status: 404 });

    await audit({
      actorId: req.user.id,
      action: 'CONFIDENTIAL_GRIEVANCE_UPDATED',
      entityType: 'confidential_grievance',
      entityId: req.params.id,
      details: { status: input.status, assigned_to_icc: input.assigned_to_icc },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

export default router;
