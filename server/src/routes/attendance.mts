import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  checkIn,
  checkOut,
  createCorrection,
  createFlexRequest,
  getAllSettings,
  getApprovedStart,
  getCurrentExit,
  getHistoryData,
  getLatestOpenShift,
  returnFromExit,
  saveLateReason,
  startExit,
} from '../store/attendance-store.mts';
import { getSetting, hasApprovedWfh, isFixedHoliday } from '../store/workplace-store.mts';
import { countedFrom, isStaffMember } from '../people.mts';
import { requireAuth, audit, notifyAdmins, requirePeople, isAdmin } from '../security.mts';
import { asyncRoute, dateSchema, idSchema, validate } from '../validate.mts';
import { htmlEscape } from '../mailer.mts';
import { enqueueHrNotificationEmail } from '../email-outbox.mts';
import { dispatchWorkflowRequestEmails } from '../email-routing.mts';
import {
  attendanceStatus,
  correctionTimesProblem,
  distanceMeters,
  hasPassedAbsenceCutoff,
  indiaDate,
  indiaTime,
  isAttendanceAllowed,
  isOfficeNetworkIpAllowed,
  isScheduledWorkday,
  needsLateReview,
  netWorkedMinutes,
  normalizeClientIp,
  parseOfficeNetworkIps,
  POLICY,
  statusWithoutCheckIn,
  TIME_ZONE,
} from '../policy.mts';
import { company, officeLocation } from '../company.mts';

const router = Router();
router.use(requireAuth, (req, res, next) => {
  if (isAdmin(req.user)) return next();
  return requirePeople(req, res, next);
});
const attendanceMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `user:${req.user.id}`,
});

function officeNetworkConfig() {
  const configured = String(
    process.env.OFFICE_NETWORK_IPS ||
      (process.env.NODE_ENV === 'development' ? '127.0.0.1;::1' : ''),
  ).trim();
  return { configured, allowed: parseOfficeNetworkIps(configured) };
}

async function emailAdminRequest({
  id,
  title,
  description,
  type,
  details,
  employee,
  employeeId,
}: any) {
  try {
    const summaryDetails = details.map((item: string) => {
      const parts = String(item).split(': ');
      return { label: parts.shift() || 'Detail', value: parts.join(': ') };
    });
    const delivery = await dispatchWorkflowRequestEmails({
      requestId: id,
      requestType: type as any,
      employeeId: employeeId || employee.id,
      title,
      summaryDetails,
      portalRoute: '/attendance',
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
      type,
    };
  } catch (error) {
    console.error(
      JSON.stringify({
        type: 'admin_request_email_enqueue_failed',
        request_id: id,
        request_type: type,
        error: String((error as any)?.message || error),
      }),
    );
    return {
      configured: false,
      sent: 0,
      queued: false,
      status: 'ENQUEUE_FAILED',
      outboxId: null,
      recipients: 0,
      type,
    };
  }
}

function verifyOfficeNetwork(req) {
  const { configured, allowed } = officeNetworkConfig();
  if (!configured || allowed.length === 0)
    throw Object.assign(
      new Error(
        'Office network verification is not configured. Ask an administrator to complete the office network setup.',
      ),
      { status: 503 },
    );
  const clientIp = normalizeClientIp(req.ip);
  if (!isOfficeNetworkIpAllowed(clientIp, configured))
    throw Object.assign(
      new Error(
        `This connection’s public IP is not on the approved office-network list. If you are already on ${company.name} office Wi-Fi, ask an administrator to verify the production OFFICE_NETWORK_IPS allow-list.`,
      ),
      { status: 403 },
    );
  return clientIp;
}

const getSettings = getAllSettings;
router.get(
  '/',
  asyncRoute(async (req, res) => {
    const date = String(req.query.from || indiaDate());
    const to = String(req.query.to || date);
    if (
      !dateSchema.safeParse(date).success ||
      !dateSchema.safeParse(to).success ||
      date > to ||
      (new Date(`${to}T12:00:00Z`).getTime() - new Date(`${date}T12:00:00Z`).getTime()) / 86400000 >
        366
    )
      throw Object.assign(new Error('Choose a valid date range of no more than one year.'), {
        status: 400,
      });
    const [history, startsOn] = await Promise.all([
      getHistoryData(req.user.id, date, to),
      getSetting('attendance_starts_on'),
    ]);
    const { rows, leaves, remoteDays, holidays, joinedOn, scheduleExceptions } = history;
    const firstDay = countedFrom(joinedOn, startsOn) || '';
    const holidaySet = new Set(holidays.map((x) => x.date));
    for (let year = Number(date.slice(0, 4)); year <= Number(to.slice(0, 4)); year++)
      for (const [month, day] of [
        [1, 26],
        [8, 15],
        [10, 2],
      ])
        holidaySet.add(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
    const display = [...rows];
    const existing = new Set(rows.map((x) => String(x.attendance_date).slice(0, 10)));
    const today = indiaDate();
    const currentTime = indiaTime().slice(0, 5);
    const approvedStartByDate = new Map(
      scheduleExceptions.map((x) => [x.exception_date, x.approved_start_time]),
    );
    for (
      let d = new Date(`${date}T12:00:00Z`), end = new Date(`${to}T12:00:00Z`);
      d <= end;
      d.setUTCDate(d.getUTCDate() + 1)
    ) {
      const day = d.toISOString().slice(0, 10);
      if (
        day > today ||
        !isScheduledWorkday(day, holidaySet) ||
        day < firstDay ||
        existing.has(day)
      )
        continue;
      const onLeave = leaves.some((x) => x.start_date <= day && x.end_date >= day);
      const wfh = remoteDays.some((x) => x.request_date === day);
      const scheduledStart = approvedStartByDate.get(day) || POLICY.standardStart;
      const absent =
        day < today || hasPassedAbsenceCutoff(String(currentTime), String(scheduledStart));
      const status = statusWithoutCheckIn({ onLeave, remote: wfh, pastCutoff: absent });
      if (status)
        display.push({
          id: `${req.user.id}-${day}`,
          attendance_date: day,
          check_in_at: null,
          check_out_at: null,
          check_in_method: status === 'WFH' ? 'WFH' : null,
          check_out_method: null,
          status,
          approved_start_time: null,
          correction_pending: false,
        });
    }
    const lunch = Number((await getSetting('fixed_lunch_minutes')) || POLICY.fixedLunchMinutes);
    res.json({
      records: display
        .sort((a, b) => String(b.attendance_date).localeCompare(String(a.attendance_date)))
        .map((r) => {
          return {
            ...r,
            worked_minutes:
              r.check_in_at && r.check_out_at
                ? netWorkedMinutes(r.check_in_at, r.check_out_at, lunch)
                : null,
            lunch_minutes: lunch,
          };
        }),
    });
  }),
);

router.post(
  '/check-in',
  attendanceMutationLimiter,
  asyncRoute(async (req, res) => {
    const schema = z.object({
      method: z.enum(['GPS', 'WIFI', 'WFH']),
      workLocation: z.enum(['OFFICE']).optional(),
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      accuracy: z.number().min(0).optional(),
    });
    const input = validate(schema, req.body);
    const date = indiaDate();
    if (!isAttendanceAllowed(date, new Set((await isFixedHoliday(date)) ? [date] : [])))
      throw Object.assign(new Error('Attendance check-in is unavailable on fixed holidays.'), {
        status: 403,
      });
    const settings = await getSettings();
    // The approved employee/date WFH request is the source of truth. A stale
    // browser build may still submit method=GPS; do not make WFH staff depend on
    // the browser correctly inferring the approved mode before checking in.
    const approvedWfhToday = (await hasApprovedWfh(req.user.id, date)) ? [true] : [];
    // WFH access is an explicit administrator permission. Promote stale clients that still submit GPS
    // to the remote path before any GPS/IP verification, unless the employee chose the office path.
    //
    // POLICY, confirmed by the owner 2026-12-19 -- the `|| wfhEnabled` below is INTENDED, not a gap.
    // There are two routes to a remote day, and they are governed differently on purpose:
    //   1. Anyone may REQUEST work from home. That path is capped (wfhTypicalMonthlyCap, enforced in
    //      workplace.mts over APPROVED+PENDING) and needs administrator approval.
    //   2. `wfh_enabled` is a STANDING permission: that employee may work remotely whenever, with no
    //      request, until an administrator turns the flag off. The monthly cap and the approval step
    //      deliberately do not apply to them.
    // So an employee with the flag checking in remotely on an uncapped, unapproved day is correct
    // behaviour. Do not "fix" this by dropping `|| wfhEnabled` -- that would block every standing-
    // permission employee from checking in, and it is a policy change, not a bug fix.
    const wfhEnabled = req.user.wfh_enabled === true || Number(req.user.wfh_enabled) === 1;
    let method =
      input.workLocation !== 'OFFICE' && (approvedWfhToday[0] || wfhEnabled) ? 'WFH' : input.method;
    let distance = null;
    let locationAccuracy = null;
    if (method === 'GPS') {
      const gpsProvided =
        input.latitude !== undefined &&
        input.longitude !== undefined &&
        input.accuracy !== undefined;
      const office = officeLocation(settings);
      if (
        office &&
        gpsProvided &&
        input.accuracy <= Number(settings.gps_max_accuracy_meters || POLICY.gpsMaxAccuracyMeters)
      ) {
        distance = distanceMeters(
          input.latitude,
          input.longitude,
          office.latitude,
          office.longitude,
        );
        if (distance <= Number(settings.geofence_meters || POLICY.geofenceMeters)) {
          // Browser coordinates are client-controlled. Corroborate the geofence
          // with the server-observed approved office egress IP before accepting GPS.
          verifyOfficeNetwork(req);
          method = 'GPS';
          locationAccuracy = input.accuracy;
        } else {
          try {
            verifyOfficeNetwork(req);
            method = 'WIFI';
            distance = null;
          } catch {
            throw Object.assign(
              new Error(
                `You are about ${Math.round(distance)} m from the office, outside the ${settings.geofence_meters || POLICY.geofenceMeters} m radius. Connect to the approved office Wi-Fi or check in from inside the office.`,
              ),
              { status: 422 },
            );
          }
        }
      } else {
        // Laptop location can be inaccurate or unavailable. Do not block staff if
        // their public IP is on the administrator-approved office network list.
        try {
          verifyOfficeNetwork(req);
          method = 'WIFI';
          distance = null;
        } catch {
          if (!office)
            throw Object.assign(
              new Error('The office location is not set up yet. Ask an administrator.'),
              { status: 503 },
            );
          if (!gpsProvided)
            throw Object.assign(
              new Error(
                'Location could not be verified. Allow browser location or connect to the approved office Wi-Fi, then retry.',
              ),
              { status: 422 },
            );
          throw Object.assign(
            new Error(
              'GPS accuracy is too low and this network is not on the approved office Wi-Fi list. Connect to office Wi-Fi or retry location access.',
            ),
            { status: 422 },
          );
        }
      }
    }
    if (method === 'WIFI') verifyOfficeNetwork(req);
    if (method === 'WFH' && !wfhEnabled && !approvedWfhToday[0]) {
      throw Object.assign(
        new Error(
          'WFH access is not enabled for this employee. Ask an administrator to enable WFH before checking in remotely.',
        ),
        { status: 403 },
      );
    }
    const approvedStart = await getApprovedStart(req.user.id, date);
    const now = new Date();
    const status = attendanceStatus(
      now,
      approvedStart,
      String(settings.late_threshold || POLICY.lateThreshold),
    );
    const id = crypto.randomUUID();
    const { previousOpenShifts, lateReview } = await checkIn({
      id,
      employee: req.user.id,
      date,
      method,
      lat: (method === 'GPS' ? input.latitude : null) ?? null,
      lon: (method === 'GPS' ? input.longitude : null) ?? null,
      accuracy: (method === 'GPS' ? locationAccuracy : null) ?? null,
      distance: (method === 'GPS' ? distance : null) ?? null,
      status,
      approvedStart: approvedStart ?? null,
      lateReview:
        isStaffMember(req.user) &&
        date >= String(settings.attendance_starts_on || '') &&
        needsLateReview({ date, checkIn: now, status, approvedStart }),
      ip: req.ip || null,
      // Kept atomic with the attendance row, so a post-commit audit error cannot make a saved
      // check-in look like a failed request.
      auditDetails: (prior) => ({
        method,
        date,
        distance_m:
          typeof distance === 'number' && Number.isFinite(distance) ? Math.round(distance) : null,
        prior_open_shift_count: prior.length,
        prior_open_shifts: prior,
      }),
    });
    if (lateReview)
      try {
        await notifyAdmins(
          'Late arrival needs a decision',
          `${req.user.full_name} (${req.user.employee_code}) checked in at ${indiaTime(now).slice(0, 5)}. Decide whether it is a half day off, a full day off or late only.`,
          'REQUEST',
          { type: 'late', id },
        );
      } catch (error) {
        // The check-in is saved and the day is in the Requests queue, so only the alert is lost.
        console.error(
          JSON.stringify({
            type: 'late_arrival_notification_failed',
            attendanceId: id,
            error: String(error?.message || error),
          }),
        );
      }
    let hrNotified = false;
    if (previousOpenShifts.length) {
      try {
        await notifyAdmins(
          'Historical attendance shift needs review',
          req.user.full_name +
            ' (' +
            req.user.employee_code +
            ') recorded attendance for ' +
            date +
            ' while ' +
            previousOpenShifts.length +
            ' earlier attendance shift(s) remain open. Review the private attendance record and supporting evidence; do not infer checkout times.',
          'UPDATE',
          {
            type: 'attendance_open_shift_review',
            employeeId: req.user.id,
            currentAttendanceId: id,
            priorOpenShifts: previousOpenShifts,
          },
        );
        hrNotified = true;
      } catch (error) {
        // A notification outage must not turn a committed punch into an apparent
        // failure. The atomic attendance audit event retains the review evidence.
        console.error(
          JSON.stringify({
            type: 'attendance_prior_open_shift_notification_failed',
            employeeId: req.user.id,
            currentAttendanceId: id,
            count: previousOpenShifts.length,
            error: String(error?.message || error),
          }),
        );
      }
    }
    const warning = previousOpenShifts.length
      ? {
          code: 'PRIOR_OPEN_SHIFT_REQUIRES_REVIEW',
          count: previousOpenShifts.length,
          hrNotified,
          message:
            'Today’s attendance was recorded. One or more earlier attendance records remain open and require HR review; their timestamps were not changed.',
        }
      : undefined;
    res.status(201).json({
      ok: true,
      status,
      method,
      attendanceId: id,
      lateReview,
      ...(warning ? { warning } : {}),
    });
  }),
);

router.post(
  '/:id/late-reason',
  attendanceMutationLimiter,
  asyncRoute(async (req, res) => {
    const id = validate(idSchema, req.params.id);
    const { reason } = validate(
      z.object({ reason: z.string().trim().min(3).max(1000) }),
      req.body || {},
    );
    if (!(await saveLateReason(req.user.id, id, reason)))
      throw Object.assign(new Error('HR has already decided this day, or it was not late.'), {
        status: 409,
      });
    await audit({
      actorId: req.user.id,
      action: 'LATE_ARRIVAL_REASON_ADDED',
      entityType: 'attendance',
      entityId: id,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

router.post(
  '/check-out',
  attendanceMutationLimiter,
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({
        method: z.enum(['GPS', 'WIFI', 'WFH', 'OFF_PREMISES']).default('GPS'),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
        accuracy: z.number().min(0).optional(),
      }),
      req.body || {},
    );
    const today = indiaDate();
    const settings = await getSettings();
    // Find the most recent open shift, not only a row dated today. This allows
    // employees to close a legitimate overnight shift after midnight.
    const priorAttendance = await getLatestOpenShift(req.user.id, today);
    let method = priorAttendance?.check_in_method === 'WFH' ? 'WFH' : input.method;
    let distance = null;
    if (method === 'GPS') {
      const gpsProvided =
        input.latitude !== undefined &&
        input.longitude !== undefined &&
        input.accuracy !== undefined;
      let gpsVerified = false;
      const office = officeLocation(settings);
      if (
        office &&
        gpsProvided &&
        input.accuracy <= Number(settings.gps_max_accuracy_meters || POLICY.gpsMaxAccuracyMeters)
      ) {
        distance = distanceMeters(
          input.latitude,
          input.longitude,
          office.latitude,
          office.longitude,
        );
        gpsVerified = distance <= Number(settings.geofence_meters || POLICY.geofenceMeters);
      }
      if (!gpsVerified) {
        try {
          verifyOfficeNetwork(req);
          method = 'WIFI';
          distance = null;
        } catch {
          // Check-out closes an existing shift; unlike check-in, it must not
          // require the employee to still be inside the office geofence.
          method = 'OFF_PREMISES';
          distance = null;
        }
      }
    } else if (method === 'WIFI') {
      verifyOfficeNetwork(req);
    }
    const result: any = await checkOut({
      employee: req.user.id,
      today,
      method,
      lat: input.latitude ?? null,
      lon: input.longitude ?? null,
      accuracy: input.accuracy ?? null,
      ip: req.ip || null,
      compute: (shift) => {
        if (method === 'WFH' && shift.checkInMethod !== 'WFH')
          throw Object.assign(
            new Error('WFH check-out is available only for an approved WFH attendance record.'),
            { status: 403 },
          );
        const elapsedMinutes = shift.elapsedMinutes;
        const configuredLunch = Number(settings.fixed_lunch_minutes);
        const lunchMinutes =
          Number.isFinite(configuredLunch) && configuredLunch >= 0
            ? configuredLunch
            : POLICY.fixedLunchMinutes;
        const workedMinutes = Math.max(0, elapsedMinutes - lunchMinutes);
        // Flag only shifts shorter than the configured lunch deduction; this avoids inventing a new
        // minimum-shift policy.
        const shortShiftReviewRequired = elapsedMinutes < lunchMinutes;
        return {
          method,
          details: {
            method,
            date: shift.date,
            distance_m:
              typeof distance === 'number' && Number.isFinite(distance)
                ? Math.round(distance)
                : null,
            elapsed_minutes: elapsedMinutes,
            worked_minutes: workedMinutes,
            lunch_minutes: lunchMinutes,
            short_shift_review_required: shortShiftReviewRequired,
          },
          result: {
            id: shift.id,
            method,
            date: shift.date,
            elapsedMinutes,
            workedMinutes,
            shortShiftReviewRequired,
          },
        };
      },
    });
    if (result.shortShiftReviewRequired) {
      try {
        await notifyAdmins(
          'Short attendance shift requires review',
          req.user.full_name +
            ' (' +
            req.user.employee_code +
            ') checked out after ' +
            result.elapsedMinutes +
            ' minute(s) on ' +
            result.date +
            '. Timestamps are preserved; net time follows the lunch-deduction rule.',
          'UPDATE',
          {
            type: 'short_attendance_shift',
            attendanceId: result.id,
            date: result.date,
            elapsedMinutes: result.elapsedMinutes,
            workedMinutes: result.workedMinutes,
          },
        );
      } catch (error) {
        console.warn(
          JSON.stringify({
            type: 'short_shift_review_notification_failed',
            attendance_id: result.id,
            error: String(error?.message || error),
          }),
        );
      }
    }
    res.json({
      ok: true,
      method: result.method,
      elapsedMinutes: result.elapsedMinutes,
      workedMinutes: result.workedMinutes,
      shortShiftReviewRequired: result.shortShiftReviewRequired,
    });
  }),
);

router.post(
  '/corrections',
  requirePeople,
  attendanceMutationLimiter,
  asyncRoute(async (req, res) => {
    const input = validate(
      z
        .object({
          date: dateSchema,
          requestedCheckIn: z.string().datetime().optional(),
          requestedCheckOut: z.string().datetime().optional(),
          reason: z.string().trim().min(8).max(1000),
        })
        .refine(
          (v) => v.requestedCheckIn || v.requestedCheckOut,
          'Add the missing check-in or check-out time.',
        ),
      req.body,
    );
    if (input.date > indiaDate())
      throw Object.assign(
        new Error('Choose today or an earlier date for an attendance correction.'),
        { status: 400 },
      );
    const problem = correctionTimesProblem({
      date: input.date,
      checkIn: input.requestedCheckIn ? new Date(input.requestedCheckIn) : null,
      checkOut: input.requestedCheckOut ? new Date(input.requestedCheckOut) : null,
    });
    if (problem) throw Object.assign(new Error(problem), { status: 400 });
    const shown = (time?: string) =>
      time
        ? new Date(time).toLocaleString('en-IN', {
            timeZone: TIME_ZONE,
            day: 'numeric',
            month: 'short',
            hour: 'numeric',
            minute: '2-digit',
          })
        : 'Not provided';
    const id = crypto.randomUUID();
    await createCorrection({
      id,
      employee: req.user.id,
      date: input.date,
      checkIn: input.requestedCheckIn,
      checkOut: input.requestedCheckOut,
      reason: input.reason,
    });
    await audit({
      actorId: req.user.id,
      action: 'ATTENDANCE_CORRECTION_REQUESTED',
      entityType: 'attendance_correction',
      entityId: id,
      details: { date: input.date },
      ipAddress: req.ip,
    });
    await notifyAdmins(
      'Attendance correction needs review',
      `${req.user.full_name} requested an attendance correction for ${input.date}.`,
      'REQUEST',
      { type: 'correction', id },
    );
    const emailDelivery = await emailAdminRequest({
      id,
      title: 'Attendance correction request',
      description:
        'A new attendance correction request has been submitted for administrator review.',
      type: 'correction',
      details: [
        'Date: ' + input.date,
        'Requested check-in: ' + shown(input.requestedCheckIn),
        'Requested check-out: ' + shown(input.requestedCheckOut),
        'Reason: ' + input.reason,
      ],
      employee: {
        name: req.user.full_name,
        code: req.user.employee_code,
        email: req.user.email,
        id: req.user.id,
      },
      employeeId: req.user.id,
    });
    res.status(201).json({ ok: true, id, emailDelivery });
  }),
);

router.post(
  '/flex-requests',
  requirePeople,
  attendanceMutationLimiter,
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({
        date: dateSchema,
        startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        reason: z.string().trim().min(8).max(1000),
      }),
      req.body,
    );
    if (input.startTime < '09:00' || input.startTime > '10:30')
      throw Object.assign(new Error('A flex start must be between 9:00 AM and 10:30 AM.'), {
        status: 400,
      });
    if (input.date < indiaDate())
      throw Object.assign(new Error('Choose today or a future date.'), { status: 400 });
    if (
      !isScheduledWorkday(
        input.date,
        new Set((await isFixedHoliday(input.date)) ? [input.date] : []),
      )
    )
      throw Object.assign(new Error('Choose a scheduled workday for your flex-start request.'), {
        status: 400,
      });
    const id = crypto.randomUUID();
    await createFlexRequest({
      id,
      employee: req.user.id,
      date: input.date,
      startTime: input.startTime,
      reason: input.reason,
    });
    await audit({
      actorId: req.user.id,
      action: 'FLEX_START_REQUESTED',
      entityType: 'flex_start_request',
      entityId: id,
      details: { date: input.date, start_time: input.startTime },
      ipAddress: req.ip,
    });
    await notifyAdmins(
      'Flexible start needs review',
      `${req.user.full_name} requested a ${input.startTime} start on ${input.date}.`,
      'REQUEST',
      { type: 'flex', id },
    );
    const emailDelivery = await emailAdminRequest({
      id,
      title: 'Flexible start request',
      description: 'A new flexible-start request has been submitted for administrator review.',
      type: 'flex',
      details: [
        'Date: ' + input.date,
        'Requested start: ' + input.startTime,
        'Reason: ' + input.reason,
      ],
      employee: {
        name: req.user.full_name,
        code: req.user.employee_code,
        email: req.user.email,
        id: req.user.id,
      },
      employeeId: req.user.id,
    });
    res.status(201).json({ ok: true, id, emailDelivery });
  }),
);

router.get(
  '/exits/current',
  requirePeople,
  asyncRoute(async (req, res) => {
    res.json({ exit: await getCurrentExit(req.user.id, indiaDate()) });
  }),
);
router.post(
  '/exits',
  requirePeople,
  asyncRoute(async (req, res) => {
    const { reason } = validate(
      z.object({ reason: z.string().trim().max(500).optional() }),
      req.body || {},
    );
    const id = crypto.randomUUID();
    await startExit({ id, employee: req.user.id, today: indiaDate(), reason: reason || null });
    await audit({
      actorId: req.user.id,
      action: 'TEMPORARY_EXIT_STARTED',
      entityType: 'temporary_exit',
      entityId: id,
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true, id });
  }),
);
router.patch(
  '/exits/:id/return',
  requirePeople,
  asyncRoute(async (req, res) => {
    if (!(await returnFromExit(req.params.id, req.user.id)))
      throw Object.assign(new Error('This exit record is already closed or was not found.'), {
        status: 404,
      });
    await audit({
      actorId: req.user.id,
      action: 'TEMPORARY_EXIT_RETURNED',
      entityType: 'temporary_exit',
      entityId: req.params.id,
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

export default router;
