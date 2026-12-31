import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { generatePdfBlob, loadLogo, readLogo } from '../client/src/lib/pdf-report';
import manifest from '../client/src/app/manifest';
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

const report = {
  from: '2026-12-01',
  to: '2026-12-31',
  generatedAt: '31 Dec 2026, 10:00 am',
  summary: { attended: 1, onTime: 1, late: 0, open: 0, awaitingHr: 2, total: 1 },
  employeeSummaries: people,
};

describe('Falchion Xeniaa stays as it was', () => {
  it('sends the same emails', () => {
    expect(renderBrandedEmailHtml(email)).toMatchSnapshot();
    expect(renderBrandedEmailText({ ...email, kicker: 'APPROVAL REQUIRED' })).toMatchSnapshot();
    expect([rfcFromHeader('A. Person'), rfcFromHeader('')]).toMatchSnapshot();
  });

  it('makes the same PDF report, byte for byte', async () => {
    const logo = fs.readFileSync(
      `${import.meta.dirname}/../client/public/brands/falchion/report.jpg`,
    );
    const pdf = generatePdfBlob(report, readLogo(new Uint8Array(logo)));
    const bytes = Buffer.from(await pdf.arrayBuffer());
    expect([bytes.length, createHash('sha256').update(bytes).digest('hex')]).toMatchSnapshot();
  });

  it('still makes a report when the logo cannot be read', async () => {
    expect(readLogo(new Uint8Array([1, 2, 3]))).toBeNull();
    const text = await generatePdfBlob(report, null).text();
    expect(text).toContain('(Falchion Xeniaa) Tj');
    expect(text).not.toContain('/Logo');
  });

  it('does not wait for a logo that never arrives', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('too slow'))),
      )) as typeof fetch;
    try {
      expect(await loadLogo(20)).toBeNull();
    } finally {
      globalThis.fetch = real;
    }
  }, 2000);

  it('installs under the same name and colours', () => {
    expect(manifest()).toEqual({
      name: 'Falchion Xeniaa People',
      short_name: 'Falchion People',
      description: 'Attendance, leave and workplace portal',
      start_url: '/',
      display: 'standalone',
      display_override: ['window-controls-overlay', 'standalone'],
      background_color: '#F4F4F5',
      theme_color: '#931314',
      icons: [
        { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    });
  });
});
