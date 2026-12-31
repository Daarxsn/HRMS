// The company's rules: anyone signed in can read them, a Super Admin changes them from a later date.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { indiaDate } from '../policy.mts';
import { days as inDays } from '../rule-words.mts';
import { changedRules, rulesOn, rulesSchema } from '../rules.mts';
import { audit, isSuperAdmin, notify, requireAuth, requireSuperAdmin } from '../security.mts';
import {
  removeRules,
  ruleBook,
  rulesToEdit,
  saveRules,
  type Recounted,
} from '../store/rules-store.mts';
import { asyncRoute, dateSchema, validate } from '../validate.mts';

const router = Router();
router.use(requireAuth);
const changeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: any) => `company-rules:${req.user.id}`,
});

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const today = indiaDate();
    // Whoever can change the rules gets them as they are this moment, and what an edit is based on.
    const start = isSuperAdmin(req.user) ? await rulesToEdit() : { book: await ruleBook() };
    const { book } = start;
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      ...start,
      today: rulesOn(book, today),
      next: book.filter(({ from }) => from > today),
    });
  }),
);

const basisSchema = z.string({ error: 'Reload the page and try again.' }).max(64);
const longDate = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );

/** Tells each person whose leave now counts as a different number of days. */
async function tellRecounted(list: Recounted[]) {
  for (const r of list) {
    const when =
      r.start === r.end
        ? `on ${longDate(r.start)}`
        : `from ${longDate(r.start)} to ${longDate(r.end)}`;
    await notify(
      r.employee_id,
      'Your leave was counted again',
      `The company’s days off have changed, so your leave ${when} now counts as ${inDays(r.after)} instead of ${inDays(r.before)}.`,
    );
  }
}
const forTrail = (list: Recounted[]) =>
  list.length
    ? {
        recounted: list.map(({ name, start, end, before, after }) => ({
          name,
          start,
          end,
          before,
          after,
        })),
      }
    : {};

router.put(
  '/',
  changeLimiter,
  requireSuperAdmin,
  asyncRoute(async (req, res) => {
    const { from, rules, basis } = validate(
      z.object({ from: dateSchema, rules: rulesSchema, basis: basisSchema }),
      req.body,
    );
    const saved = await saveRules(from, rules, basis, indiaDate(), req.user.id);
    await audit({
      actorId: req.user.id,
      action: 'COMPANY_RULES_CHANGED',
      entityType: 'company_rules',
      details: {
        from,
        changes: changedRules(saved.replaced, rules),
        ...forTrail(saved.recounted),
      },
      ipAddress: req.ip,
    });
    await tellRecounted(saved.recounted);
    res.json({ ok: true, recounted: saved.recounted.length });
  }),
);

router.delete(
  '/:from',
  changeLimiter,
  requireSuperAdmin,
  asyncRoute(async (req, res) => {
    const from = validate(dateSchema, req.params.from);
    const basis = validate(basisSchema, req.query.basis);
    const gone = await removeRules(from, basis, indiaDate());
    await audit({
      actorId: req.user.id,
      action: 'COMPANY_RULES_REMOVED',
      entityType: 'company_rules',
      details: {
        from,
        changes: changedRules(gone.removed, gone.stays),
        ...forTrail(gone.recounted),
      },
      ipAddress: req.ip,
    });
    await tellRecounted(gone.recounted);
    res.json({ ok: true, recounted: gone.recounted.length });
  }),
);

export default router;
