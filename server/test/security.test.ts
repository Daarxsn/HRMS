import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import {
  accessFor,
  authCookieOptions,
  platformFor,
  signToken,
  parseDeviceName,
  rateLimitKey,
} from '../src/security.mts';
import { assertProductionConfiguration } from '../src/production-config.mts';

test('session cookie is HttpOnly, SameSite Lax and Secure in production', () => {
  const old = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    const options = authCookieOptions();
    assert.equal(options.httpOnly, true);
    assert.equal(options.secure, true);
    assert.equal(options.sameSite, 'lax');
    assert.equal(options.path, '/');
    assert.equal(options.maxAge, 8 * 60 * 60 * 1000);

    const thirtyDayOptions = authCookieOptions(true);
    assert.equal(thirtyDayOptions.maxAge, 30 * 24 * 60 * 60 * 1000);

    process.env.NODE_ENV = 'development';
    assert.equal(authCookieOptions().secure, false);
  } finally {
    if (old === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = old;
  }
});

test('signToken supports rememberMe 30-day persistence', () => {
  const user = { id: 'test-user-123', role: 'EMPLOYEE', user_type: 'EMPLOYEE', session_version: 2 };
  const standardToken = signToken(user, false, 'session-abc');
  const decodedStandard: any = jwt.decode(standardToken);
  assert.equal(decodedStandard.sub, 'test-user-123');
  assert.equal(decodedStandard.sid, 'session-abc');
  assert.equal(decodedStandard.remember_me, false);

  const persistentToken = signToken(user, true, 'session-xyz');
  const decodedPersistent: any = jwt.decode(persistentToken);
  assert.equal(decodedPersistent.sub, 'test-user-123');
  assert.equal(decodedPersistent.sid, 'session-xyz');
  assert.equal(decodedPersistent.remember_me, true);
  // Verify expiration is approximately 30 days ahead (within 60 seconds tolerance)
  const diffDays = (decodedPersistent.exp - decodedPersistent.iat) / (24 * 60 * 60);
  assert.equal(Math.round(diffDays), 30);
});

test('parseDeviceName extracts human-readable device tags from User-Agent', () => {
  assert.equal(
    parseDeviceName(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    ),
    'macOS · Chrome',
  );
  assert.equal(
    parseDeviceName(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
    ),
    'Windows · Edge',
  );
  assert.equal(
    parseDeviceName(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    ),
    'iOS · Safari',
  );
  assert.equal(parseDeviceName(''), 'Web Browser');
});

test('only the exact ADMIN/ADMIN pair receives administrator platform capabilities', () => {
  assert.equal(platformFor({ role: 'ADMIN', user_type: 'ADMIN' }), 'ADMIN');
  assert.equal(platformFor({ role: 'ADMIN', user_type: 'EMPLOYEE' }), 'PEOPLE');
  assert.equal(platformFor({ role: 'EMPLOYEE', user_type: 'ADMIN' }), 'PEOPLE');
  const mismatch = accessFor({ id: 'invalid', role: 'ADMIN', user_type: 'EMPLOYEE' });
  assert.equal(mismatch.platform, 'PEOPLE');
  assert.ok(!mismatch.capabilities.includes('admin_dashboard'));
});

test('production startup configuration rejects a missing or weak JWT secret', () => {
  assert.throws(
    () =>
      assertProductionConfiguration({
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://hrms.example.test',
        GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
      }),
    /Set a private JWT_SECRET of at least 32 bytes in production/,
  );
  assert.throws(
    () =>
      assertProductionConfiguration({
        NODE_ENV: 'production',
        JWT_SECRET: 'short-secret',
        APP_ORIGIN: 'https://hrms.example.test',
        GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
      }),
    /Set a private JWT_SECRET of at least 32 bytes in production/,
  );
});

test('production configuration requires portal origin and Google client id', () => {
  const strongSecret = 'production-secret-0123456789-abcdef';
  assert.throws(
    () =>
      assertProductionConfiguration({
        NODE_ENV: 'production',
        JWT_SECRET: strongSecret,
        GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
      }),
    /Set APP_ORIGIN to the exact production portal origin/,
  );
  assert.throws(
    () =>
      assertProductionConfiguration({
        NODE_ENV: 'production',
        JWT_SECRET: strongSecret,
        APP_ORIGIN: 'https://hrms.example.test',
      }),
    /Set GOOGLE_CLIENT_ID in production/,
  );
  assert.doesNotThrow(() =>
    assertProductionConfiguration({
      NODE_ENV: 'production',
      JWT_SECRET: strongSecret,
      APP_ORIGIN: 'https://hrms.example.test',
      GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
    }),
  );
  assert.doesNotThrow(() => assertProductionConfiguration({ NODE_ENV: 'development' }));
});

test('production on Firestore requires complete Firebase settings, and never quotes them', () => {
  const account = {
    project_id: 'fx-hrms',
    client_email: 'server@fx-hrms.iam.gserviceaccount.com',
    private_key: 'not-a-real-key',
  };
  const start = (firebase: Record<string, string | undefined>) => () =>
    assertProductionConfiguration({
      NODE_ENV: 'production',
      JWT_SECRET: 'production-secret-0123456789-abcdef',
      APP_ORIGIN: 'https://hrms.example.test',
      GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
      DATA_BACKEND: 'firestore',
      FIREBASE_PROJECT_ID: 'fx-hrms',
      FIREBASE_SERVICE_ACCOUNT: JSON.stringify(account),
      ...firebase,
    });
  assert.doesNotThrow(start({}));
  assert.throws(start({ FIREBASE_PROJECT_ID: undefined }), /Set FIREBASE_PROJECT_ID/);
  assert.throws(start({ FIREBASE_SERVICE_ACCOUNT: undefined }), /Set FIREBASE_SERVICE_ACCOUNT/);
  assert.throws(start({ FIREBASE_PROJECT_ID: 'another' }), /a different project/);
  assert.throws(start({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8085' }), /FIRESTORE_EMULATOR_HOST/);
  for (const broken of ['sekret-not-json', 'null', JSON.stringify({ private_key: 'sekret' })])
    assert.throws(start({ FIREBASE_SERVICE_ACCOUNT: broken }), (error: Error) => {
      assert.match(error.message, /must be the whole service-account JSON file/);
      assert.doesNotMatch(error.message, /sekret/);
      return true;
    });
});

test('only the chosen database has to be configured in production', () => {
  // A fresh process each time: these settings are read when the module loads.
  const load = (env: Record<string, string>) =>
    spawnSync(
      process.execPath,
      ['--experimental-strip-types', '-e', "import('./src/db.mts').then(() => process.exit(0))"],
      {
        cwd: new URL('..', import.meta.url),
        encoding: 'utf8',
        env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env },
      },
    );
  const mysql = load({ NODE_ENV: 'production' });
  assert.notEqual(mysql.status, 0);
  assert.match(mysql.stderr, /DB_NAME, DB_USER and DB_PASSWORD are required in production/);
  // Leftover MySQL settings must not stop a Firestore deployment either.
  const firestore = load({
    NODE_ENV: 'production',
    DATA_BACKEND: 'firestore',
    DB_SSL_MODE: 'VERIFY_CA',
  });
  assert.equal(firestore.status, 0, firestore.stderr);
  const typo = load({ DATA_BACKEND: 'Firestore' });
  assert.notEqual(typo.status, 0);
  assert.match(typo.stderr, /DATA_BACKEND must be mysql or firestore/);
});

test('rate limit buckets signed-in staff per person, everyone else per IP', () => {
  const officeIp = '203.0.113.7';
  const token = signToken({ id: 42, role: 'EMPLOYEE', user_type: 'EMPLOYEE' });
  assert.equal(rateLimitKey({ ip: officeIp, cookies: { fx_session: token } }), 'user:42');
  assert.equal(rateLimitKey({ ip: officeIp, cookies: {} }), `ip:${officeIp}`);
  const forged = jwt.sign({ sub: 42 }, 'x'.repeat(48), { issuer: 'falchion-xeniaa' });
  assert.equal(rateLimitKey({ ip: officeIp, cookies: { fx_session: forged } }), `ip:${officeIp}`);
});
