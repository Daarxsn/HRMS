import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import crypto from 'node:crypto';
import { z } from 'zod';
import { query, transaction } from '../db.mts';
import { audit, requireAuth, notify, notifyAdmins, requirePeople, isAdmin } from '../security.mts';
import { asyncRoute, dateSchema, validate } from '../validate.mts';
import {
  calculateTenureMonths,
  indiaDate,
  leaveBalanceSummary,
  POLICY,
  workingDaysInclusive,
} from '../policy.mts';
import { htmlEscape } from '../mailer.mts';
import { enqueueHrNotificationEmail } from '../email-outbox.mts';
import { dispatchWorkflowRequestEmails, dispatchWorkflowStatusEmail } from '../email-routing.mts';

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

async function getLeaveBalances(employee, connection = null, requestedYear = null) {
  const execute = async (sql: string, values: any = {}): Promise<any> =>
    connection ? (await connection.execute(sql, values))[0] : query(sql, values);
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
  const policyRows = await execute(
    `SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('leave_casual_sl_entitlement','leave_earned_entitlement','leave_floating_entitlement','leave_el_carry_from_year','leave_el_max_carry_forward')`,
  );
  const policy = Object.fromEntries(
    (policyRows as any[]).map((row) => [row.setting_key, Number(row.setting_value)]),
  );
  const carryFromYear = Number.isInteger(policy.leave_el_carry_from_year)
    ? policy.leave_el_carry_from_year
    : POLICY.elCarryFromYear;
  // 0 or an unset value means no ceiling, which is how this behaved before migration 018.
  const maxCarryForward = Number.isFinite(policy.leave_el_max_carry_forward)
    ? policy.leave_el_max_carry_forward
    : 0;
  const carryFromDate = `${carryFromYear}-01-01`;
  const [requests, earnedRows, encashmentRows, userRows] = await Promise.all([
    execute(
      `SELECT leave_type, status, SUM(days) AS days FROM leave_requests WHERE employee_id=:employee AND YEAR(start_date)=:year GROUP BY leave_type, status`,
      { employee, year },
    ),
    // Earned Leave carries forward, so used/pending span every year from the carry-forward start.
    execute(
      `SELECT status, SUM(days) AS days FROM leave_requests WHERE employee_id=:employee AND leave_type='EARNED' AND status IN ('APPROVED','PENDING') AND start_date>=:carryFrom GROUP BY status`,
      { employee, carryFrom: carryFromDate },
    ),
    execute(
      `SELECT status, SUM(days) AS days FROM leave_encashments WHERE employee_id=:employee AND status IN ('APPROVED','PENDING') AND created_at>=:carryFrom GROUP BY status`,
      { employee, carryFrom: carryFromDate },
    ),
    execute(
      `SELECT joined_on, probation_end_date, status, role, user_type, el_opening_balance,
    (SELECT DATE_FORMAT(MAX(s.last_working_date),'%Y-%m-%d') FROM separation_cases s WHERE s.employee_id=employees.id AND s.status IN ('OPEN','IN_PROGRESS','COMPLETED')) AS last_working_date
    FROM employees WHERE id=:employee`,
      { employee },
    ),
  ]);
  const yearUsage: Record<string, number> = {};
  for (const row of requests as any[])
    yearUsage[`${row.leave_type}:${row.status}`] = Number(row.days);
  const sumByStatus = (rows: any[], status: string) =>
    Number(rows.find((row) => row.status === status)?.days || 0);
  const isIntern = userRows[0]?.user_type === 'INTERN' || userRows[0]?.role === 'INTERN';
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
    earnedUsed: sumByStatus(earnedRows as any[], 'APPROVED'),
    earnedPending: sumByStatus(earnedRows as any[], 'PENDING'),
    encashed: sumByStatus(encashmentRows as any[], 'APPROVED'),
    encashmentPending: sumByStatus(encashmentRows as any[], 'PENDING'),
  });
  const { earned, casualSick, floating, learning } = summary;
  const casualNote = isIntern
    ? 'Intern leave accrues at 1 day per month worked (up to 12 days/year).'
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
  asyncRoute(async (req, res) => res.json({ balances: await getLeaveBalances(req.user.id) })),
);
router.get(
  '/',
  asyncRoute(async (req, res) => {
    const requests = await query(
      `SELECT r.id, r.leave_type, r.start_date, r.end_date, r.days, r.half_day, r.reason, r.status, r.reviewer_note, r.created_at,
      a.original_filename AS attachment_name
    FROM leave_requests r LEFT JOIN attachments a ON a.id=r.attachment_id
    WHERE r.employee_id=:employee ORDER BY r.created_at DESC LIMIT 100`,
      { employee: req.user.id },
    );
    res.json({ requests });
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
      }),
      req.body,
    );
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
    const holidayRows = await query(
      `SELECT DATE_FORMAT(holiday_date,'%Y-%m-%d') AS date FROM company_holidays WHERE holiday_kind='FIXED' AND holiday_date BETWEEN :from AND :to`,
      { from: input.startDate, to: input.endDate },
    );
    const holidaySet = new Set(holidayRows.map((row) => row.date));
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
      const file = await query(
        'SELECT id FROM attachments WHERE id=:id AND uploaded_by=:employee',
        { id: input.attachmentId, employee: req.user.id },
      );
      if (!file[0])
        throw Object.assign(new Error('That attachment is not available for your account.'), {
          status: 403,
        });
    }
    const id = crypto.randomUUID();
    await transaction(async (connection) => {
      await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
        employee: req.user.id,
      });
      const [overlap] = await connection.execute(
        `SELECT id FROM leave_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND start_date<=:end AND end_date>=:start LIMIT 1`,
        {
          employee: req.user.id,
          start: input.startDate,
          end: input.endDate,
        },
      );
      if (overlap[0])
        throw Object.assign(
          new Error('You already have a pending or approved leave request during those dates.'),
          { status: 409 },
        );
      // A half-day leave coexists with attendance, WFH, flex-start and correction records
      // for the same day (check-in is allowed on a half-day leave), so those guards are skipped.
      if (!input.halfDay) {
        const [wfhOverlap] = await connection.execute(
          `SELECT id FROM wfh_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND request_date BETWEEN :start AND :end LIMIT 1`,
          {
            employee: req.user.id,
            start: input.startDate,
            end: input.endDate,
          },
        );
        if (wfhOverlap[0])
          throw Object.assign(
            new Error(
              'A pending or approved WFH request already exists during those dates. Cancel or resolve it before requesting leave.',
            ),
            { status: 409 },
          );
        const [flexOverlap] = await connection.execute(
          `SELECT id FROM flex_start_requests WHERE employee_id=:employee AND status IN ('PENDING','APPROVED') AND request_date BETWEEN :start AND :end LIMIT 1`,
          {
            employee: req.user.id,
            start: input.startDate,
            end: input.endDate,
          },
        );
        if (flexOverlap[0])
          throw Object.assign(
            new Error(
              'A pending or approved flex-start request exists during those dates. Resolve it before requesting leave.',
            ),
            { status: 409 },
          );
        const [correctionOverlap] = await connection.execute(
          `SELECT id FROM attendance_correction_requests WHERE employee_id=:employee AND status='PENDING' AND attendance_date BETWEEN :start AND :end LIMIT 1`,
          {
            employee: req.user.id,
            start: input.startDate,
            end: input.endDate,
          },
        );
        if (correctionOverlap[0])
          throw Object.assign(
            new Error(
              'A pending attendance correction exists during those dates. Resolve it before requesting leave.',
            ),
            { status: 409 },
          );
        const [attendanceOverlap] = await connection.execute(
          `SELECT id FROM attendance_records WHERE employee_id=:employee AND attendance_date BETWEEN :start AND :end LIMIT 1`,
          {
            employee: req.user.id,
            start: input.startDate,
            end: input.endDate,
          },
        );
        if (attendanceOverlap[0])
          throw Object.assign(
            new Error(
              'Attendance has already been recorded during those dates. Submit an attendance correction or contact HR instead.',
            ),
            { status: 409 },
          );
      }
      if (
        input.type === 'EARNED' &&
        (req.user.user_type === 'INTERN' || req.user.role === 'INTERN')
      ) {
        throw Object.assign(new Error('Interns are not eligible for Earned Leave.'), {
          status: 400,
        });
      }
      if (input.type === 'LEARNING') {
        const [quarterUsage] = await connection.execute(
          `SELECT COALESCE(SUM(days), 0) AS used_days
         FROM leave_requests
         WHERE employee_id = :employee
           AND leave_type = 'LEARNING'
           AND status IN ('PENDING', 'APPROVED')
           AND YEAR(start_date) = YEAR(:start)
           AND QUARTER(start_date) = QUARTER(:start)`,
          { employee: req.user.id, start: input.startDate },
        );
        const usedQuarterDays = Number((quarterUsage as any)[0]?.used_days || 0);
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
          connection,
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
      await connection.execute(
        `INSERT INTO leave_requests (id, employee_id, leave_type, start_date, end_date, days, half_day, reason, attachment_id)
      VALUES (:id, :employee, :type, :start, :end, :days, :halfDay, :reason, :attachment)`,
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
        },
      );
    });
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
    });
    res.status(201).json({ ok: true, id, days, emailDelivery });
  }),
);

router.delete(
  '/:id',
  leaveMutationLimiter,
  asyncRoute(async (req, res) => {
    await transaction(async (connection) => {
      await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
        employee: req.user.id,
      });
      const [result]: any = await connection.execute(
        `UPDATE leave_requests SET status='CANCELLED' WHERE id=:id AND employee_id=:employee AND status='PENDING'`,
        { id: req.params.id, employee: req.user.id },
      );
      if (!result.affectedRows)
        throw Object.assign(new Error('Only pending requests can be withdrawn.'), { status: 409 });
    });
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
    const [emp] = await query('SELECT joined_on FROM employees WHERE id=:id LIMIT 1', {
      id: req.user.id,
    });
    const tenureMonths = calculateTenureMonths(emp?.joined_on);
    const balances = await getLeaveBalances(req.user.id);
    const earned = balances.find((b) => b.type === 'EARNED');
    const [pendingRow] = await query(
      "SELECT COALESCE(SUM(days), 0) AS pending FROM leave_encashments WHERE employee_id=:employee AND status='PENDING'",
      { employee: req.user.id },
    );
    const pendingDays = Number(pendingRow?.pending || 0);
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

    const [emp] = await query('SELECT joined_on FROM employees WHERE id=:id LIMIT 1', {
      id: req.user.id,
    });
    const tenureMonths = calculateTenureMonths(emp?.joined_on);
    if (tenureMonths < 12) {
      throw Object.assign(
        new Error(
          'Leave encashment requires a minimum of 12 months continuous service at Falchion Xeniaa.',
        ),
        { status: 400 },
      );
    }

    const id = crypto.randomUUID();
    await transaction(async (connection) => {
      // Serialize against other leave/encashment requests for this employee.
      await connection.execute('SELECT id FROM employees WHERE id=:employee FOR UPDATE', {
        employee: req.user.id,
      });
      const balances = await getLeaveBalances(req.user.id, connection);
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

      await connection.execute(
        `INSERT INTO leave_encashments (id, employee_id, days, reason, status)
       VALUES (:id, :employee, :days, :reason, 'PENDING')`,
        { id, employee: req.user.id, days: input.days, reason: input.reason || null },
      );
    });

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
    const rows = await query(
      `SELECT id, days, reason, status, rejection_reason, reviewed_at, created_at
     FROM leave_encashments
     WHERE employee_id=:employee
     ORDER BY created_at DESC`,
      { employee: req.user.id },
    );
    res.json({ encashments: rows });
  }),
);

router.get(
  '/admin/encashments',
  asyncRoute(async (req, res) => {
    if (!isAdmin(req.user)) {
      throw Object.assign(new Error('Administrator access is required.'), { status: 403 });
    }
    const rows = await query(
      `SELECT e.id, e.employee_id, e.days, e.reason, e.status, e.rejection_reason, e.reviewed_at, e.created_at,
      emp.full_name, emp.employee_code, emp.email, emp.department
     FROM leave_encashments e
     JOIN employees emp ON emp.id=e.employee_id
     ORDER BY e.created_at DESC LIMIT 100`,
    );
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

    const [encashment] = await query(
      'SELECT id, employee_id, days, status FROM leave_encashments WHERE id=:id LIMIT 1',
      { id: req.params.id },
    );
    if (!encashment)
      throw Object.assign(new Error('Encashment request not found.'), { status: 404 });
    if (encashment.status !== 'PENDING')
      throw Object.assign(new Error('Only pending encashments can be reviewed.'), { status: 409 });

    // No leave_requests row is created: the Earned Leave balance subtracts approved
    // encashments directly, and a fake leave row would block that day's check-in.
    await transaction(async (connection) => {
      const [updated] = await connection.execute(
        `UPDATE leave_encashments
       SET status=:status, reviewed_by=:admin, reviewed_at=UTC_TIMESTAMP(), rejection_reason=:reason
       WHERE id=:id AND status='PENDING'`,
        {
          id: req.params.id,
          status: input.status,
          admin: req.user.id,
          reason: input.rejection_reason || null,
        },
      );
      // The PENDING check above runs outside this transaction, so without this assertion two
      // reviewers could both act and the employee would receive two contradictory emails.
      if ((updated as any).affectedRows !== 1)
        throw Object.assign(new Error('Only pending encashments can be reviewed.'), {
          status: 409,
        });
    });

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
