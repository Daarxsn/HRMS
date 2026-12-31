import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { generatePdfBlob } from '../client/src/lib/pdf-report';
import { renderBrandedEmailHtml, renderBrandedEmailText } from '../server/src/mailer.mts';
import { rfcFromHeader } from '../server/src/email-routing.mts';

// What Falchion Xeniaa's own copy produced before the company became a setting. These must not move:
// a changed snapshot means their reports or emails changed.
const email = {
  heading: 'Leave request',
  subheading: 'A new leave request was submitted.',
  statusBadge: { label: 'PENDING DECISION', variant: 'pending' as const },
  details: [{ label: 'Employee', value: 'A. Person (FX-1)' }],
  action: { label: 'Review', url: 'https://hr.example/admin/approvals' },
  footerNote: 'A note.',
};
const people = Array.from({ length: 30 }, (_, i) => ({
  full_name: `Person ${i}`,
  employee_code: `FX-${i}`,
  onTimePresent: i,
  latePresent: i % 3,
  totalPresent: i + (i % 3),
  totalLeaves: i % 4,
  leavesGranted: i % 2,
  absentDays: i % 5,
  attendanceRate: 90,
}));

describe('Falchion Xeniaa stays as it was', () => {
  it('sends the same emails', () => {
    expect(renderBrandedEmailHtml(email)).toMatchSnapshot();
    expect(renderBrandedEmailText({ ...email, kicker: 'APPROVAL REQUIRED' })).toMatchSnapshot();
    expect([rfcFromHeader('A. Person'), rfcFromHeader('')]).toMatchSnapshot();
  });

  it('makes the same PDF report, byte for byte', async () => {
    const pdf = await generatePdfBlob({
      from: '2026-12-01',
      to: '2026-12-31',
      generatedAt: '31 Dec 2026, 10:00 am',
      summary: { attended: 1, onTime: 1, late: 0, open: 0, awaitingHr: 2, total: 1 },
      employeeSummaries: people,
    });
    const bytes = Buffer.from(await pdf.arrayBuffer());
    expect([bytes.length, createHash('sha256').update(bytes).digest('hex')]).toMatchSnapshot();
  });
});
