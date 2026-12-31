import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { z } from 'zod';
import {
  audit,
  isSuperAdmin,
  notify,
  notifyAdmins,
  notifyMany,
  requireAdmin,
  requireAuth,
  requireSuperAdmin,
} from '../security.mts';
import { asyncRoute, dateSchema, idSchema, validate } from '../validate.mts';
import { earlyWarnings, warningsFrom } from '../early-warnings.mts';
import { assertNotOwnRequest, countedFrom, worksAs, worksAsIntern } from '../people.mts';
import {
  attendanceStatus,
  correctionTimesProblem,
  hasPassedAbsenceCutoff,
  indiaDate,
  indiaTime,
  isAttendanceAllowed,
  isOfficeNetworkIpAllowed,
  isScheduledWorkday,
  leaveBalanceSummary,
  netWorkedMinutes,
  normalizeClientIp,
  parseOfficeNetworkIps,
  POLICY,
  probationAfter,
  needsLateReview,
  statusWithoutCheckIn,
  summarizeAttendance,
} from '../policy.mts';
import {
  deleteProfilePhoto,
  profilePhotoUpload,
  readProfilePhoto,
  saveProfilePhoto,
  verifyImageSignature,
} from '../profile-photo.mts';
import {
  htmlEscape,
  sendEmail,
  sendHrNotificationEmail,
  smtpConfigured,
  getHrNotificationEmail,
} from '../mailer.mts';
import { getEmailOutboxSummary, retryFailedEmail } from '../email-outbox.mts';
import { dispatchWorkflowStatusEmail } from '../email-routing.mts';
import {
  createEmployee,
  getDatabaseVersion,
  latestChange,
  listActiveStaffIds,
  listAudit,
  listExitsOn,
  listSettings,
  listUsers,
  saveSettings,
  updateEmployee,
} from '../store/admin-store.mts';
import {
  decideLateArrival,
  listApprovedLeaveFrom,
  listDecidedRequests,
  listPendingRequests,
  withPendingRequest,
  type RequestKind,
} from '../store/approval-store.mts';
import {
  getAttendanceData,
  getDashboardData,
  getWarningData,
  getLeaveSummaryData,
  listLeaveBetween,
} from '../store/report-store.mts';
import { getEmployeeById } from '../store/auth-store.mts';
import { getProfilePhoto, swapProfilePhoto } from '../store/account-store.mts';
import { countPendingOutbox, listFailedOutbox } from '../store/email-store.mts';
import { getClosing } from '../store/month-store.mts';
import { getSetting } from '../store/workplace-store.mts';
import { monthBefore } from '../months.mts';
import { getLeaveBalances } from './leave.mts';
import { company, serviceName } from '../company.mts';

const router = Router();
router.use(requireAuth, requireAdmin);
const adminMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `admin:${req.user.id}`,
});
const emailTestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 2,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `admin-email-test:${req.user.id}`,
});

/** Someone promoted to administrator keeps their attendance and leave, under the rules they had. */
function keepTracking(changes: Record<string, any>, target: any) {
  if (
    ['SUPER_ADMIN', 'ADMIN'].includes(changes.role) &&
    ['EMPLOYEE', 'INTERN'].includes(target.role) &&
    changes.works_as === undefined
  )
    changes.works_as = worksAs(target);
}

/**
 * Tells the colleague who covers when someone's leave is approved: who is away, when, and their
 * note. The leave type and reason are private and must never be added here.
 */
async function tellCover(leave: any) {
  const person = await getEmployeeById(leave.employee_id);
  if (!person) return;
  const day = (value: unknown) =>
    new Intl.DateTimeFormat('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(`${String(value).slice(0, 10)}T12:00:00Z`));
  const [from, to] = [day(leave.start_date), day(leave.end_date)];
  const when = leave.half_day
    ? `for the ${leave.half_day === 'FIRST' ? 'first' : 'second'} half of ${from}`
    : from === to
      ? `on ${from}`
      : `from ${from} to ${to}`;
  await notify(
    leave.cover_id,
    `You are covering for ${person.full_name}`,
    `${person.full_name} is away ${when}.${leave.handover_note ? ` Their note: ${leave.handover_note}` : ''}`,
    'UPDATE',
    { type: 'cover' },
  );
}

/** A plain administrator cannot change a Super Administrator's account. */
async function assertMayChange(actor: any, id: string) {
  const target: any = await getEmployeeById(id);
  if (!target) throw Object.assign(new Error('Employee not found.'), { status: 404 });
  if (isSuperAdmin(target) && !isSuperAdmin(actor))
    throw Object.assign(
      new Error('Only a Super Administrator can modify another Super Administrator account.'),
      { status: 403 },
    );
}

async function effectiveAttendance(from, to, preloaded?: any) {
  const fromDate = new Date(`${from}T12:00:00Z`);
  const toDate = new Date(`${to}T12:00:00Z`);
  if (
    !dateSchema.safeParse(from).success ||
    !dateSchema.safeParse(to).success ||
    Number.isNaN(fromDate.getTime()) ||
    Number.isNaN(toDate.getTime()) ||
    from > to ||
    (toDate.getTime() - fromDate.getTime()) / 86400000 > 366
  ) {
    throw Object.assign(new Error('Choose a valid date range of no more than one year.'), {
      status: 400,
    });
  }
  const [data, startsOn] = await Promise.all([
    preloaded || getAttendanceData(from, to),
    getSetting('attendance_starts_on'),
  ]);
  const { records, people, leaves, wfh, customHolidays, scheduleExceptions } = data;
  const firstDay = new Map<string, string | null>(
    people.map((person) => [person.id, countedFrom(person.joined_on, startsOn)]),
  );
  const holidays = new Set(customHolidays.map((x) => x.date));
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++)
    for (const [month, day] of [
      [1, 26],
      [8, 15],
      [10, 2],
    ])
      holidays.add(`${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  const result: any[] = [...records];
  const present = new Set(
    records.map((r) => `${r.employee_id}:${String(r.attendance_date).slice(0, 10)}`),
  );
  const approvedStartByEmployeeDate = new Map(
    scheduleExceptions.map((x) => [`${x.employee_id}:${x.exception_date}`, x.approved_start_time]),
  );
  const today = indiaDate();
  const currentTime = indiaTime().slice(0, 5);
  for (let d = new Date(fromDate); d <= toDate; d.setUTCDate(d.getUTCDate() + 1)) {
    const date = d.toISOString().slice(0, 10);
    // Sundays are not scheduled workdays, so they must never synthesise an ABSENT row.
    if (date > today || !isScheduledWorkday(date, holidays)) continue;
    const isPast = date < today;
    for (const person of people) {
      if (date < (firstDay.get(person.id) || '') || present.has(`${person.id}:${date}`)) continue;
      const scheduledStart =
        approvedStartByEmployeeDate.get(`${person.id}:${date}`) || POLICY.standardStart;
      const absenceCutoff =
        isPast || hasPassedAbsenceCutoff(String(currentTime), String(scheduledStart));
      const onLeave = leaves.some(
        (item) =>
          item.employee_id === person.id && item.start_date <= date && item.end_date >= date,
      );
      const remote = wfh.some(
        (item) => item.employee_id === person.id && item.request_date === date,
      );
      const status = statusWithoutCheckIn({ onLeave, remote, pastCutoff: absenceCutoff });
      if (!status) continue;
      result.push({
        id: `${person.id}-${date}`,
        employee_id: person.id,
        attendance_date: date,
        check_in_at: null,
        check_out_at: null,
        check_in_method: status === 'WFH' ? 'WFH' : null,
        check_out_method: null,
        check_in_latitude: null,
        check_in_longitude: null,
        check_in_accuracy_m: null,
        check_in_distance_m: null,
        status,
        correction_pending: false,
        full_name: person.full_name,
        employee_code: person.employee_code,
        user_type: person.user_type,
        position: person.position,
        exit_count: 0,
      });
    }
  }
  return result.sort(
    (a, b) =>
      String(b.attendance_date).localeCompare(String(a.attendance_date)) ||
      String(a.full_name).localeCompare(String(b.full_name)),
  );
}

router.post(
  '/announcements',
  adminMutationLimiter,
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({
        title: z.string().trim().min(3).max(120),
        body: z.string().trim().min(8).max(1000),
      }),
      req.body,
    );
    const recipients = await listActiveStaffIds();
    await notifyMany(recipients, input.title, input.body, 'ANNOUNCEMENT', null);
    await audit({
      actorId: req.user.id,
      action: 'ANNOUNCEMENT_PUBLISHED',
      entityType: 'announcement',
      details: { title: input.title, recipientCount: recipients.length },
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true, recipientCount: recipients.length });
  }),
);

router.get(
  '/dashboard',
  asyncRoute(async (req, res) => {
    const today = indiaDate();
    // The warnings read three months of attendance, so the screen asks for them once per visit and
    // not on every refresh. If they fail, the overview still loads.
    const wantsWarnings = req.query.warnings === '1';
    const lastMonth = monthBefore(today.slice(0, 7));
    const [data, configuredLunch, warningData, startsOn, closing] = await Promise.all([
      getDashboardData(today),
      getSetting('fixed_lunch_minutes'),
      wantsWarnings
        ? getWarningData(warningsFrom(today), today).catch((error) => {
            console.error(
              JSON.stringify({
                type: 'early_warnings_failed',
                error: String(error?.message || error),
              }),
            );
            return null;
          })
        : null,
      wantsWarnings ? getSetting('attendance_starts_on') : null,
      wantsWarnings ? getClosing(lastMonth) : null,
    ]);
    const lunch = Number(configuredLunch || POLICY.fixedLunchMinutes);
    const effectiveToday = await effectiveAttendance(today, today, data.attendance);
    const year = today.slice(0, 4);
    const nationalNames = new Map([
      [year + '-01-26', 'Republic Day'],
      [year + '-08-15', 'Independence Day'],
      [year + '-10-02', 'Gandhi Jayanti'],
    ]);
    const officeHoliday = !isAttendanceAllowed(
      today,
      new Set(data.holidayName !== null ? [today] : []),
    );
    const holidayName = data.holidayName || nationalNames.get(today) || '';
    const absenceCount = effectiveToday.filter((row) => row.status === 'ABSENT').length;
    const leaveCount = effectiveToday.filter((row) => row.status === 'ON_LEAVE').length;
    const attendanceMap = new Map(effectiveToday.map((row) => [row.employee_id, row]));
    const recent = data.staff.map((person: any) => {
      const row = attendanceMap.get(person.id);
      return {
        id: row?.id || person.id,
        employee_id: person.id,
        attendance_date: today,
        check_in_at: row?.check_in_at || null,
        check_out_at: row?.check_out_at || null,
        check_in_method: row?.check_in_method || null,
        check_out_method: row?.check_out_method || null,
        status: row?.status || null,
        full_name: person.full_name,
        employee_code: person.employee_code,
        user_type: person.user_type,
        title: person.title,
        worked_minutes:
          row?.check_in_at && row?.check_out_at
            ? netWorkedMinutes(row.check_in_at, row.check_out_at, lunch)
            : null,
      };
    });
    // Active staff only, and each person once: "In office" is checked in and not remote.
    const approvedWfhCount = recent.filter((row) => row.check_in_method === 'WFH').length;
    const inOfficeCount = recent.filter(
      (row) => row.check_in_at && row.check_in_method !== 'WFH',
    ).length;
    res.json({
      date: today,
      officeHoliday,
      holidayName,
      stats: {
        employees: data.employees,
        present: data.present,
        inOffice: inOfficeCount,
        onTime: data.onTime,
        late: data.late,
        stillIn: data.stillIn,
        pending: data.pending,
        outNow: data.out.length,
        absent: absenceCount,
        onLeave: leaveCount,
        approvedWfh: approvedWfhCount,
      },
      temporaryExits: data.out,
      recent,
      // Last month, while it still has to be closed.
      ...(wantsWarnings
        ? {
            monthToClose:
              startsOn && lastMonth >= startsOn.slice(0, 7) && closing?.status !== 'CLOSED'
                ? lastMonth
                : null,
          }
        : {}),
      ...(warningData
        ? {
            warnings: earlyWarnings({
              today,
              people: data.attendance.people,
              startsOn,
              lunchMinutes: lunch,
              ...warningData,
            }),
          }
        : {}),
    });
  }),
);
router.get(
  '/email-outbox',
  adminMutationLimiter,
  asyncRoute(async (req, res) => {
    const summary = await getEmailOutboxSummary();
    const failed = await listFailedOutbox();
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ summary, failed });
  }),
);

router.post(
  '/email-outbox/:id/retry',
  adminMutationLimiter,
  asyncRoute(async (req, res) => {
    const retried = await retryFailedEmail(String(req.params.id));
    if (!retried)
      throw Object.assign(new Error('A failed outbox message with this ID was not found.'), {
        status: 404,
      });
    await audit({
      actorId: req.user.id,
      action: 'EMAIL_OUTBOX_RETRY_REQUESTED',
      entityType: 'email_outbox',
      entityId: String(req.params.id),
      details: { reset_attempts: true },
      ipAddress: req.ip,
    });
    res.status(202).json({ ok: true, id: String(req.params.id), status: 'PENDING' });
  }),
);

router.get(
  '/email-status',
  asyncRoute(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      configured: smtpConfigured(),
      host: process.env.SMTP_HOST ? String(process.env.SMTP_HOST).trim() : null,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true',
      from: process.env.SMTP_FROM
        ? String(process.env.SMTP_FROM).trim()
        : process.env.SMTP_USER
          ? String(process.env.SMTP_USER).trim()
          : null,
      required: String(process.env.SMTP_REQUIRED || 'false').toLowerCase() === 'true',
      hrNotificationEmail: getHrNotificationEmail(),
    });
  }),
);
router.post(
  '/email-test',
  emailTestLimiter,
  asyncRoute(async (req, res) => {
    const recipient = getHrNotificationEmail();
    if (!recipient)
      throw Object.assign(new Error('HR notification mailbox is not configured.'), { status: 503 });
    try {
      const result = await sendHrNotificationEmail({
        subject: `${company.name} HRMS · SMTP test`,
        text: `SMTP is configured correctly for ${company.name} HRMS administrator notifications.`,
        html: `<p style="font-family:Arial,sans-serif"><strong>${htmlEscape(company.name)} HRMS</strong><br>SMTP is configured correctly for the configured HR notification mailbox.</p>`,
      });
      if (result.skipped)
        throw Object.assign(new Error('SMTP email is not configured.'), { status: 503 });
      await audit({
        actorId: req.user.id,
        action: 'SMTP_TEST_EMAIL_SENT',
        entityType: 'system',
        details: { recipient },
        ipAddress: req.ip,
      });
      res.json({ ok: true, recipient });
    } catch (error) {
      console.warn(
        JSON.stringify({
          type: 'smtp_test_failed',
          request_id: req.requestId,
          recipient,
          error: String(error?.message || error),
        }),
      );
      if (error?.status) throw error;
      throw Object.assign(
        new Error(
          'SMTP delivery failed. Check the production SMTP host, port, sender, username, and provider app password.',
        ),
        { status: 502 },
      );
    }
  }),
);
router.get(
  '/system-health',
  asyncRoute(async (req, res) => {
    const started = process.hrtime.bigint();
    const mysql_version = await getDatabaseVersion();
    const latencyMs = Number(process.hrtime.bigint() - started) / 1e6;
    const configuredNetwork = String(
      process.env.OFFICE_NETWORK_IPS ||
        (process.env.NODE_ENV === 'development' ? '127.0.0.1,::1' : ''),
    ).trim();
    const configuredNetworkIps = parseOfficeNetworkIps(configuredNetwork);
    const currentNetworkIp = normalizeClientIp(req.ip);
    let pendingEmails = 0;
    try {
      pendingEmails = await countPendingOutbox();
    } catch {}
    res.json({
      status: 'ok',
      service: serviceName(),
      version: process.env.APP_VERSION || '1.0.0',
      build:
        process.env.BUILD_SHA ||
        process.env.VERCEL_GIT_COMMIT_SHA ||
        process.env.GITHUB_SHA ||
        (process.env.NODE_ENV === 'production' ? 'production-unversioned' : 'development'),
      uptimeSeconds: Math.floor(process.uptime()),
      nodeVersion: process.version,
      mysqlVersion: mysql_version,
      databaseLatencyMs: latencyMs,
      emailOutbox: {
        pendingCount: pendingEmails,
        stalled: pendingEmails > 10,
      },
      officeNetwork: {
        configured: configuredNetworkIps.length > 0,
        matchedCurrentRequest:
          configuredNetworkIps.length > 0 &&
          isOfficeNetworkIpAllowed(currentNetworkIp, configuredNetwork),
        currentClientIp: currentNetworkIp,
        configuredIpCount: configuredNetworkIps.length,
      },
    });
  }),
);

router.get(
  '/users',
  asyncRoute(async (req, res) => {
    const users = await listUsers();
    res.json({ users });
  }),
);
router.post(
  '/users',
  adminMutationLimiter,
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({
        employeeCode: z.string().trim().min(2).max(24),
        fullName: z.string().trim().min(2).max(120),
        email: z.string().trim().email().max(254),
        userType: z.enum(['SUPER_ADMIN', 'ADMIN', 'EMPLOYEE', 'INTERN']).default('EMPLOYEE'),
        title: z.string().trim().max(120).default('Employee'),
        position: z.string().trim().min(2).max(120).default('Employee'),
        branch: z.string().trim().min(2).max(100).default(company.city),
        department: z.string().trim().min(2).max(120).default('General'),
        phone: z.string().trim().max(32).optional(),
        wfhEnabled: z.boolean().default(false),
        joinedOn: dateSchema.optional(),
        probationEndDate: dateSchema.nullable().optional(),
        // Administrators are tracked like everyone else; null is for a shared account.
        worksAs: z.enum(['EMPLOYEE', 'INTERN']).nullable().default('EMPLOYEE'),
      }),
      req.body,
    );
    if (input.userType === 'SUPER_ADMIN' && !isSuperAdmin(req.user)) {
      throw Object.assign(
        new Error('Only a Super Administrator can provision a Super Administrator account.'),
        { status: 403 },
      );
    }
    const id = crypto.randomUUID();
    const role = input.userType;
    const joined = input.joinedOn || indiaDate();
    const probation = input.probationEndDate ?? probationAfter(joined);
    await createEmployee({
      id,
      code: input.employeeCode,
      name: input.fullName,
      email: input.email.toLowerCase(),
      role,
      title: input.title || input.position || 'Employee',
      position: input.position || input.title || 'Employee',
      branch: input.branch,
      department: input.department,
      phone: input.phone || null,
      joined,
      probation,
      worksAs: ['SUPER_ADMIN', 'ADMIN'].includes(role) ? input.worksAs : null,
      wfh: input.wfhEnabled,
      history: {
        title: input.title || input.position || 'Employee',
        notes: 'Initial employee lifecycle record.',
      },
      tasks: [
        ['Verify identity documents', 'DOCUMENTS'],
        ['Complete HR profile', 'PROFILE'],
        ['Confirm company policies', 'POLICIES'],
      ],
      actorId: req.user.id,
    });
    await audit({
      actorId: req.user.id,
      action: 'EMPLOYEE_CREATED',
      entityType: 'employee',
      entityId: id,
      details: { employee_code: input.employeeCode, role },
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true, id });
  }),
);
router.patch(
  '/users/:id',
  adminMutationLimiter,
  asyncRoute(async (req, res) => {
    const input = validate(
      z
        .object({
          fullName: z.string().trim().min(2).max(120).optional(),
          email: z.string().trim().email().max(254).optional(),
          title: z.string().trim().max(120).optional(),
          position: z.string().trim().min(2).max(120).optional(),
          branch: z.string().trim().min(2).max(100).optional(),
          department: z.string().trim().min(2).max(120).optional(),
          phone: z.string().trim().max(32).nullable().optional(),
          userType: z.enum(['SUPER_ADMIN', 'ADMIN', 'EMPLOYEE', 'INTERN']).optional(),
          status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
          wfhEnabled: z.boolean().optional(),
          worksAs: z.enum(['EMPLOYEE', 'INTERN']).nullable().optional(),
          joinedOn: dateSchema.optional(),
          probationEndDate: dateSchema.nullable().optional(),
        })
        .refine((body) => Object.keys(body).length > 0, 'Make at least one change.'),
      req.body,
    );
    const fields = {
      fullName: ['full_name', input.fullName],
      email: ['email', input.email?.toLowerCase()],
      title: ['title', input.title],
      position: ['position', input.position],
      branch: ['branch', input.branch],
      department: ['department', input.department],
      phone: ['phone', input.phone],
      userType: ['user_type', input.userType],
      status: ['status', input.status],
      wfhEnabled: ['wfh_enabled', input.wfhEnabled],
      worksAs: ['works_as', input.worksAs],
      joinedOn: ['joined_on', input.joinedOn],
      probationEndDate: ['probation_end_date', input.probationEndDate],
    };
    const changes: Record<string, any> = {};
    for (const [column, value] of Object.values(fields))
      if (value !== undefined) changes[String(column)] = value;
    if (input.userType !== undefined) changes.role = input.userType;
    await updateEmployee(
      req.params.id,
      changes,
      async (target, countActiveSuperAdmins) => {
        if (!target) throw Object.assign(new Error('Employee not found.'), { status: 404 });
        const targetIsSuperAdmin =
          target.role === 'SUPER_ADMIN' || target.user_type === 'SUPER_ADMIN';
        const actorIsSuperAdmin = isSuperAdmin(req.user);
        keepTracking(changes, target);
        if (input.worksAs !== undefined && !actorIsSuperAdmin)
          throw Object.assign(
            new Error('Only a Super Administrator can change who also works as staff.'),
            { status: 403 },
          );

        if (req.params.id === req.user.id) {
          if (input.status === 'INACTIVE')
            throw Object.assign(
              new Error('You cannot deactivate your own administrator account.'),
              {
                status: 400,
              },
            );
          if (input.userType !== undefined) {
            if (!actorIsSuperAdmin)
              throw Object.assign(
                new Error('You cannot change the role of your own administrator account.'),
                { status: 400 },
              );
          }
          // These dates decide how much leave someone has earned.
          if (
            !actorIsSuperAdmin &&
            (input.joinedOn !== undefined || input.probationEndDate !== undefined)
          )
            throw Object.assign(
              new Error(
                'You cannot change your own joining or probation date. Ask a Super Administrator.',
              ),
              { status: 403 },
            );
        } else {
          if (targetIsSuperAdmin && !actorIsSuperAdmin) {
            throw Object.assign(
              new Error(
                'Only a Super Administrator can modify another Super Administrator account.',
              ),
              { status: 403 },
            );
          }
          if (input.userType === 'SUPER_ADMIN' && !actorIsSuperAdmin) {
            throw Object.assign(
              new Error('Only a Super Administrator can promote a user to Super Administrator.'),
              { status: 403 },
            );
          }
        }
        // Counted for every demotion, not only one's own: two super administrators demoting each
        // other at the same moment would otherwise leave none.
        if (
          targetIsSuperAdmin &&
          target.status === 'ACTIVE' &&
          ((input.userType !== undefined && input.userType !== 'SUPER_ADMIN') ||
            input.status === 'INACTIVE') &&
          (await countActiveSuperAdmins()) <= 1
        )
          throw Object.assign(
            new Error('Cannot demote the last active Super Administrator in the organization.'),
            { status: 400 },
          );
      },
      // A role change takes effect at once: every open session is ended.
      { endSessions: input.userType !== undefined },
    );
    await audit({
      actorId: req.user.id,
      action: 'EMPLOYEE_UPDATED',
      entityType: 'employee',
      entityId: req.params.id,
      details: { fields: Object.keys(input) },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

router.put(
  ['/employees/:id/role', '/users/:id/role'],
  adminMutationLimiter,
  asyncRoute(async (req, res) => {
    const schema = z.object({
      role: z.enum(['SUPER_ADMIN', 'ADMIN', 'EMPLOYEE', 'INTERN']),
    });
    const input = validate(schema, req.body);
    const targetId = req.params.id;
    const newRole = input.role;

    const changes: Record<string, any> = { role: newRole, user_type: newRole };
    const changedTarget = await updateEmployee(
      targetId,
      changes,
      async (target, countActiveSuperAdmins) => {
        // Guard 1: Target existence and active status
        if (!target) {
          throw Object.assign(new Error('Employee not found.'), { status: 404 });
        }
        if (target.status !== 'ACTIVE') {
          throw Object.assign(new Error('Cannot change the role of an inactive account.'), {
            status: 400,
          });
        }
        keepTracking(changes, target);

        const targetIsSuperAdmin =
          target.role === 'SUPER_ADMIN' || target.user_type === 'SUPER_ADMIN';
        const actorIsSuperAdmin = isSuperAdmin(req.user);

        // Guard 2: Protecting Super Admins (Only Super Admins can alter or demote a Super Admin)
        if (targetIsSuperAdmin && !actorIsSuperAdmin) {
          throw Object.assign(
            new Error('Only a Super Administrator can modify another Super Administrator account.'),
            { status: 403 },
          );
        }

        // Guard 3: Blocking unauthorized promotions (Standard Admins cannot grant SUPER_ADMIN)
        if (newRole === 'SUPER_ADMIN' && !actorIsSuperAdmin) {
          throw Object.assign(
            new Error('Only a Super Administrator can promote a user to Super Administrator.'),
            { status: 403 },
          );
        }

        // Guard 4: Lockout prevention (the last active Super Admin cannot be demoted, by anyone)
        if (targetIsSuperAdmin && newRole !== 'SUPER_ADMIN') {
          const activeSuperCount = await countActiveSuperAdmins();
          if (activeSuperCount <= 1) {
            throw Object.assign(
              new Error('Cannot demote the last active Super Administrator in the organization.'),
              { status: 400 },
            );
          }
        }

        // Guard 5: Self-promotion prevention (Standard Admins cannot alter or elevate their own privileges)
        if (req.user.id === target.id && !actorIsSuperAdmin) {
          throw Object.assign(
            new Error('Administrators cannot alter or elevate their own privileges.'),
            { status: 403 },
          );
        }
      },
      // Bumps session_version and revokes open sessions, so the old role stops working at once.
      { endSessions: true },
    );

    // audit(), notify() and notifyAdmins() go through the shared pool, so running them inside
    // the transaction committed them independently of it: a failed commit left an audit entry
    // and a user notification for a privilege change that never happened, and a deadlock retry
    // duplicated all three. They belong after the transaction has committed.
    await audit({
      actorId: req.user.id,
      action: 'ROLE_CHANGED',
      entityType: 'employee',
      entityId: targetId,
      details: {
        targetEmail: changedTarget.email,
        targetCode: changedTarget.employee_code,
        previousRole: changedTarget.role,
        previousUserType: changedTarget.user_type,
        newRole,
      },
      ipAddress: req.ip,
    });
    const displayRole =
      newRole === 'SUPER_ADMIN'
        ? 'Super Administrator'
        : newRole === 'ADMIN'
          ? 'Administrator'
          : newRole === 'INTERN'
            ? 'Intern'
            : 'Employee';
    await notify(
      targetId,
      'Organizational Role Updated',
      `Your account role has been updated to ${displayRole}. Active sessions have been refreshed.`,
      'UPDATE',
      { type: 'role_changed', newRole },
    );
    await notifyAdmins(
      'Workforce Role Updated',
      `${req.user.full_name} updated ${changedTarget.full_name}'s role to ${displayRole}.`,
      'UPDATE',
      { type: 'role_changed', targetId, newRole },
    );

    res.json({ ok: true, id: targetId, role: newRole, userType: newRole });
  }),
);

router.post(
  '/users/:id/photo',
  adminMutationLimiter,
  profilePhotoUpload.single('photo'),
  asyncRoute(async (req, res) => {
    if (!req.file)
      throw Object.assign(new Error('Choose a JPG, PNG, or WebP profile photo up to 4 MB.'), {
        status: 400,
      });
    verifyImageSignature(req.file.buffer, req.file.mimetype);
    await assertMayChange(req.user, req.params.id);
    const saved = await saveProfilePhoto(req.params.id, req.file);
    let previousKey: string | null;
    try {
      previousKey = await swapProfilePhoto(req.params.id, saved);
    } catch (error) {
      await deleteProfilePhoto(saved.key);
      throw error;
    }
    await deleteProfilePhoto(previousKey);
    await audit({
      actorId: req.user.id,
      action: 'EMPLOYEE_PROFILE_PHOTO_UPDATED',
      entityType: 'employee',
      entityId: req.params.id,
      details: { content_type: req.file.mimetype },
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true });
  }),
);

router.delete(
  '/users/:id/photo',
  adminMutationLimiter,
  asyncRoute(async (req, res) => {
    await assertMayChange(req.user, req.params.id);
    await deleteProfilePhoto(await swapProfilePhoto(req.params.id, null));
    await audit({
      actorId: req.user.id,
      action: 'EMPLOYEE_PROFILE_PHOTO_REMOVED',
      entityType: 'employee',
      entityId: req.params.id,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

router.get(
  '/users/:id/photo',
  asyncRoute(async (req, res) => {
    const photo = await getProfilePhoto(req.params.id);
    if (!photo?.profile_photo_key) return res.status(404).end();
    const file = await readProfilePhoto(photo.profile_photo_key);
    res.setHeader('Content-Type', photo.profile_photo_content_type || 'image/jpeg');
    res.setHeader(
      'Content-Disposition',
      "inline; filename*=UTF-8''" +
        encodeURIComponent(photo.profile_photo_filename || 'profile-photo'),
    );
    res.setHeader('Cache-Control', 'private, no-store');
    if (file.kind === 'buffer') Readable.from(file.buffer).pipe(res);
    else
      file.stream
        .on('error', () => {
          console.error(
            JSON.stringify({
              type: 'admin_profile_photo_stream_failed',
              request_id: req.requestId,
            }),
          );
          if (!res.headersSent)
            res.status(503).json({
              error: 'Private document storage is temporarily unavailable.',
              requestId: req.requestId,
            });
          else res.destroy();
        })
        .pipe(res);
  }),
);
router.get(
  '/attendance',
  asyncRoute(async (req, res) => {
    const from = String(req.query.from || indiaDate());
    const to = String(req.query.to || from);
    if (!dateSchema.safeParse(from).success || !dateSchema.safeParse(to).success || from > to)
      throw Object.assign(new Error('Choose a valid date range.'), { status: 400 });
    const rows = await effectiveAttendance(from, to);
    res.json({ records: rows });
  }),
);

router.get(
  '/approvals',
  asyncRoute(async (req, res) => {
    const pending = await listPendingRequests();
    // The Requests screen on a phone also shows what each leave request leaves over and who else is
    // away. Worked out only when asked, because it reads more.
    const leave = req.query.details === '1' ? pending.filter((r) => r.type === 'leave') : [];
    if (leave.length) {
      const day = (value: unknown) => String(value).slice(0, 10);
      const [balances, approved] = await Promise.all([
        Promise.all(
          leave.map((r) => getLeaveBalances(r.employee_id, null, day(r.date).slice(0, 4))),
        ),
        listApprovedLeaveFrom(leave.map((r) => day(r.date)).sort()[0]),
      ]);
      leave.forEach((r, i) => {
        // A waiting request is already taken off what is left.
        r.days_left = balances[i].find((b) => b.type === r.category)?.remaining ?? null;
        r.also_away = [
          ...new Set(
            approved
              .filter(
                (other) =>
                  other.employee_id !== r.employee_id &&
                  day(other.start_date) <= day(r.end_date) &&
                  day(other.end_date) >= day(r.date),
              )
              .map((other) => other.full_name),
          ),
        ];
      });
    }
    res.json({
      approvals: pending.sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
      ),
    });
  }),
);

router.get(
  '/approvals/decided',
  asyncRoute(async (req, res) => res.json({ decided: await listDecidedRequests() })),
);

router.post(
  '/approvals/:type/:id',
  adminMutationLimiter,
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({
        decision: z.enum(['APPROVED', 'REJECTED']),
        note: z.string().trim().max(1000).optional(),
        checkIn: z.string().datetime().optional().nullable(),
        checkOut: z.string().datetime().optional().nullable(),
      }),
      req.body,
    );
    const kind = req.params.type;
    if (!['leave', 'wfh', 'correction', 'flex'].includes(kind))
      throw Object.assign(new Error('Unknown approval type.'), { status: 400 });
    let employeeId = null;
    let recordDate = null;
    let itemRecord: any = null;
    await withPendingRequest(kind as RequestKind, req.params.id, async (request) => {
      const { item } = request;
      assertNotOwnRequest(item.employee_id, req.user.id);
      itemRecord = item;
      employeeId = item.employee_id;
      recordDate = item.start_date || item.request_date || item.attendance_date;
      if (input.decision === 'APPROVED')
        await request.assertMonthOpen(recordDate, item.end_date || recordDate);
      if (input.decision === 'APPROVED' && kind === 'leave') {
        const employment = await request.employment();
        if (String(employment?.status || '').toUpperCase() === 'INACTIVE') {
          const lastWorkingDate = String(employment?.last_working_date || '').slice(0, 10);
          if (!lastWorkingDate)
            throw Object.assign(
              new Error(
                'Cannot approve leave for an inactive employee without a recorded last working date. Resolve the employment record with HR first.',
              ),
              { status: 409 },
            );
          if (String(item.end_date).slice(0, 10) > lastWorkingDate)
            throw Object.assign(
              new Error('This leave extends beyond the employee’s recorded last working date.'),
              { status: 409 },
            );
        }
        // A half-day leave coexists with attendance, WFH, flex-start and correction records
        // on its day, so only full-day leave is checked against them.
        if (!item.half_day) {
          if (await request.hasRequest('wfh', item.start_date, item.end_date))
            throw Object.assign(
              new Error(
                'This leave overlaps a pending or approved WFH request. Resolve the WFH request before approving leave.',
              ),
              { status: 409 },
            );
          if (await request.hasAttendance(item.start_date, item.end_date))
            throw Object.assign(
              new Error(
                'Attendance already exists during this leave period. Review the attendance record before approving leave.',
              ),
              { status: 409 },
            );
          if (await request.hasRequest('flex', item.start_date, item.end_date))
            throw Object.assign(
              new Error(
                'This leave overlaps a pending or approved flex-start request. Resolve the flex-start request before approving leave.',
              ),
              { status: 409 },
            );
          if (await request.hasRequest('correction', item.start_date, item.end_date, ['PENDING']))
            throw Object.assign(
              new Error(
                'A pending attendance correction overlaps this leave. Resolve it before approving leave.',
              ),
              { status: 409 },
            );
        }
        // Leave for a morning explains arriving late that day, so HR has nothing left to decide.
        if (item.half_day === 'FIRST') {
          const day = await request.attendanceOn(String(item.start_date).slice(0, 10));
          if (day?.late_review) await request.clearLateReview(day);
        }
      }
      if (input.decision === 'APPROVED' && kind === 'wfh') {
        if (await request.hasFullDayLeave(item.request_date))
          throw Object.assign(
            new Error(
              'This WFH request overlaps a pending or approved leave request. Resolve the leave request before approving WFH.',
            ),
            { status: 409 },
          );
        if (await request.hasAttendance(item.request_date, item.request_date))
          throw Object.assign(
            new Error(
              'Attendance already exists for this date. Review the attendance record before approving WFH.',
            ),
            { status: 409 },
          );
        if (await request.hasRequest('flex', item.request_date, item.request_date))
          throw Object.assign(
            new Error(
              'This WFH request overlaps a pending or approved flex-start request. Resolve the flex-start request before approving WFH.',
            ),
            { status: 409 },
          );
        if (
          await request.hasRequest('correction', item.request_date, item.request_date, ['PENDING'])
        )
          throw Object.assign(
            new Error(
              'A pending attendance correction exists for this date. Resolve it before approving WFH.',
            ),
            { status: 409 },
          );
      }
      if (kind === 'correction' && input.decision === 'APPROVED') {
        if (await request.hasFullDayLeave(item.attendance_date))
          throw Object.assign(
            new Error(
              'This correction overlaps pending or approved leave. Resolve the leave request before adding attendance to this date.',
            ),
            { status: 409 },
          );
        const existing = await request.attendanceOn(item.attendance_date);
        const approvedStart = await request.approvedStartOn(item.attendance_date);
        const lateThreshold = await request.setting('late_threshold');

        // DATETIME columns arrive as 'YYYY-MM-DD HH:MM:SS' under dateStrings, which V8 would
        // parse in the server's local zone; pin them to UTC the way policy.mts does.
        const fromDb = (value: any) =>
          value ? new Date(`${String(value).replace(' ', 'T')}Z`) : null;

        const checkIn = input.checkIn
          ? new Date(input.checkIn)
          : fromDb(item.requested_check_in_at) || fromDb(existing?.check_in_at);
        // A missing or explicit-null checkOut means "leave it as it is". Honouring null as a
        // value previously erased a real recorded check-out and reopened the shift.
        const checkOut = input.checkOut
          ? new Date(input.checkOut)
          : fromDb(item.requested_check_out_at) || fromDb(existing?.check_out_at);

        if (!checkIn)
          throw Object.assign(
            new Error(
              'This day has no check-in. Enter the check-in time to approve the correction.',
            ),
            { status: 400 },
          );
        // Only the times being entered now: an untouched record is not judged again.
        const problem = correctionTimesProblem({
          date: String(item.attendance_date).slice(0, 10),
          checkIn: input.checkIn || item.requested_check_in_at ? checkIn : null,
          checkOut: input.checkOut || item.requested_check_out_at ? checkOut : null,
        });
        if (problem) throw Object.assign(new Error(problem), { status: 400 });
        if (checkOut && checkOut < checkIn)
          throw Object.assign(
            new Error('Check-out must be after check-in. Please verify the timestamps.'),
            { status: 400 },
          );
        const status = attendanceStatus(
          checkIn,
          approvedStart,
          String(lateThreshold || POLICY.lateThreshold),
        );
        // A corrected arrival is judged on its new time. A decision already made about the same
        // time stands, so fixing only the check-out does not reopen it.
        const date = String(item.attendance_date).slice(0, 10);
        const minute = (value: Date | null) => value && Math.floor(value.getTime() / 60000);
        const lateReview =
          !needsLateReview({ date, checkIn, status, approvedStart }) ||
          date < String((await request.setting('attendance_starts_on')) || '') ||
          (await request.hasMorningLeave(date))
            ? null
            : minute(fromDb(existing?.check_in_at)) === minute(checkIn)
              ? (existing.late_review ?? null)
              : 'PENDING';
        await request.saveCorrectedAttendance({
          existing,
          date: item.attendance_date,
          checkIn,
          checkOut: checkOut || null,
          status,
          approvedStart,
          lateReview,
        });
      }
      if (kind === 'flex' && input.decision === 'APPROVED') {
        if (await request.hasFullDayLeave(item.request_date))
          throw Object.assign(
            new Error(
              'This flex-start request overlaps pending or approved leave. Resolve leave before approving the flex start.',
            ),
            { status: 409 },
          );
        if (await request.hasAttendance(item.request_date, item.request_date))
          throw Object.assign(
            new Error(
              'Attendance is already recorded for this date. A flex-start approval cannot change it retroactively.',
            ),
            { status: 409 },
          );
        if (
          await request.hasRequest('correction', item.request_date, item.request_date, ['PENDING'])
        )
          throw Object.assign(
            new Error(
              'A pending attendance correction exists for this date. Resolve it before approving a flex start.',
            ),
            { status: 409 },
          );
        if (await request.hasRequest('wfh', item.request_date, item.request_date))
          throw Object.assign(
            new Error('This flex-start request overlaps pending or approved WFH.'),
            { status: 409 },
          );
        await request.grantFlexStart({
          date: item.request_date,
          time: item.requested_start_time,
          // The request allows 1,000 characters; the exception's reason column holds 500.
          reason: String(item.reason || '').slice(0, 500),
          actorId: req.user.id,
        });
      }
      await request.decide({
        decision: input.decision,
        actorId: req.user.id,
        note: input.note || null,
      });
    });
    const requestLabel =
      kind === 'correction'
        ? 'Attendance correction'
        : kind === 'flex'
          ? 'Flex-start request'
          : kind === 'wfh'
            ? 'WFH request'
            : 'Leave request';
    await notify(
      employeeId,
      `${requestLabel} ${input.decision === 'APPROVED' ? 'approved' : 'declined'}`,
      input.decision === 'APPROVED'
        ? 'Your request has been approved.'
        : `Your request was declined.${input.note ? ` Note: ${input.note}` : ''}`,
      'APPROVAL',
      { type: kind, id: req.params.id, decision: input.decision },
    );
    if (kind === 'leave' && input.decision === 'APPROVED' && itemRecord.cover_id)
      await tellCover(itemRecord);
    await audit({
      actorId: req.user.id,
      action: `${kind.toUpperCase()}_${input.decision}`,
      entityType: `${kind}_request`,
      entityId: req.params.id,
      details: { decision: input.decision, date: recordDate },
      ipAddress: req.ip,
    });

    if (employeeId) {
      const summaryDetails: Array<{ label: string; value: string }> = [];
      if (kind === 'leave' && itemRecord) {
        summaryDetails.push(
          { label: 'Leave Type', value: itemRecord.leave_type || 'Leave' },
          {
            label: 'Duration',
            value: `${itemRecord.days || 1} day(s) (${String(itemRecord.start_date || '').slice(0, 10)} to ${String(itemRecord.end_date || '').slice(0, 10)})`,
          },
        );
      } else if (kind === 'wfh' && itemRecord) {
        summaryDetails.push(
          { label: 'Category', value: itemRecord.request_kind || 'Work From Home' },
          { label: 'Date', value: String(itemRecord.request_date || '').slice(0, 10) },
        );
      } else if (kind === 'correction' && itemRecord) {
        summaryDetails.push(
          {
            label: 'Attendance Date',
            value: String(itemRecord.attendance_date || '').slice(0, 10),
          },
          { label: 'Reason', value: itemRecord.reason || 'N/A' },
        );
      } else if (kind === 'flex' && itemRecord) {
        summaryDetails.push(
          { label: 'Requested Date', value: String(itemRecord.request_date || '').slice(0, 10) },
          {
            label: 'Requested Start Time',
            value: String(itemRecord.requested_start_time || '').slice(0, 5),
          },
        );
      } else if (recordDate) {
        summaryDetails.push({ label: 'Date', value: String(recordDate).slice(0, 10) });
      }

      try {
        await dispatchWorkflowStatusEmail({
          requestId: req.params.id,
          requestType: kind as any,
          employeeId,
          title: requestLabel,
          decision: input.decision,
          summaryDetails,
          reviewerNote: input.note || null,
          portalRoute: kind === 'leave' ? '/leave' : kind === 'wfh' ? '/wfh' : '/attendance',
        });
      } catch (e: any) {
        console.error(
          JSON.stringify({
            type: 'approval_status_email_dispatch_failed',
            request_id: req.params.id,
            kind,
            error: String(e?.message || e),
          }),
        );
      }
    }

    res.json({ ok: true });
  }),
);

/** What a late arrival counts as. Also changes an earlier decision. */
router.post(
  '/late-arrivals/:id',
  adminMutationLimiter,
  asyncRoute(async (req, res) => {
    const id = validate(idSchema, req.params.id);
    const input = validate(
      z.object({
        decision: z.enum(['HALF_DAY', 'FULL_DAY', 'LATE_ONLY']),
        current: z.enum(['PENDING', 'HALF_DAY', 'FULL_DAY', 'LATE_ONLY']),
        note: z.string().trim().max(1000).optional(),
      }),
      req.body,
    );
    const { employeeId, date } = await decideLateArrival({
      id,
      from: input.current,
      to: input.decision,
      note: input.note || null,
      actorId: req.user.id,
      allow: (employee) => assertNotOwnRequest(employee, req.user.id),
    });
    await audit({
      actorId: req.user.id,
      action: 'LATE_ARRIVAL_DECIDED',
      entityType: 'attendance',
      entityId: id,
      details: { date, from: input.current, to: input.decision },
      ipAddress: req.ip,
    });
    const outcome = {
      HALF_DAY: 'counted as a half day off',
      FULL_DAY: 'counted as a full day off',
      LATE_ONLY: 'marked late only, so it is a full working day',
    }[input.decision];
    await notify(
      employeeId,
      input.current === 'PENDING' ? 'HR reviewed your late arrival' : 'HR changed a late arrival',
      `Your late arrival on ${date} was ${outcome}.${input.note ? ` Note: ${input.note}` : ''}`,
      'APPROVAL',
      { type: 'late', id, decision: input.decision },
    );
    res.json({ ok: true });
  }),
);

router.get(
  '/settings',
  asyncRoute(async (req, res) => {
    const rows = await listSettings();
    res.json({
      settings: Object.fromEntries(
        rows.map((r) => [
          r.setting_key,
          Number.isFinite(Number(r.setting_value)) && r.setting_value.trim() !== ''
            ? Number(r.setting_value)
            : r.setting_value,
        ]),
      ),
      updatedAt: rows[0]?.updated_at || null,
    });
  }),
);
router.put(
  '/settings',
  adminMutationLimiter,
  requireSuperAdmin,
  asyncRoute(async (req, res) => {
    const schema = z
      .object({
        office_name: z.string().trim().min(2).max(120).optional(),
        office_latitude: z.number().min(-90).max(90).optional(),
        office_longitude: z.number().min(-180).max(180).optional(),
        geofence_meters: z.number().int().min(20).max(1000).optional(),
        wfh_monthly_cap: z.number().int().min(1).max(15).optional(),
        gps_max_accuracy_meters: z.number().int().min(20).max(250).optional(),
        late_threshold: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        fixed_lunch_minutes: z.number().int().min(0).max(180).optional(),
        leave_casual_sl_entitlement: z.number().int().min(0).max(30).optional(),
        leave_earned_entitlement: z.number().int().min(0).max(30).optional(),
        leave_floating_entitlement: z.number().int().min(0).max(15).optional(),
        attendance_starts_on: dateSchema.optional(),
      })
      .refine((x) => Object.keys(x).length > 0, 'Change at least one setting.');
    const input = validate(schema, req.body);
    await saveSettings(input, req.user.id);
    await audit({
      actorId: req.user.id,
      action: 'SYSTEM_SETTINGS_UPDATED',
      entityType: 'system_settings',
      details: { fields: Object.keys(input) },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

router.get(
  '/leave-report',
  asyncRoute(async (req, res) => {
    const from = String(req.query.from || `${indiaDate().slice(0, 4)}-01-01`);
    const to = String(req.query.to || indiaDate());
    if (!dateSchema.safeParse(from).success || !dateSchema.safeParse(to).success || from > to)
      throw Object.assign(new Error('Choose a valid leave-report date range.'), { status: 400 });
    const rows = await listLeaveBetween(from, to);
    const summary = {
      requested: rows.length,
      approved: rows.filter((r) => r.status === 'APPROVED').length,
      pending: rows.filter((r) => r.status === 'PENDING').length,
      rejected: rows.filter((r) => r.status === 'REJECTED').length,
      approvedDays: rows
        .filter((r) => r.status === 'APPROVED')
        .reduce((sum, r) => sum + Number(r.days || 0), 0),
    };
    res.json({ from, to, summary, requests: rows });
  }),
);

// Leave balances (as of today) plus attendance counts for [from, to], per employee.
// Everything is fetched in a handful of grouped queries and computed with the pure policy functions.
async function leaveAttendanceSummary(
  filters: { from?: unknown; to?: unknown; includeInactive?: unknown },
  employeeId: string | null,
) {
  const today = indiaDate();
  const from = String(filters.from || `${today.slice(0, 4)}-01-01`);
  const requestedTo = String(filters.to || today);
  if (!dateSchema.safeParse(from).success || !dateSchema.safeParse(requestedTo).success)
    throw Object.assign(new Error('Choose a valid date range.'), { status: 400 });
  const to = requestedTo > today ? today : requestedTo;
  if (
    from > to ||
    (new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86400000 >
      366
  )
    throw Object.assign(new Error('Choose a valid date range of no more than one year.'), {
      status: 400,
    });
  const includeInactive = ['1', 'true'].includes(String(filters.includeInactive));
  const year = today.slice(0, 4);
  const settings = Object.fromEntries(
    (await listSettings()).map((r) => [r.setting_key, r.setting_value]),
  );
  const setting = (key: string) => {
    const value = Number(settings[key]);
    return settings[key] !== undefined && Number.isFinite(value) ? value : undefined;
  };
  const carryFromYear = Number.isInteger(setting('leave_el_carry_from_year'))
    ? Number(setting('leave_el_carry_from_year'))
    : POLICY.elCarryFromYear;
  // 0 or an unset value means no ceiling, which is how this behaved before migration 018.
  const maxCarryForward = Number.isFinite(setting('leave_el_max_carry_forward'))
    ? Number(setting('leave_el_max_carry_forward'))
    : 0;
  const carryFrom = `${carryFromYear}-01-01`;
  const { people, yearUsage, earnedUsage, casualUsage, encashments, records, leaves, holidayRows } =
    await getLeaveSummaryData({ from, to, year, carryFrom, employeeId, includeInactive });
  const group = (rows: any[]) => {
    const groups = new Map<string, any[]>();
    for (const row of rows) {
      const bucket = groups.get(row.employee_id);
      if (bucket) bucket.push(row);
      else groups.set(row.employee_id, [row]);
    }
    return groups;
  };
  const yearUsageBy = group(yearUsage);
  const earnedBy = group(earnedUsage);
  const casualBy = group(casualUsage);
  const encashmentsBy = group(encashments);
  const recordsBy = group(records);
  const leavesBy = group(leaves);
  const holidays = new Set<string>(holidayRows.map((r) => r.date));
  const days = (rows: any[] | undefined, status: string) =>
    Number(rows?.find((r) => r.status === status)?.days || 0);
  const rows = people.map((person) => {
    const isIntern = worksAsIntern(person);
    const usage: Record<string, number> = {};
    for (const r of yearUsageBy.get(person.id) ?? [])
      usage[`${r.leave_type}:${r.status}`] = Number(r.days);
    const balances = leaveBalanceSummary({
      asOfDate: today,
      isIntern,
      joinedOn: person.joined_on,
      probationEndDate: person.probation_end_date,
      employmentStatus: person.status,
      lastWorkingDate: person.last_working_date,
      casualSlEntitlement: setting('leave_casual_sl_entitlement'),
      earnedEntitlement: setting('leave_earned_entitlement'),
      floatingEntitlement: setting('leave_floating_entitlement'),
      carryFromYear,
      maxCarryForward,
      openingBalance: Number(person.el_opening_balance || 0),
      yearUsage: usage,
      casualSinceJoining: {
        used: days(casualBy.get(person.id), 'APPROVED'),
        pending: days(casualBy.get(person.id), 'PENDING'),
      },
      earnedUsed: days(earnedBy.get(person.id), 'APPROVED'),
      earnedPending: days(earnedBy.get(person.id), 'PENDING'),
      encashed: days(encashmentsBy.get(person.id), 'APPROVED'),
      encashmentPending: days(encashmentsBy.get(person.id), 'PENDING'),
    });
    const { opening, accrued, used, encashed, pending, remaining, reviewRequired } =
      balances.earned;
    return {
      employeeId: person.id,
      employeeCode: person.employee_code,
      fullName: person.full_name,
      department: person.department,
      userType: person.user_type,
      status: person.status,
      earned: { opening, accrued, used, encashed, pending, remaining, reviewRequired },
      casualSick: balances.casualSick,
      floating: balances.floating,
      learning: balances.learning,
      attendance: summarizeAttendance({
        from,
        to,
        today,
        joinedOn: countedFrom(person.attendance_from, settings.attendance_starts_on),
        lastWorkingDate: person.status === 'INACTIVE' ? person.last_working_date : null,
        holidays,
        records: (recordsBy.get(person.id) ?? []).map((r) => ({
          date: r.date,
          checkInAt: r.check_in_at,
          checkOutAt: r.check_out_at,
          status: r.status,
          checkInMethod: r.check_in_method,
          lateReview: r.late_review,
        })),
        leaves: (leavesBy.get(person.id) ?? []).map((r) => ({
          startDate: r.start_date,
          endDate: r.end_date,
          halfDay: r.half_day,
        })),
        lunchMinutes: setting('fixed_lunch_minutes'),
      }),
    };
  });
  return { from, to, carryFromYear, rows };
}

router.get(
  '/leave-attendance-summary',
  asyncRoute(async (req, res) => {
    const { from, to, carryFromYear, rows } = await leaveAttendanceSummary(req.query, null);
    res.json({ from, to, carryFromYear, rows });
  }),
);
router.get(
  '/leave-attendance-summary/:employeeId',
  asyncRoute(async (req, res) => {
    const { from, to, carryFromYear, rows } = await leaveAttendanceSummary(
      req.query,
      req.params.employeeId,
    );
    if (!rows[0]) throw Object.assign(new Error('Employee not found.'), { status: 404 });
    res.json({ from, to, carryFromYear, row: rows[0] });
  }),
);
router.put(
  '/employees/:employeeId/el-opening-balance',
  adminMutationLimiter,
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({ days: z.number().min(0).max(365).multipleOf(0.5) }),
      req.body,
    );
    const before = await updateEmployee(
      req.params.employeeId,
      { el_opening_balance: input.days },
      (target) => {
        if (!target) throw Object.assign(new Error('Employee not found.'), { status: 404 });
        if (
          (target.role === 'SUPER_ADMIN' || target.user_type === 'SUPER_ADMIN') &&
          !isSuperAdmin(req.user)
        )
          throw Object.assign(
            new Error('Only a Super Administrator can modify another Super Administrator account.'),
            { status: 403 },
          );
        if (target.id === req.user.id && !isSuperAdmin(req.user))
          throw Object.assign(
            new Error('You cannot change your own leave balance. Ask a Super Administrator.'),
            { status: 403 },
          );
      },
    );
    const previous = Number(before.el_opening_balance || 0);
    await audit({
      actorId: req.user.id,
      action: 'EL_OPENING_BALANCE_UPDATED',
      entityType: 'employee',
      entityId: req.params.employeeId,
      details: { previous, days: input.days },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);
router.get(
  '/reports.csv',
  asyncRoute(async (req, res) => {
    const from = String(req.query.from || `${indiaDate().slice(0, 7)}-01`);
    const to = String(req.query.to || indiaDate());
    if (!dateSchema.safeParse(from).success || !dateSchema.safeParse(to).success || from > to)
      throw Object.assign(new Error('Choose a valid date range.'), { status: 400 });
    const rows = await effectiveAttendance(from, to);
    const lunch = Number((await getSetting('fixed_lunch_minutes')) || POLICY.fixedLunchMinutes);
    const columns = [
      'employee_code',
      'full_name',
      'user_type',
      'date',
      'check_in_utc',
      'check_out_utc',
      'status',
      'check_in_method',
      'check_out_method',
      'work_minutes_after_fixed_lunch',
      'check_in_distance_m',
      'check_in_accuracy_m',
    ];
    const safe = (value) => {
      let text = String(value ?? '');
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replaceAll('"', '""')}"`;
    };
    const lines = [
      columns.map(safe).join(','),
      ...rows.map((r) =>
        [
          r.employee_code,
          r.full_name,
          r.user_type,
          r.attendance_date,
          r.check_in_at,
          r.check_out_at,
          r.status,
          r.check_in_method,
          r.check_out_method,
          r.check_in_at && r.check_out_at
            ? netWorkedMinutes(r.check_in_at, r.check_out_at, lunch)
            : null,
          r.check_in_distance_m,
          r.check_in_accuracy_m,
        ]
          .map(safe)
          .join(','),
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${company.key}-attendance-${from}-${to}.csv"`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(`\uFEFF${lines.join('\r\n')}`);
  }),
);

// The overview polls this and reloads only when the answer differs from last time.
router.get(
  '/latest-change',
  asyncRoute(async (req, res) => {
    res.json({ change: await latestChange() });
  }),
);

router.get(
  '/recent-activity',
  asyncRoute(async (req, res) => {
    const rows = await listAudit({ limit: 10 });
    res.json({
      logs: rows.map(({ details_json: _details, ip_address: _ip, ...row }: any) => row),
    });
  }),
);

router.get(
  '/audit',
  requireSuperAdmin,
  asyncRoute(async (req, res) => {
    const before = String(req.query.before || '');
    const rows = await listAudit({ limit: 150, before });
    res.json({
      logs: rows.map((row) => ({
        ...row,
        details:
          typeof row.details_json === 'string' ? JSON.parse(row.details_json) : row.details_json,
      })),
    });
  }),
);

router.get(
  '/temporary-exits',
  asyncRoute(async (req, res) => {
    const date = String(req.query.date || indiaDate());
    if (!dateSchema.safeParse(date).success)
      throw Object.assign(new Error('Choose a valid date.'), { status: 400 });
    const rows = await listExitsOn(date);
    res.json({ exits: rows });
  }),
);

export default router;
