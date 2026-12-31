import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Another company's copy must never show Falchion's name, so it is written only in the company files.
const root = path.resolve(import.meta.dirname, '..');
const files = ['client/src', 'server/src'].flatMap((dir) =>
  (fs.readdirSync(path.join(root, dir), { recursive: true }) as string[])
    .filter((file) => /\.(ts|tsx|mts)$/.test(file))
    .map((file) => `${dir}/${file.replaceAll('\\', '/')}`),
);
const exempt = [
  'client/src/lib/company.ts',
  'server/src/company.mts',
  'server/src/seed.ts', // test data
  'client/src/app/(admin)/admin/lab/LabClient.tsx', // development only
  'client/src/app/(auth)/login/', // Falchion's own sign-in screen
  'client/src/components/ui/IconLogo.tsx', // the logo on that screen
  'client/src/lib/pune-sky.ts', // the window on that screen
];
// Names only the system sees. Changing the issuer would sign everybody out.
const internal =
  /issuer: 'falchion-xeniaa'|service: 'falchion-xeniaa-api'|lockName = 'falchion_xeniaa_schema_migration'|DB_NAME \|\| 'falchion_xeniaa'/;

const linesWith = (pattern: RegExp) =>
  files
    .filter((file) => !exempt.some((start) => file.startsWith(start)))
    .flatMap((file) =>
      fs
        .readFileSync(path.join(root, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ''))
        .split('\n')
        .map((line, i) => ({
          at: `${file}:${i + 1}`,
          line: line.replace(/(^|\s)\/\/.*$/, '').replaceAll('isFalchion', ''),
        }))
        .filter(({ line }) => pattern.test(line) && !internal.test(line))
        .map(({ at, line }) => `${at} ${line.trim()}`),
    );

describe('what belongs to one company', () => {
  it('finds the files it is meant to read', () => expect(files.length).toBeGreaterThan(150));
  it('has the name only in the company files', () =>
    expect(linesWith(/falchion|xeniaa|fxcoworks/i)).toEqual([]));
  it('has the city only in the company files', () => expect(linesWith(/\bpune\b/i)).toEqual([]));
});
