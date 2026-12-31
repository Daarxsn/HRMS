// Closing a month, each person's check of their own month, and payslips. The rules are in
// months.mts and the lock that keeps a closed month unchanged is in store/month-store.mts.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { z } from 'zod';
import {
  audit,
  isSuperAdmin,
  notifyAdmins,
  notifyMany,
  requireAdmin,
  requireAuth,
  requirePeople,
  requireSuperAdmin,
} from '../security.mts';
import { asyncRoute, idSchema, validate } from '../validate.mts';
import { indiaDate, indiaTime } from '../policy.mts';
import {
  buildMonth,
  closingProblem,
  matchPayslip,
  monthBefore,
  monthLabel,
  monthRange,
  monthSchema,
  payrollCsv,
  totalsKey,
  type MonthPerson,
} from '../months.mts';
import {
  closeMonth,
  confirmMonth,
  deletePayslip,
  getClosing,
  getMonthData,
  getPayslip,
  listOwnPayslips,
  listPayslipPeople,
  listPayslips,
  markAsked,
  payslipId,
  publishPayslips,
  reopenMonth,
  savePayslip,
  type Payslip,
} from '../store/month-store.mts';
import { getEmployeeById } from '../store/auth-store.mts';
import { ruleBook } from '../store/rules-store.mts';
import { getSetting } from '../store/workplace-store.mts';
import { deleteObject, readObject, saveObject } from '../object-storage.mts';

const router = Router();
router.use(requireAuth);
const limiter = (name: string, limit: number) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: any) => `months-${name}:${req.user.id}`,
  });
const changeLimiter = limiter('change', 60);
// Payslips arrive one file per request, because a hosted request can carry at most 4.5 MB.
const payslipLimiter = limiter('payslip', 400);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024, files: 1 },
});
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const monthOf = (req: any): string => validate(monthSchema, req.params.month);
const payslipIdSchema = z
  .string()
  .regex(/^20\d{2}-(0[1-9]|1[0-2])_[0-9a-f-]{36}$/i, 'This payslip was not found.');

/** The payroll sheet kept when a month was closed. */
const storedSheet = (closing: any): MonthPerson[] | null =>
  closing?.status === 'CLOSED' ? JSON.parse(closing.sheet_json || '[]') : null;

// ---------------------------------------------------------------- a person's own month

/** Last month, while it can still be put right. Null when there is nothing for them to check. */
async function ownMonth(employeeId: string) {
  const month = monthBefore(indiaDate().slice(0, 7));
  const closing = await getClosing(month);
  if (closing?.status === 'CLOSED') return null;
  const data = await getMonthData(month, employeeId);
  if (data.startsOn && data.startsOn > monthRange(month).to) return null;
  const { people, decisions } = buildMonth(month, data, indiaDate(), await ruleBook());
  const me = people[0];
  if (!me || !me.totals.workingDays) return null;
  return {
    month,
    label: monthLabel(month),
    totals: me.totals,
    missing: me.missing,
    waiting: decisions.map(({ kind, date }) => ({ kind, date })),
    confirmation: me.confirmation,
    confirmedAt: me.confirmedAt,
    seen: totalsKey(me.totals),
  };
}

router.get(
  '/mine',
  requirePeople,
  asyncRoute(async (req, res) => res.json({ check: await ownMonth(req.user.id) })),
);

router.post(
  '/mine/confirm',
  requirePeople,
  changeLimiter,
  asyncRoute(async (req, res) => {
    const input = validate(
      z.object({ month: monthSchema, seen: z.string().trim().min(1).max(500) }),
      req.body,
    );
    const mine = await ownMonth(req.user.id);
    if (!mine || mine.month !== input.month)
      throw fail(409, `${monthLabel(input.month)} can no longer be confirmed.`);
    // They agree to the figures they were shown, not to ones that changed since.
    if (mine.seen !== input.seen)
      throw fail(409, 'Your month has changed since you opened this page. Check it again.');
    await confirmMonth(mine.month, req.user.id, mine.seen);
    await audit({
      actorId: req.user.id,
      action: 'MONTH_CONFIRMED',
      entityType: 'month',
      entityId: mine.month,
      details: { month: mine.month, totals: mine.totals },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------- payslips

router.get(
  '/payslips/mine',
  asyncRoute(async (req, res) => {
    const rows = await listOwnPayslips(req.user.id);
    res.json({
      payslips: rows.map((p) => ({
        id: p.id,
        month: p.month,
        label: monthLabel(p.month),
        publishedAt: p.published_at,
      })),
    });
  }),
);

router.get(
  '/payslips/:id/file',
  payslipLimiter,
  asyncRoute(async (req, res) => {
    const id = payslipIdSchema.safeParse(req.params.id);
    const payslip = id.success ? await getPayslip(id.data) : undefined;
    const own = payslip?.employee_id === req.user.id;
    // The same answer whether it is missing or someone else's.
    if (!payslip || !(isSuperAdmin(req.user) || (own && payslip.status === 'PUBLISHED')))
      throw fail(404, 'This payslip was not found.');
    const file = await readObject(payslip.object_key);
    if (!own)
      await audit({
        actorId: req.user.id,
        action: 'PAYSLIP_OPENED',
        entityType: 'payslip',
        entityId: payslip.employee_id,
        details: { month: payslip.month },
        ipAddress: req.ip,
      });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="payslip-${payslip.month}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    const stream = file.kind === 'buffer' ? Readable.from([file.buffer]) : file.stream;
    stream
      .on('error', () => {
        console.error(
          JSON.stringify({ type: 'private_payslip_stream_failed', request_id: req.requestId }),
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

/** Removes a stored file nobody can reach any more. A failure only leaves an unused private file. */
async function discard(key: string | null | undefined) {
  if (!key) return;
  try {
    await deleteObject(key);
  } catch (error: any) {
    console.warn(
      JSON.stringify({ type: 'payslip_cleanup_failed', error: String(error?.message || error) }),
    );
  }
}

router.get(
  '/:month/payslips',
  requireSuperAdmin,
  asyncRoute(async (req, res) => {
    const month = monthOf(req);
    const [rows, people] = await Promise.all([listPayslips(month), listPayslipPeople()]);
    const byPerson = new Map(people.map((p) => [p.id, p]));
    res.json({
      payslips: rows
        .map((p) => ({
          id: p.id,
          version: p.version,
          status: p.status,
          filename: p.original_filename,
          publishedAt: p.published_at,
          employeeId: p.employee_id,
          name: byPerson.get(p.employee_id)?.full_name ?? 'Unknown',
          code: byPerson.get(p.employee_id)?.employee_code ?? '',
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      people: people.map((p) => ({
        id: p.id,
        name: p.full_name,
        code: p.employee_code,
        active: p.status === 'ACTIVE',
      })),
    });
  }),
);

// 422 means the file's name does not say whose it is: send it again with `employeeId`.
// 409 means they already have one for this month: send it again with `replace`.
router.post(
  '/:month/payslips',
  requireSuperAdmin,
  payslipLimiter,
  upload.single('payslip'),
  asyncRoute(async (req, res) => {
    const month = monthOf(req);
    if (month > indiaDate().slice(0, 7))
      throw fail(400, `${monthLabel(month)} has not started yet.`);
    if (!req.file) throw fail(400, 'Choose a PDF payslip of up to 4 MB.');
    if (!req.file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-')))
      throw fail(400, 'This file is not a PDF.');
    const input = validate(
      z.object({ employeeId: idSchema.optional(), replace: z.enum(['true']).optional() }),
      req.body,
    );
    // Browsers send the name as UTF-8, which the upload parser reads as Latin-1.
    const filename = Buffer.from(req.file.originalname, 'latin1').toString('utf8').slice(0, 255);
    const people = await listPayslipPeople();
    const matched = input.employeeId ? null : matchPayslip(filename, people);
    const person = matched ? matched.person : people.find((p) => p.id === input.employeeId);
    if (!person) {
      if (!matched) throw fail(404, 'Employee not found.');
      throw fail(
        422,
        matched.reason === 'SEVERAL'
          ? 'The file name contains more than one person’s employee code.'
          : 'The file name does not contain an employee code.',
      );
    }
    const version = crypto.randomUUID();
    const row: Payslip = {
      id: payslipId(month, person.id),
      month,
      employee_id: person.id,
      status: 'DRAFT',
      version,
      object_key: `${person.id}/payslips/${month}-${version}.pdf`,
      original_filename: filename,
      size_bytes: req.file.size,
      uploaded_by: req.user.id,
      uploaded_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
      published_at: null,
    };
    await saveObject(row.object_key, req.file.buffer, 'application/pdf');
    let replaced: string | null;
    try {
      replaced = await savePayslip(row, input.replace === 'true');
    } catch (error) {
      await discard(row.object_key);
      throw error;
    }
    await discard(replaced);
    await audit({
      actorId: req.user.id,
      action: replaced ? 'PAYSLIP_REPLACED' : 'PAYSLIP_UPLOADED',
      entityType: 'payslip',
      entityId: person.id,
      details: { month },
      ipAddress: req.ip,
    });
    res.status(201).json({ ok: true, id: row.id, name: person.full_name });
  }),
);

router.post(
  '/:month/payslips/publish',
  requireSuperAdmin,
  changeLimiter,
  asyncRoute(async (req, res) => {
    const month = monthOf(req);
    const input = validate(
      z.object({
        payslips: z
          .array(z.object({ id: payslipIdSchema, version: idSchema }))
          .min(1)
          .max(400),
      }),
      req.body,
    );
    const published = await publishPayslips(month, input.payslips);
    if (!published.length)
      throw fail(409, 'These payslips have changed. Check the list again before publishing.');
    await audit({
      actorId: req.user.id,
      action: 'PAYSLIPS_PUBLISHED',
      entityType: 'payslip',
      entityId: month,
      details: { month, count: published.length },
      ipAddress: req.ip,
    });
    await notifyMany(
      published.map((p) => p.employee_id),
      `Your ${monthLabel(month)} payslip is ready`,
      'Open My documents to see it. Only you and the Super Admins can.',
      'UPDATE',
      { type: 'payslip', month },
    );
    res.json({ ok: true, published: published.length });
  }),
);

router.delete(
  '/payslips/:id',
  requireSuperAdmin,
  changeLimiter,
  asyncRoute(async (req, res) => {
    const removed = await deletePayslip(validate(payslipIdSchema, req.params.id));
    if (!removed) throw fail(404, 'This payslip was not found.');
    await discard(removed.object_key);
    await audit({
      actorId: req.user.id,
      action: 'PAYSLIP_REMOVED',
      entityType: 'payslip',
      entityId: removed.employee_id,
      details: { month: removed.month, was: removed.status },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------- closing a month

router.get(
  '/:month',
  requireAdmin,
  asyncRoute(async (req, res) => {
    const month = monthOf(req);
    const today = indiaDate();
    if (month > today.slice(0, 7)) throw fail(400, `${monthLabel(month)} has not started yet.`);
    const closing = await getClosing(month);
    const sheet = storedSheet(closing);
    const nameOf = async (id: string | null) =>
      id ? ((await getEmployeeById(id))?.full_name ?? null) : null;
    const base = {
      month,
      label: monthLabel(month),
      finished: today > monthRange(month).to,
      askedAt: closing?.asked_at ?? null,
    };
    if (sheet) {
      const startsOn = await getSetting('attendance_starts_on');
      return res.json({
        ...base,
        status: 'CLOSED',
        firstMonth: startsOn?.slice(0, 7) ?? null,
        closedAt: closing.closed_at,
        closedBy: await nameOf(closing.closed_by),
        reopened: null,
        people: sheet,
        decisions: [],
      });
    }
    const data = await getMonthData(month, null);
    const { people, decisions } = buildMonth(month, data, today, await ruleBook());
    res.json({
      ...base,
      status: 'OPEN',
      firstMonth: data.startsOn?.slice(0, 7) ?? null,
      closedAt: null,
      closedBy: null,
      reopened: closing?.reopened_at
        ? {
            at: closing.reopened_at,
            by: await nameOf(closing.reopened_by),
            reason: closing.reopen_reason,
          }
        : null,
      people,
      decisions,
    });
  }),
);

/** Asks everyone who has not confirmed their month to check it. */
router.post(
  '/:month/ask',
  requireAdmin,
  changeLimiter,
  asyncRoute(async (req, res) => {
    const month = monthOf(req);
    // Only last month is on people's Attendance page, so only that one can be asked about.
    if (month !== monthBefore(indiaDate().slice(0, 7)))
      throw fail(400, 'People can only be asked about the month that has just finished.');
    if ((await getClosing(month))?.status === 'CLOSED')
      throw fail(409, `${monthLabel(month)} is already closed.`);
    const { people } = buildMonth(
      month,
      await getMonthData(month, null),
      indiaDate(),
      await ruleBook(),
    );
    const ids = people
      .filter((p) => p.confirmation !== 'CONFIRMED' && p.totals.workingDays)
      .map((p) => p.employeeId);
    if (!ids.length) throw fail(409, 'Everyone has already confirmed.');
    await notifyMany(
      ids,
      `Please check your ${monthLabel(month)} attendance`,
      'Open Attendance, look over your days and confirm them. If something is wrong, ask for a correction first.',
      'REQUEST',
      { type: 'month', month },
    );
    await markAsked(month);
    await audit({
      actorId: req.user.id,
      action: 'MONTH_CONFIRMATION_ASKED',
      entityType: 'month',
      entityId: month,
      details: { month, people: ids.length },
      ipAddress: req.ip,
    });
    res.json({ ok: true, asked: ids.length });
  }),
);

router.post(
  '/:month/close',
  requireAdmin,
  changeLimiter,
  asyncRoute(async (req, res) => {
    const month = monthOf(req);
    const { acceptMissing } = validate(
      z.object({ acceptMissing: z.boolean().default(false) }),
      req.body,
    );
    if (indiaDate() <= monthRange(month).to)
      throw fail(400, `${monthLabel(month)} has not finished yet.`);
    let counts = { people: 0, unconfirmed: 0, missing: 0 };
    await closeMonth(month, req.user.id, async () => {
      const data = await getMonthData(month, null);
      const { people, decisions } = buildMonth(month, data, indiaDate(), await ruleBook());
      const missing = people.flatMap((p) => p.missing);
      const problem = closingProblem({
        month,
        today: indiaDate(),
        time: indiaTime().slice(0, 5),
        firstMonth: data.startsOn?.slice(0, 7) ?? null,
        decisions: decisions.length,
        missing,
        acceptMissing,
      });
      if (problem) throw fail(409, problem);
      counts = {
        people: people.length,
        unconfirmed: people.filter((p) => p.confirmation !== 'CONFIRMED').length,
        missing: missing.length,
      };
      return JSON.stringify(people);
    });
    await audit({
      actorId: req.user.id,
      action: 'MONTH_CLOSED',
      entityType: 'month',
      entityId: month,
      details: { month, ...counts },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

router.post(
  '/:month/reopen',
  requireSuperAdmin,
  changeLimiter,
  asyncRoute(async (req, res) => {
    const month = monthOf(req);
    const { reason } = validate(z.object({ reason: z.string().trim().min(8).max(1000) }), req.body);
    await reopenMonth(month, req.user.id, reason);
    await audit({
      actorId: req.user.id,
      action: 'MONTH_REOPENED',
      entityType: 'month',
      entityId: month,
      details: { month, reason },
      ipAddress: req.ip,
    });
    await notifyAdmins(
      `${monthLabel(month)} was reopened`,
      `${req.user.full_name} reopened it: ${reason} Close it again before using a payroll sheet.`,
      'UPDATE',
      { type: 'month', month },
    );
    res.json({ ok: true });
  }),
);

router.get(
  '/:month/payroll.csv',
  requireAdmin,
  asyncRoute(async (req, res) => {
    const month = monthOf(req);
    const sheet = storedSheet(await getClosing(month));
    if (!sheet) throw fail(409, `Close ${monthLabel(month)} first to get its payroll sheet.`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="payroll-days-${month}.csv"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(payrollCsv(month, sheet));
  }),
);

export default router;
