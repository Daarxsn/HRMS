// Work that runs by the clock: waiting emails and the check-out reminder. Vercel calls this every
// 15 minutes (`schedules` in vercel.json) and sends CRON_SECRET with it; without that secret in the
// project settings every call is refused and nothing runs.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { processEmailOutboxBatch } from './email-outbox.mts';
import { bearerMatches } from './internal-auth.mts';
import { remindToCheckOut } from './reminders.mts';

const router = Router();
const limiter = rateLimit({
  windowMs: 60_000,
  limit: 6,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post('/', limiter, async (req, res) => {
  if (!bearerMatches(req, process.env.CRON_SECRET))
    return res.status(401).json({ error: 'Timer authorization failed.' });
  // Side by side, so a mail server that is down does not hold back the reminders.
  const [emails, reminders] = await Promise.allSettled([
    processEmailOutboxBatch(),
    remindToCheckOut(),
  ]);
  for (const [job, result] of Object.entries({ emails, reminders }))
    if (result.status === 'rejected')
      console.error(
        JSON.stringify({
          type: 'timer_job_failed',
          job,
          request_id: (req as any).requestId,
          error: String(result.reason?.message || result.reason),
        }),
      );
  const ok = emails.status === 'fulfilled' && reminders.status === 'fulfilled';
  res.setHeader('Cache-Control', 'no-store');
  return res.status(ok ? 200 : 503).json({
    ok,
    emails: emails.status === 'fulfilled' ? emails.value : null,
    checkoutReminders: reminders.status === 'fulfilled' ? reminders.value : null,
  });
});

export default router;
