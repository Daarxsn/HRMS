import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { pool } from './db.mts';
import { dataBackend, pingFirestore } from './store/firestore.mts';
import { errorHandler } from './validate.mts';
import { rateLimitKey } from './security.mts';
import authRoutes from './routes/auth.mts';
import attendanceRoutes from './routes/attendance.mts';
import leaveRoutes from './routes/leave.mts';
import workplaceRoutes from './routes/workplace.mts';
import adminRoutes from './routes/admin.mts';
import accountRoutes from './routes/account.mts';
import enterpriseRoutes from './routes/enterprise.mts';
import monthRoutes from './routes/months.mts';
import askRoutes from './routes/ask.mts';
import ruleRoutes from './routes/rules.mts';
import { getObjectStorageReadiness } from './object-storage.mts';
import { assertProductionConfiguration } from './production-config.mts';
import emailOutboxRoutes from './email-outbox-routes.mts';
import timerRoutes from './timer-routes.mts';
import { company, serviceName } from './company.mts';

const app = express();
const APP_VERSION = process.env.APP_VERSION || '1.0.0';
const BUILD_SHA =
  process.env.BUILD_SHA ||
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.GITHUB_SHA ||
  (process.env.NODE_ENV === 'production' ? 'production-unversioned' : 'development');
const startedAt = Date.now();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDistCandidates = [
  path.resolve(process.cwd(), 'client/dist'),
  path.resolve(__dirname, '../../client/dist'),
  path.resolve(__dirname, '../../../client/dist'),
];
const clientDistPath =
  clientDistCandidates.find((dir) => fs.existsSync(dir)) || clientDistCandidates[0];
const logProcessFailure = (type: string, error: unknown) => {
  console.error(
    JSON.stringify({
      type,
      error: String((error as any)?.stack || (error as any)?.message || error),
    }),
  );
};
process.on('uncaughtException', (error) => logProcessFailure('uncaught_exception', error));
process.on('unhandledRejection', (error) => logProcessFailure('unhandled_rejection', error));
app.disable('x-powered-by');
// Trust the forwarded client IP on Vercel, which overwrites X-Forwarded-For at its edge,
// or when explicitly configured via TRUST_PROXY for container / reverse-proxy deployments.
const trustProxyConfig = process.env.TRUST_PROXY
  ? process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1'
    ? 1
    : Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY
  : process.env.VERCEL === '1'
    ? 1
    : false;
app.set('trust proxy', trustProxyConfig);
assertProductionConfiguration(process.env);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  next();
});
function normalizeOrigin(value: string) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    )
      return '';
    return parsed.origin;
  } catch {
    return '';
  }
}
const allowedOrigins = new Set(
  (process.env.APP_ORIGIN || 'http://localhost:3000')
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean),
);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(normalizeOrigin(origin))) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  }),
);
app.use((req, res, next) => {
  const supplied = req.get('X-Request-ID');
  const requestId =
    supplied && /^[A-Za-z0-9._:-]{1,100}$/.test(supplied) ? supplied : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-ID', requestId);
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    console.log(
      JSON.stringify({
        type: 'http_request',
        request_id: requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        duration_ms: Number(durationMs.toFixed(2)),
      }),
    );
  });
  next();
});
// Give browser E2E runs room to exercise repeated navigation across desktop/mobile viewports.
// This override is accepted only for an isolated, seeded non-production test environment.
const isolatedE2E =
  process.env.NODE_ENV !== 'production' &&
  process.env.HRMS_TEST_SEED_ENABLED === 'true' &&
  process.env.DEMO_AUTH_ENABLED === 'true';
const requestedE2EApiLimit = Number(process.env.HRMS_E2E_API_RATE_LIMIT || 0);
const apiRequestLimit =
  isolatedE2E &&
  Number.isSafeInteger(requestedE2EApiLimit) &&
  requestedE2EApiLimit >= 600 &&
  requestedE2EApiLimit <= 5000
    ? requestedE2EApiLimit
    : 600;
// Cookies are parsed first so the limiter can bucket signed-in staff per person, not per office IP.
app.use(cookieParser());
app.use(
  '/api',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: apiRequestLimit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: rateLimitKey,
  }),
);
app.use('/api', (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const origin = req.get('Origin');
  if (origin && !allowedOrigins.has(normalizeOrigin(origin)))
    return res
      .status(403)
      .json({ error: `This request did not come from the ${company.name} portal.` });
  next();
});
app.use(express.json({ limit: '100kb', strict: true }));
// Keep production authentication throttling strict. The elevated override is accepted
// only for the isolated, seeded demo/E2E environment and is capped to prevent abuse.
const requestedE2EAuthLimit = Number(process.env.HRMS_E2E_AUTH_RATE_LIMIT || 0);
const authRequestLimit =
  isolatedE2E &&
  Number.isSafeInteger(requestedE2EAuthLimit) &&
  requestedE2EAuthLimit >= 40 &&
  requestedE2EAuthLimit <= 3000
    ? requestedE2EAuthLimit
    : 40;
// GET /auth/me is the session check the client runs on every full page load. Staff behind one office IP
// share this bucket, so counting it here would lock people out; it still falls under the general /api limiter.
// Only failed requests count, so a morning of normal sign-ins from the office cannot use up the bucket.
app.use(
  '/api/auth',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: authRequestLimit,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    skip: (req) => req.method === 'GET' && req.path === '/me',
  }),
);
const healthPayload = (res, payload, status = 200) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(payload);
};
const pingDatabase = () => (dataBackend === 'firestore' ? pingFirestore() : pool.query('SELECT 1'));
app.get('/api/health/live', (req, res) =>
  healthPayload(res, {
    status: 'ok',
    service: serviceName(),
    version: APP_VERSION,
    build: BUILD_SHA,
    uptime_seconds: Math.floor((Date.now() - startedAt) / 1000),
  }),
);
app.get('/api/health/ready', async (req, res) => {
  let database = 'ok';
  try {
    await pingDatabase();
  } catch {
    database = 'unavailable';
  }
  const storage = getObjectStorageReadiness();
  const outboxRunnerConfigured =
    process.env.VERCEL !== '1' || String(process.env.EMAIL_OUTBOX_CRON_SECRET || '').length >= 32;
  const ready = database === 'ok' && storage.status === 'PASS' && outboxRunnerConfigured;
  healthPayload(
    res,
    {
      status: ready ? 'ok' : 'unavailable',
      service: serviceName(),
      version: APP_VERSION,
      build: BUILD_SHA,
      database,
      private_object_storage: storage.status === 'PASS' ? 'configured' : 'not_configured',
      email_outbox_runner: outboxRunnerConfigured ? 'configured' : 'not_configured',
      uptime_seconds: Math.floor((Date.now() - startedAt) / 1000),
    },
    ready ? 200 : 503,
  );
});
app.get('/api/health', async (req, res) => {
  try {
    await pingDatabase();
    healthPayload(res, {
      status: 'ok',
      service: serviceName(),
      version: APP_VERSION,
      build: BUILD_SHA,
      database: 'ok',
      uptime_seconds: Math.floor((Date.now() - startedAt) / 1000),
    });
  } catch {
    healthPayload(
      res,
      {
        status: 'unavailable',
        service: serviceName(),
        version: APP_VERSION,
        build: BUILD_SHA,
        database: 'unavailable',
      },
      503,
    );
  }
});
app.use('/api/auth', authRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/leave', leaveRoutes);
app.use('/api', workplaceRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/account', accountRoutes);
app.use('/api/internal/email-outbox', emailOutboxRoutes);
app.use('/api/internal/timer', timerRoutes);
app.use('/api/enterprise', enterpriseRoutes);
app.use('/api/months', monthRoutes);
app.use('/api/ask', askRoutes);
app.use('/api/rules', ruleRoutes);
if (fs.existsSync(clientDistPath)) {
  app.use(
    express.static(clientDistPath, {
      index: false,
      maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
    }),
  );
}

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'That API route was not found.', requestId: req.requestId });
});

app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  if (req.path.startsWith('/api')) return next();
  const indexPath = path.join(clientDistPath, 'index.html');
  if (fs.existsSync(indexPath)) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    return res.sendFile(indexPath);
  }
  next();
});

app.use((req, res) => {
  if (req.path.startsWith('/api')) {
    return res
      .status(404)
      .json({ error: 'That API route was not found.', requestId: req.requestId });
  }
  const indexPath = path.join(clientDistPath, 'index.html');
  if (req.method === 'GET' && fs.existsSync(indexPath)) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    return res.sendFile(indexPath);
  }
  return res.status(404).json({ error: 'That route was not found.', requestId: req.requestId });
});
app.use(errorHandler);

export default app;

// Vercel imports the Express application as a function. Local development and
// container deployments retain the listener and graceful shutdown behavior.
if (process.env.VERCEL !== '1' && process.env.NODE_ENV !== 'test') {
  const port = Number(process.env.PORT || 8080);
  const server = app.listen(port, () =>
    console.log(
      JSON.stringify({
        type: 'server_started',
        service: serviceName(),
        port,
        node_env: process.env.NODE_ENV || 'development',
      }),
    ),
  );
  server.requestTimeout = 30000;
  server.headersTimeout = 35000;
  server.keepAliveTimeout = 5000;
  server.maxRequestsPerSocket = 1000;
  let shuttingDown = false;
  const stop = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(JSON.stringify({ type: 'server_shutdown', signal }));
    const force = setTimeout(() => process.exit(1), 10000);
    (force as any).unref?.();
    server.close(async () => {
      try {
        await pool.end();
        clearTimeout(force);
        process.exit(0);
      } catch (error) {
        console.error(
          JSON.stringify({ type: 'server_shutdown_error', error: String(error?.message || error) }),
        );
        process.exit(1);
      }
    });
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}
