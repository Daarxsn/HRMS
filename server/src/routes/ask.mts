import { Router } from 'express';
import { answersFor } from '../ask-hr.mts';
import { NATIONAL_HOLIDAYS } from '../leave-planner.mts';
import { worksAsIntern } from '../people.mts';
import { calculateTenureMonths, indiaDate, nationalHolidayDates } from '../policy.mts';
import { requireAuth, requirePeople } from '../security.mts';
import { getManagerName } from '../store/account-store.mts';
import { getAllSettings } from '../store/attendance-store.mts';
import { listOwnClaims } from '../store/benefits-store.mts';
import { listPublishedPolicies } from '../store/hr-store.mts';
import { listHolidaysForYear, listWfhRequests } from '../store/workplace-store.mts';
import { asyncRoute } from '../validate.mts';
import { getLeaveBalances } from './leave.mts';

const router = Router();

/**
 * Every answer Ask HR can give this person. The page finds the right one itself, so what someone
 * types is never sent or stored.
 */
router.get(
  '/',
  requireAuth,
  requirePeople,
  asyncRoute(async (req, res) => {
    const today = indiaDate();
    const year = Number(today.slice(0, 4));
    const years = [year, year + 1];
    const [settings, balances, calendars, remote, claims, manager, policies] = await Promise.all([
      getAllSettings(),
      getLeaveBalances(req.user.id),
      Promise.all(years.map(listHolidaysForYear)),
      listWfhRequests(req.user.id),
      listOwnClaims(req.user.id, year),
      getManagerName(req.user.id),
      listPublishedPolicies(req.user.id),
    ]);
    const holidays = new Map(
      calendars.flat().map((h: any) => [String(h.date).slice(0, 10), h] as [string, any]),
    );
    for (const y of years)
      nationalHolidayDates(y).forEach((date, i) =>
        holidays.set(date, { date, name: NATIONAL_HOLIDAYS[i], kind: 'FIXED' }),
      );
    const claimed = claims
      .filter((c: any) => ['APPROVED', 'PENDING'].includes(c.status))
      .reduce((sum: number, c: any) => sum + Number(c.amount_inr || 0), 0);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      answers: answersFor({
        today,
        settings,
        intern: worksAsIntern(req.user),
        wfhEnabled: Number(req.user.wfh_enabled) === 1,
        wfhThisMonth: remote.filter(
          (r: any) =>
            String(r.request_date).startsWith(today.slice(0, 7)) &&
            ['APPROVED', 'PENDING'].includes(r.status),
        ).length,
        joinedOn: req.user.joined_on || null,
        probationEnd: req.user.probation_end_date || null,
        tenureMonths: calculateTenureMonths(req.user.joined_on),
        manager,
        balances,
        holidays: [...holidays.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, h]) => ({ date, name: String(h.name), kind: String(h.kind) })),
        learningLeft: Math.max(0, 24000 - claimed),
        policies: policies.map((p: any) => ({
          id: String(p.id),
          title: String(p.title),
          body: String(p.body || ''),
        })),
      }),
    });
  }),
);

export default router;
