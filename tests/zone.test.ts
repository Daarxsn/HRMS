import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { indiaMinute } from '../client/src/lib/day-time';
import * as client from '../client/src/lib/zone';
import { attendanceFrom, attendanceFromSql } from '../server/src/people.mts';
import * as server from '../server/src/policy.mts';

describe.each([
  ['website', client.instantAt],
  ['API', server.instantAt],
])('a time on the company’s clock, in the %s', (_, instantAt) => {
  const at = (date: string, time: string, zone?: string) =>
    instantAt(date, time, zone).toISOString();

  it('is India’s for Falchion Xeniaa', () => {
    expect(at('2027-01-04', '09:00')).toBe('2027-01-04T03:30:00.000Z');
    expect(at('2027-01-04', '00:00')).toBe('2027-01-03T18:30:00.000Z');
    expect(at('2027-01-04', '09:00', 'Asia/Kolkata')).toBe('2027-01-04T03:30:00.000Z');
  });

  it('follows clock changes elsewhere', () => {
    expect(at('2027-07-05', '09:00', 'Europe/London')).toBe('2027-07-05T08:00:00.000Z');
    expect(at('2027-01-04', '09:00', 'Europe/London')).toBe('2027-01-04T09:00:00.000Z');
    // The clocks go forward at 01:00 on 28 March 2027 and back at 02:00 on 31 October.
    expect(at('2027-03-28', '00:30', 'Europe/London')).toBe('2027-03-28T00:30:00.000Z');
    expect(at('2027-03-28', '03:00', 'Europe/London')).toBe('2027-03-28T02:00:00.000Z');
    expect(at('2027-10-31', '09:00', 'Europe/London')).toBe('2027-10-31T09:00:00.000Z');
    expect(at('2027-03-14', '09:00', 'America/New_York')).toBe('2027-03-14T13:00:00.000Z');
    expect(at('2027-01-04', '09:00', 'Pacific/Auckland')).toBe('2027-01-03T20:00:00.000Z');
  });
});

describe('Falchion Xeniaa’s clock', () => {
  it('gives the same minute of the day as adding five and a half hours', () => {
    for (let time = Date.UTC(2026, 11, 30); time < Date.UTC(2027, 0, 2); time += 977_000)
      expect(indiaMinute(time)).toBe((Math.floor(time / 60000) + 330) % 1440);
  });
  it('is still called IST', () => expect(client.zoneLabel()).toBe('IST'));
  it('names other clocks by their offset', () => {
    expect(client.zoneLabel(new Date('2027-07-05T08:00:00Z'), 'Europe/London')).toMatch(
      /BST|GMT\+1/,
    );
  });
  it('counts someone from the day their account was made there', () => {
    expect(attendanceFrom({ created_at: '2026-12-30 18:29:00' })).toBe('2026-12-30');
    expect(attendanceFrom({ created_at: '2026-12-30 18:31:00' })).toBe('2026-12-31');
    expect(attendanceFromSql('e.')).toContain('e.created_at + INTERVAL 330 MINUTE');
  });
});

it('writes the time zone only in the company files', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const found = ['client/src', 'server/src'].flatMap((dir) =>
    (fs.readdirSync(path.join(root, dir), { recursive: true }) as string[])
      .filter(
        (file) => /\.(ts|tsx|mts)$/.test(file) && !/company\.m?ts$|pune-sky|seed\.ts/.test(file),
      )
      .flatMap((file) =>
        fs
          .readFileSync(path.join(root, dir, file), 'utf8')
          .split('\n')
          .filter(
            (line) =>
              !/^\s*(\/\/|\/?\*)/.test(line) && /Asia\/Kolkata|\+05:30|\b330\b|\bIST\b/.test(line),
          )
          .map((line) => `${file}: ${line.trim()}`),
      ),
  );
  expect(found).toEqual([]);
});
