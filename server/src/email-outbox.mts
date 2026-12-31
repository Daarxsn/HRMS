import { getHrNotificationEmail, sendEmail, smtpConfigured, type EmailMessage } from './mailer.mts';
import {
  claimOutboxEntries,
  countOutboxByStatus,
  extendOutboxLease,
  insertOutboxEntry,
  markOutboxAttemptFailed,
  markOutboxSent,
  recoverStaleOutboxEntries,
  resetFailedOutboxEntry,
} from './store/email-store.mts';
import { messageHost } from './company.mts';

export const EMAIL_OUTBOX_MAX_ATTEMPTS = 8;
export const EMAIL_OUTBOX_BATCH_SIZE = 10;
export const EMAIL_OUTBOX_LEASE_SECONDS = 120;
export const EMAIL_OUTBOX_MAX_BACKOFF_MS = 15 * 60 * 1000;

export function retryBackoffMs(attempt: number): number {
  const safeAttempt = Math.max(
    1,
    Math.min(EMAIL_OUTBOX_MAX_ATTEMPTS, Math.floor(Number(attempt) || 1)),
  );
  return Math.min(30_000 * 2 ** (safeAttempt - 1), EMAIL_OUTBOX_MAX_BACKOFF_MS);
}

function safeError(error: unknown): string {
  return String((error as any)?.message || error || 'Unknown email delivery failure')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/(password|authorization|token)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
    .slice(0, 1000);
}

export function messageIdFor(id: string): string {
  return '<' + id + '@' + messageHost() + '>';
}

export async function enqueueEmail(message: EmailMessage, dedupeKey: string) {
  const key = String(dedupeKey || '').trim();
  if (!key || key.length > 191)
    throw Object.assign(new Error('A stable email outbox deduplication key is required.'), {
      status: 400,
    });
  const recipients = [
    ...new Set(
      (message.to || []).map((recipient) => String(recipient).trim().toLowerCase()).filter(Boolean),
    ),
  ];
  const ccRecipients = [
    ...new Set(
      (message.cc || []).map((recipient) => String(recipient).trim().toLowerCase()).filter(Boolean),
    ),
  ];
  if (!recipients.length && !ccRecipients.length)
    return { queued: false, skipped: true, id: null, status: 'SKIPPED', recipientCount: 0 };
  if (
    !message.subject?.trim() ||
    typeof message.text !== 'string' ||
    typeof message.html !== 'string'
  ) {
    throw Object.assign(
      new Error('Email subject and bodies are required for durable enqueueing.'),
      { status: 400 },
    );
  }
  const entry = await insertOutboxEntry({
    dedupeKey: key,
    recipients,
    ccRecipients,
    subject: message.subject.slice(0, 255),
    text: message.text,
    html: message.html,
    replyTo: message.replyTo || null,
    fromName: message.fromName ? String(message.fromName).slice(0, 120) : null,
    maxAttempts: EMAIL_OUTBOX_MAX_ATTEMPTS,
  });
  if (!entry) throw new Error('The email outbox entry could not be verified after enqueueing.');
  return {
    queued: true,
    skipped: false,
    id: entry.id,
    status: entry.status,
    attempts: entry.attempts,
    recipientCount: recipients.length + ccRecipients.length,
  };
}

export async function enqueueHrNotificationEmail(
  message: Omit<EmailMessage, 'to'>,
  dedupeKey: string,
) {
  const recipient = getHrNotificationEmail();
  if (!recipient)
    return {
      queued: false,
      skipped: true,
      configured: false,
      id: null,
      status: 'SKIPPED',
      recipient: null,
      recipients: 0,
    };
  const result = await enqueueEmail({ ...message, to: [recipient] }, dedupeKey);
  return { ...result, configured: smtpConfigured(), recipient, recipients: result.recipientCount };
}

export async function recoverAbandonedOutboxJobs(staleSeconds: number = 300): Promise<number> {
  const stale = Math.max(30, Math.floor(staleSeconds || 300));
  const recoveredCount = await recoverStaleOutboxEntries(stale);
  if (recoveredCount > 0) {
    console.warn(
      JSON.stringify({
        type: 'email_outbox_abandoned_jobs_recovered',
        count: recoveredCount,
      }),
    );
  }
  return recoveredCount;
}

export async function renewLockLease(
  jobId: string,
  lockToken: string,
  extensionSeconds: number = EMAIL_OUTBOX_LEASE_SECONDS,
): Promise<boolean> {
  const extension = Math.max(30, Math.floor(extensionSeconds || EMAIL_OUTBOX_LEASE_SECONDS));
  return extendOutboxLease(jobId, lockToken, extension);
}

export async function processEmailOutboxBatch(
  options: { batchSize?: number; outboxId?: string; send?: typeof sendEmail } = {},
) {
  const batchSize = Math.max(
    1,
    Math.min(EMAIL_OUTBOX_BATCH_SIZE, Math.floor(options.batchSize || EMAIL_OUTBOX_BATCH_SIZE)),
  );
  const sender = options.send || sendEmail;
  const jobs = await claimOutboxEntries(batchSize, EMAIL_OUTBOX_LEASE_SECONDS, options.outboxId);
  const summary = { claimed: jobs.length, sent: 0, retried: 0, failed: 0, lostLease: 0 };

  for (const job of jobs) {
    // Keep SMTP delivery errors separate from SENT-state persistence errors. If SMTP accepted
    // the message but the database update is unavailable, leave the lease to expire rather
    // than immediately queueing the message for a likely duplicate send.
    let delivered = false;
    let deliveryError: unknown = null;
    try {
      const recipients: string[] = Array.isArray(job.recipients_json)
        ? job.recipients_json
        : JSON.parse(job.recipients_json || '[]');
      const ccRecipients: string[] = job.cc_json
        ? Array.isArray(job.cc_json)
          ? job.cc_json
          : JSON.parse(job.cc_json || '[]')
        : [];
      const result = await sender({
        to: recipients,
        cc: ccRecipients,
        subject: job.subject,
        text: job.text_body,
        html: job.html_body,
        replyTo: job.reply_to,
        fromName: job.from_name,
        messageId: messageIdFor(job.id),
      });
      if (result.skipped || !result.sent)
        throw new Error('SMTP delivery is not configured or did not confirm message acceptance.');
      delivered = true;
    } catch (error) {
      deliveryError = error;
    }

    if (delivered) {
      try {
        if (await markOutboxSent(job.id, job.lock_token)) summary.sent += 1;
        else {
          summary.lostLease += 1;
          console.warn(
            JSON.stringify({ type: 'email_outbox_sent_state_lost_lease', outbox_id: job.id }),
          );
        }
      } catch (error) {
        summary.lostLease += 1;
        console.error(
          JSON.stringify({
            type: 'email_outbox_sent_state_persist_failed',
            outbox_id: job.id,
            error: safeError(error),
          }),
        );
      }
      continue;
    }

    const lastError = safeError(deliveryError);
    const terminal = job.attempts >= EMAIL_OUTBOX_MAX_ATTEMPTS;
    const availableAt = new Date(Date.now() + (terminal ? 0 : retryBackoffMs(job.attempts)));
    if (
      await markOutboxAttemptFailed(job.id, job.lock_token, { terminal, availableAt, lastError })
    ) {
      if (terminal) summary.failed += 1;
      else summary.retried += 1;
    } else summary.lostLease += 1;
    console.warn(
      JSON.stringify({
        type: 'email_outbox_delivery_failed',
        outbox_id: job.id,
        attempt: job.attempts,
        terminal,
        error: lastError,
      }),
    );
  }
  return summary;
}

export async function getEmailOutboxSummary() {
  return countOutboxByStatus();
}

export async function retryFailedEmail(outboxId: string) {
  return resetFailedOutboxEntry(outboxId);
}
