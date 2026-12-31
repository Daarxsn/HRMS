// The company's rules: anyone signed in can read them, a Super Admin changes them from a later date.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { indiaDate } from '../policy.mts';
import { changedRules, rulesOn, rulesSchema } from '../rules.mts';
import { audit, requireAuth, requireSuperAdmin } from '../security.mts';
import { removeRules, ruleBook, saveRules } from '../store/rules-store.mts';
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
  asyncRoute(async (_req, res) => {
    const today = indiaDate();
    const book = await ruleBook();
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ book, today: rulesOn(book, today), next: book.filter(({ from }) => from > today) });
  }),
);

router.put(
  '/',
  changeLimiter,
  requireSuperAdmin,
  asyncRoute(async (req, res) => {
    const { from, rules } = validate(z.object({ from: dateSchema, rules: rulesSchema }), req.body);
    // Compared with what would apply on that day without this change.
    const before = rulesOn(
      (await ruleBook()).filter((version) => version.from !== from),
      from,
    );
    await saveRules(from, rules, indiaDate(), req.user.id);
    await audit({
      actorId: req.user.id,
      action: 'COMPANY_RULES_CHANGED',
      entityType: 'company_rules',
      details: { from, changes: changedRules(before, rules) },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

router.delete(
  '/:from',
  changeLimiter,
  requireSuperAdmin,
  asyncRoute(async (req, res) => {
    const from = validate(dateSchema, req.params.from);
    const book = await ruleBook();
    await removeRules(from, indiaDate());
    const removed = book.find((version) => version.from === from);
    const without = book.filter((version) => version.from !== from);
    await audit({
      actorId: req.user.id,
      action: 'COMPANY_RULES_REMOVED',
      entityType: 'company_rules',
      details: {
        from,
        changes: removed ? changedRules(removed.rules, rulesOn(without, from)) : {},
      },
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  }),
);

export default router;
