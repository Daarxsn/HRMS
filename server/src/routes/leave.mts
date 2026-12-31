import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  type Ctx,
  createEncashment,
  createLeaveRequest,
  getBalanceData,
  getEncashment,
  getFixedHolidaysBetween,
  getJoinedOn,
  getLeaveSettings,
  getPlannerBookings,
  isOwnAttachment,
  learningQuarterUsed,
  listAllEncashments,
  listCovering,
  listCoverOptions,
  listEncashments,
  listLeaveRequests,
  pendingEncashmentDays,
  reviewEncashment,
  withdrawLeaveRequest,
} from '../store/leave-store.mts';
import { audit, requireAuth, notify, notifyAdmins, requirePeople, isAdmin } from '../security.mts';
import { asyncRoute, dateSchema, idSchema, validate } from '../validate.mts';
import {
  calculateTenureMonths,
  indiaDate,
  leaveBalanceSummary,
  POLICY,
  workingDaysInclusive,
} from '../policy.mts';
import { listHolidaysForYear } from '../store/workplace-store.mts';
import { planBreaks, type PlannerBalance } from '../leave-planner.mts';
import { assertNotOwnRequest, worksAsIntern } from '../people.mts';
import { htmlEscape } from '../mailer.mts';
import { enqueueHrNotificationEmail } from '../email-outbox.mts';
import { dispatchWorkflowRequestEmails, dispatchWorkflowStatusEmail } from '../email-routing.mts';
import { company } from '../company.mts';

const router = Router();
router.use(requireAuth, (req, res, next) => {
  if (req.path.startsWith('/admin/')) return next();
  return requirePeople(req, res, next);
});
const leaveMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `user:${req.user.id}`,
});

async function emailLeaveRequestToAdmin(request) {
  const attachmentNote = request.attachmentId
    ? 'Supporting document attached in request record'
    : 'No supporting document attached';
  try {
    const delivery = await dispatchWorkflowRequestEmails({
      requestId: request.id,
      requestType: 'leave',
      employeeId: request.employeeId,
      title: 'Leave Request',
      summaryDetails: [
        { label: 'Leave Type', value: request.leaveType },
        { label: 'Dates', value: `${request.startDate} → ${request.endDate}` },
        { label: 'Working Days', value: `${request.days} day(s)` },
        ...(request.coverName ? [{ label: 'Covered by', value: request.coverName }] : []),
      ],
      reason: request.reason,
      attachmentNote,
      portalRoute: '/leave',
    });
    return {
      configured: true,
      sent: 0,
      queued: Boolean(delivery.managerEmail?.queued || delivery.confirmationEmail?.queued),
      status: delivery.managerEmail?.status || 'QUEUED',
      outboxId: delivery.managerEmail?.id || delivery.confirmationEmail?.id || null,
      recipients:
        (delivery.managerEmail?.recipientCount || 0) +
        (delivery.confirmationEmail?.recipientCount || 0),
    };
  } catch (error) {
    console.error(
      JSON.stringify({
        type: 'leave_request_email_enqueue_failed',
        request_id: request.id,
        error: String(error?.message || error),
      }),
    );
    return {
      configured: false,
      sent: 0,
      queued: false,
      status: 'ENQUEUE_FAILED',
      outboxId: null,
      recipients: 0,
    };
  }
}

export async function getLeaveBalances(employee, ctx: Ctx = null, requestedYear = null) {
  const today = indiaDate();
  const currentYear = Number(today.slice(0, 4));
  // The year-scoped pools (casual/sick/floating/learning) must be measured against the year the
  // leave actually falls in. Measuring them against today's year let a request dated next year
  // be checked against this year's usage, and stay invisible to the next such check, so the same
  // pool could be spent twice. Accrual itself stays measured at today, so a future-dated request
  // cannot draw on entitlement that has not accrued yet. Earned Leave is unaffected: it carries
  // forward and is already summed across years from carryFromDate.
  const parsedYear = Number(requestedYear);
  const year = Number.isInteger(parsedYear) && parsedYear > 1970 ? parsedYear : currentYear;
  const policy = await getLeaveSettings(ctx);
  const carryFromYear = Number.isInteger(policy.leave_el_carry_from_year)
    ? policy.leave_el_carry_from_year
    : POLICY.elCarryFromYear;
  // 0 or an unset value means no ceiling, which is how this behaved before migration 018.
  const maxCarryForward = Number.isFinite(policy.leave_el_max_carry_forward)
    ? policy.leave_el_max_carry_forward
    : 0;
  const carryFromDate = `${carryFromYear}-01-01`;
  const data = await getBalanceData(employee, year, carryFromDate, ctx);
  const { requests, earnedRows, casualRows, encashmentRows } = data;
  const userRows = data.user ? [data.user] : [];
  const yearUsage: Record<string, number> = {};
  for (const row of requests as any[])
    yearUsage[`${row.leave_type}:${row.status}`] = Number(row.days);
  const sumByStatus = (rows: any[], status: string) =>
    Number(rows.find((row) => row.status === status)?.days || 0);
  const isIntern = worksAsIntern(userRows[0]);
  // A NULL probation end date means no probation end date was configured, not
  // that the employee is permanently ineligible for earned leave. In that case
  // accrue from the employee's join date using the same completed-month rule.
  // A NULL probation end date uses joining date as the accrual reference.
  const baseCasualEntitlement = Number.isFinite(policy.leave_casual_sl_entitlement)
    ? policy.leave_casual_sl_entitlement
    : 8;
  const earnedEntitlement = isIntern
    ? 0
    : Number.isFinite(policy.leave_earned_entitlement)
      ? policy.leave_earned_entitlement
      : 15;
  const floatingEntitlement = Number.isFinite(policy.leave_floating_entitlement)
    ? policy.leave_floating_entitlement
    : 4;
  const summary = leaveBalanceSummary({
    asOfDate: today,
    isIntern,
    joinedOn: userRows[0]?.joined_on,
    probationEndDate: userRows[0]?.probation_end_date,
    employmentStatus: userRows[0]?.status,
    lastWorkingDate: userRows[0]?.last_working_date,
    casualSlEntitlement: baseCasualEntitlement,
    earnedEntitlement,
    floatingEntitlement,
    carryFromYear,
    maxCarryForward,
    openingBalance: Number(userRows[0]?.el_opening_balance || 0),
    yearUsage,
    casualSinceJoining: {
      used: sumByStatus(casualRows as any[], 'APPROVED'),
      pending: sumByStatus(casualRows as any[], 'PENDING'),
    },
    earnedUsed: sumByStatus(earnedRows as any[], 'APPROVED'),
    earnedPending: sumByStatus(earnedRows as any[], 'PENDING'),
    encashed: sumByStatus(encashmentRows as any[], 'APPROVED'),
    encashmentPending: sumByStatus(encashmentRows as any[], 'PENDING'),
  });
  const { earned, casualSick, floating, learning } = summary;
  const casualNote = isIntern
    ? 'Intern leave accrues at 1 day per month worked (up to 12 days/year) and carries on into the next year.'
    : 'Casual and sick leave share one 8-day annual balance.';
  const earnedNote = earned.reviewRequired
    ? 'HR review required: this employee is inactive but has no recorded last working date. The displayed accrual is provisional.'
    : isIntern
      ? 'Interns are not eligible for Earned Leave accrual.'
      : `Accrues 1 day/month after probation, up to ${earnedEntitlement} days/year. Unused days carry forward.`;
  // Earned entry: accrued includes the opening balance, used includes encashed days.
  const pool = (type: string, label: string, p: typeof casualSick, note: string | null) => ({
    type,
    label,
    entitlement: p.entitlement,
    accrued: p.entitlement,
    used: p.used,
    pending: p.pending,
    remaining: p.remaining,
    reviewRequired: false,
    note,
  });
  return [
    pool('CASUAL', 'Casual leave', casualSick, casualNote),
    pool('SICK', 'Sick leave', casualSick, casualNote),
    {
      type: 'EARNED',
      label: 'Earned leave',
      entitlement: earned.entitlement,
      accrued: earned.opening + earned.accrued,
      used: earned.used + earned.encashed,
      pending: earned.pending,
      remaining: earned.remaining,
      reviewRequired: earned.reviewRequired,
      note: earnedNote,
    },
    pool('FLOATING', 'Floating leave', floating, null),
    pool(
      'LEARNING',
      'Learning time off',
      learning,
      'Up to 2 days per calendar quarter for professional development, courses, or certifications.',
    ),
  ];
}

router.get(
  '/balances',
  asyncRoute(async (req, res) => {
    // Next year too, for leave asked for before the year has begun.
    const thisYear = Number(indiaDate().slice(0, 4));
    const year = req.query.year === undefined ? thisYear : Number(req.query.year);
    if (year !== thisYear && year !== thisYear + 1)
      throw Object.assign(new Error('Balances are kept for this year and the next.'), {
        status: 400,
      });
    res.json({ balances: await getLeaveBalances(req.user.id, null, year) });
  }),
);
router.get(
  '/',
  asyncRoute(async (req, res) => {
    const [requests, covering] = await Promise.all([
      listLeaveRequests(req.user.id),
      listCovering(req.user.id, indiaDate()),
    ]);
    res.json({ requests, covering });
  }),
);
router.get(
  '/cover-options',
  asyncRoute(async (req, res) => res.json({ people: await listCoverOptions(req.user.id) })),
);

/** Ideas for the longest breaks over the next year. Suggests only; nothing is requested or saved. */
router.get(
  '/planner',
  asyncRoute(async (req, res) => {
    const day = (offset: number) =>
      new Date(Date.parse(`${indiaDate()}T12:00:00Z`) + offset * 86400000)
        .toISOString()
        .slice(0, 10);
    const from = day(1);
    const to = day(365);
    const years = [...new Set([from, to].map((date) => Number(date.slice(0, 4))))];
    const [calendars, bookings, balances] = await Promise.all([
      Promise.all(years.map(listHolidaysForYear)),
      getPlannerBookings(req.user.id, from),
      Promise.all(years.map((year) => getLeaveBalances(req.user.id, null, year))),
    ]);
    const taken = new Map<string, string>();
    const blocked = new Set(bookings.otherDays);
    for (const leave of bookings.leaves)
      for (
        let date = leave.start;
        date <= leave.end;
        date = new Date(Date.parse(`${date}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)
      )
        if (leave.halfDay) blocked.add(date);
        else taken.set(date, leave.type);
    const left = (rows: any[], type: string) => {
      const row = rows.find((r) => r.type === type);
      return row && !row.reviewRequired ? Number(row.remaining) : 0;
    };
    const plan = planBreaks({
      from,
      to,
      holidays: calendars.flat().map((h: any) => ({
        date: String(h.date),
        name: String(h.name),
        kind: String(h.kind),
      })),
      taken,
      blocked,
      balances: new Map<number, PlannerBalance>(
        years.map((year, i) => [
          year,
          {
            casual: left(balances[i], 'CASUAL'),
            earned: left(balances[i], 'EARNED'),
            floating: left(balances[i], 'FLOATING'),
          },
        ]),
      ),
    });
    res.json({
      from,
      to,
      ...plan,
      // Years HR has not filled in yet: only the national days can be counted there.
      yearsWithoutHolidays: years.filter((_, i) => !calendars[i].length),
    });
  }),
);

router.post(
  '/',
  leaveMutationLimiter,
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({
        type: z.enum(['CASUAL', 'SICK', 'EARNED', 'FLOATING', 'LEARNING']),
        startDate: dateSchema,
        endDate: dateSchema,
        reason: z.string().trim().min(8).max(1000),
        attachmentId: z.string().uuid().optional(),
        halfDay: z.enum(['FIRST', 'SECOND']).optional(),
        coverId: idSchema.optional(),
        // Has to fit in the notification its reader gets, with the name and dates.
        handoverNote: z.string().trim().max(700).optional(),
      }),
      req.body,
    );
    if (input.handoverNote && !input.coverId)
      throw Object.assign(new Error('Choose who covers for you, so someone gets your note.'), {
        status: 400,
      });
    if (input.halfDay && !['CASUAL', 'SICK', 'EARNED'].includes(input.type))
      throw Object.assign(
        new Error('Half-day leave is available for casual, sick and earned leave only.'),
        { status: 400 },
      );
    if (input.halfDay && input.startDate !== input.endDate)
      throw Object.assign(new Error('A half-day leave request must be for a single day.'), {
        status: 400,
      });
    if (input.startDate > input.endDate)
      throw Object.assign(new Error('End date must be the same as or after the start date.'), {
        status: 400,
      });
    if (input.startDate.slice(0, 4) !== input.endDate.slice(0, 4))
      throw Object.assign(new Error('Submit separate leave requests for each calendar year.'), {
        status: 400,
      });
    if (input.startDate < indiaDate())
      throw Object.assign(
        new Error(
          'Leave requests cannot start in the past. Use attendance correction for a missed record.',
        ),
        { status: 400 },
      );
    const holidaySet = new Set(await getFixedHolidaysBetween(input.startDate, input.endDate));
    const holidayYear = Number(input.startDate.slice(0, 4));
    for (const [month, day] of [
      [1, 26],
      [8, 15],
      [10, 2],
    ])
      holidaySet.add(
        `${holidayYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      );
    const workingDays = workingDaysInclusive(input.startDate, input.endDate, holidaySet);
    if (workingDays < 1)
      throw Object.assign(new Error('The selected dates do not include a scheduled workday.'), {
        status: 400,
      });
    const days = input.halfDay ? 0.5 : workingDays;
    const calendarDays =
      Math.round(
        (new Date(`${input.endDate}T12:00:00Z`).getTime() -
          new Date(`${input.startDate}T12:00:00Z`).getTime()) /
          86400000,
      ) + 1;
    if (input.type === 'SICK' && calendarDays >= 3 && !input.attachmentId)
      throw Object.assign(
        new Error('A doctor’s note is required for sick leave of three or more consecutive days.'),
        { status: 400 },
      );
    if (input.attachmentId) {
      const owned = await isOwnAttachment(input.attachmentId, req.user.id);
      if (!owned)
        throw Object.assign(new Error('That attachment is not available for your account.'), {
          status: 403,
        });
    }
    const cover = input.coverId
      ? (await listCoverOptions(req.user.id)).find((person) => person.id === input.coverId)
      : null;
    if (input.coverId && !cover)
      throw Object.assign(new Error('Choose an active colleague to cover for you.'), {
        status: 400,
      });
    const id = crypto.randomUUID();
    await createLeaveRequest(
      {
        id,
        employee: req.user.id,
        type: input.type,
        start: input.startDate,
        end: input.endDate,
        days,
        halfDay: input.halfDay || null,
        reason: input.reason,
        attachment: input.attachmentId || null,
        cover: cover?.id ?? null,
        handoverNote: input.handoverNote || null,
      },
      async (ctx) => {
        if (input.type === 'EARNED' && worksAsIntern(req.user)) {
          throw Object.assign(new Error('Interns are not eligible for Earned Leave.'), {
            status: 400,
          });
        }
        if (input.type === 'LEARNING') {
          const usedQuarterDays = await learningQuarterUsed(req.user.id, input.startDate, ctx);
          if (usedQuarterDays + days > 2) {
            throw Object.assign(
              new Error(
                `Learning Time Off is capped at 2 days per calendar quarter. You have already used or requested ${usedQuarterDays} day(s) this quarter.`,
              ),
              { status: 400 },
            );
          }
        } else {
          const balances = await getLeaveBalances(
            req.user.id,
            ctx,
            Number(input.startDate.slice(0, 4)),
          );
          const balanceType =
            input.type === 'CASUAL' || input.type === 'SICK' ? 'CASUAL' : input.type;
          const balance = balances.find((item) => item.type === balanceType);
          const balanceLabel = input.type === 'SICK' ? 'Sick leave' : balance?.label || 'leave';
          if (input.type === 'EARNED' && balance?.reviewRequired)
            throw Object.assign(
              new Error(
                'Earned-leave accrual needs HR review because this employee is inactive and no last working date is recorded.',
              ),
              { status: 409 },
            );
          if (!balance || days > balance.remaining)
            throw Object.assign(
              new Error(
                `This request exceeds your available ${balanceLabel} balance (${balance?.remaining || 0} day(s)).`,
              ),
              { status: 400 },
            );
        }
      },
    );
    await audit({
      actorId: req.user.id,
      action: 'LEAVE_REQUESTED',
      entityType: 'leave_request',
      entityId: id,
      details: {
        type: input.type,
        from: input.startDate,
        to: input.endDate,
        days,
        halfDay: input.halfDay || null,
        ...(cover ? { coverId: cover.id } : {}),
      },
      ipAddress: req.ip,
    });
    await notifyAdmins(
      'Leave request needs review',
      `${req.user.full_name} requested ${days} day(s) of ${input.type.toLowerCase()} leave.`,
      'REQUEST',
      { type: 'leave', id },
    );
    const emailDelivery = await emailLeaveRequestToAdmin({
      id,
      employeeId: req.user.id,
      employeeName: req.user.full_name,
      employeeCode: req.user.employee_code,
      employeeEmail: req.user.email,
      leaveType: input.type,
      startDate: input.startDate,
      endDate: input.endDate,
      days,
      reason: input.reason,
      attachmentId: input.attachmentId || null,
      coverName: cover?.full_name ?? null,
    });
    res.status(201).json({ ok: true, id, days, emailDelivery });
  }),
);

router.delete(
  '/:id',
  leaveMutationLimiter,
  asyncRoute(async (req, res) => {
    if (!(await withdrawLeaveRequest(req.params.id, req.user.id)))
      throw Object.assign(new Error('Only pending requests can be withdrawn.'), { status: 409 });
    await audit({
      actorId: req.user.id,
      action: 'LEAVE_REQUEST_CANCELLED',
      entityType: 'leave_request',
      entityId: req.params.id,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

// ==========================================
// Phase 7: Earned Leave Encashment
// ==========================================
router.get(
  '/encashment/eligibility',
  asyncRoute(async (req, res) => {
    const tenureMonths = calculateTenureMonths(await getJoinedOn(req.user.id));
    const balances = await getLeaveBalances(req.user.id);
    const earned = balances.find((b) => b.type === 'EARNED');
    const pendingDays = await pendingEncashmentDays(req.user.id);
    // The EARNED balance already nets out pending encashments, so what is left is encashable.
    const maxEncashableDays = Math.max(0, Math.floor(earned?.remaining || 0));
    const earnedBalance = (earned?.remaining || 0) + pendingDays;
    const isEligible = tenureMonths >= 12 && maxEncashableDays >= 1;
    res.json({
      isEligible,
      tenureMonths,
      earnedBalance,
      pendingDays,
      maxEncashableDays,
      minimumTenureMonths: 12,
    });
  }),
);

router.post(
  '/encashment',
  leaveMutationLimiter,
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({
        days: z.number().int().min(1).max(30),
        reason: z.string().trim().max(1000).optional(),
      }),
      req.body,
    );

    const tenureMonths = calculateTenureMonths(await getJoinedOn(req.user.id));
    if (tenureMonths < 12) {
      throw Object.assign(
        new Error(
          `Leave encashment requires a minimum of 12 months continuous service at ${company.name}.`,
        ),
        { status: 400 },
      );
    }

    const id = crypto.randomUUID();
    await createEncashment(
      { id, employee: req.user.id, days: input.days, reason: input.reason || null },
      async (ctx) => {
        const balances = await getLeaveBalances(req.user.id, ctx);
        const earned = balances.find((b) => b.type === 'EARNED');
        // The EARNED balance already nets out pending encashments.
        const available = Math.max(0, Math.floor(earned?.remaining || 0));
        if (input.days > available) {
          throw Object.assign(
            new Error(
              `Requested encashment of ${input.days} day(s) exceeds your available Earned Leave balance (${available} day(s) encashable).`,
            ),
            { status: 400 },
          );
        }
      },
    );

    await audit({
      actorId: req.user.id,
      action: 'LEAVE_ENCASHMENT_REQUESTED',
      entityType: 'leave_encashment',
      entityId: id,
      details: { days: input.days, reason: input.reason },
      ipAddress: req.ip,
    });
    await notifyAdmins(
      'Leave encashment request',
      `${req.user.full_name} submitted an encashment request for ${input.days} day(s) of Earned Leave.`,
      'REQUEST',
      { type: 'encashment', id },
    );

    try {
      await dispatchWorkflowRequestEmails({
        requestId: id,
        requestType: 'encashment',
        employeeId: req.user.id,
        title: 'Earned Leave Encashment',
        summaryDetails: [
          { label: 'Encashment Days', value: `${input.days} EL day(s)` },
          { label: 'Accrual Category', value: 'Earned Leave (EL)' },
        ],
        reason: input.reason || null,
        portalRoute: '/leave',
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          type: 'encashment_email_enqueue_failed',
          request_id: id,
          error: String((err as any)?.message || err),
        }),
      );
    }

    res.status(201).json({ ok: true, id, days: input.days });
  }),
);

router.get(
  '/encashments',
  asyncRoute(async (req, res) => {
    const rows = await listEncashments(req.user.id);
    res.json({ encashments: rows });
  }),
);

router.get(
  '/admin/encashments',
  asyncRoute(async (req, res) => {
    if (!isAdmin(req.user)) {
      throw Object.assign(new Error('Administrator access is required.'), { status: 403 });
    }
    const rows = await listAllEncashments();
    res.json({ encashments: rows });
  }),
);

router.post(
  '/admin/encashments/:id/review',
  asyncRoute(async (req, res) => {
    if (!isAdmin(req.user)) {
      throw Object.assign(new Error('Administrator access is required.'), { status: 403 });
    }
    const input = validate(
      z.object({
        status: z.enum(['APPROVED', 'REJECTED']),
        rejection_reason: z.string().trim().max(1000).optional(),
      }),
      req.body,
    );

    const encashment = await getEncashment(req.params.id);
    if (!encashment)
      throw Object.assign(new Error('Encashment request not found.'), { status: 404 });
    assertNotOwnRequest(encashment.employee_id, req.user.id);
    if (encashment.status !== 'PENDING')
      throw Object.assign(new Error('Only pending encashments can be reviewed.'), { status: 409 });

    // No leave_requests row is created: the Earned Leave balance subtracts approved
    // encashments directly, and a fake leave row would block that day's check-in.
    // The PENDING check above is a read; this re-checks it atomically, so two reviewers cannot both
    // act and the employee cannot receive two contradictory emails.
    if (
      !(await reviewEncashment(
        req.params.id,
        input.status,
        req.user.id,
        input.rejection_reason || null,
      ))
    )
      throw Object.assign(new Error('Only pending encashments can be reviewed.'), { status: 409 });

    await audit({
      actorId: req.user.id,
      action: `LEAVE_ENCASHMENT_${input.status}`,
      entityType: 'leave_encashment',
      entityId: req.params.id,
      details: { status: input.status, reason: input.rejection_reason },
      ipAddress: req.ip,
    });
    await notify(
      encashment.employee_id,
      `Leave encashment ${input.status.toLowerCase()}`,
      `Your request to encash ${encashment.days} day(s) of Earned Leave was ${input.status.toLowerCase()}.`,
      'UPDATE',
      { type: 'encashment', id: req.params.id },
    );

    try {
      await dispatchWorkflowStatusEmail({
        requestId: req.params.id,
        requestType: 'encashment',
        employeeId: encashment.employee_id,
        title: 'Earned Leave Encashment',
        decision: input.status,
        summaryDetails: [{ label: 'Encashment Days', value: `${encashment.days} EL day(s)` }],
        reviewerNote: input.rejection_reason || null,
        reviewerName: req.user.full_name,
        portalRoute: '/leave',
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          type: 'encashment_status_email_failed',
          request_id: req.params.id,
          error: String((err as any)?.message || err),
        }),
      );
    }

    res.json({ ok: true });
  }),
);

export default router;
