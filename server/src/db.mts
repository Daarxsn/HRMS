import mysql from 'mysql2/promise';
import { dataBackend } from './store/firestore.mts';

// On Firestore the pool is created but never connects, so its production requirements do not apply;
// production-config.mts checks the Firebase settings instead.
const production = process.env.NODE_ENV === 'production' && dataBackend === 'mysql';
// On Vercel every warm function instance holds its own pool, so the per-instance default is
// kept small: total connections against the managed database are limit x instance count.
const serverless = process.env.VERCEL === '1';
const connectionLimit = Number(process.env.DB_CONNECTION_LIMIT || (serverless ? 2 : 10));
const maxIdle = Number(process.env.DB_MAX_IDLE || (serverless ? 1 : connectionLimit));

if (!Number.isInteger(connectionLimit) || connectionLimit < 1 || connectionLimit > 50)
  throw new Error('DB_CONNECTION_LIMIT must be an integer between 1 and 50.');
if (!Number.isInteger(maxIdle) || maxIdle < 1 || maxIdle > connectionLimit)
  throw new Error('DB_MAX_IDLE must be an integer between 1 and DB_CONNECTION_LIMIT.');

const sslCa = process.env.DB_SSL_CA?.replace(/\\n/g, '\n').trim() || '';
// REQUIRED encrypts but does not authenticate the server, so prefer full verification
// whenever a CA is available. Supply DB_SSL_CA in production to get it.
const sslMode = String(
  process.env.DB_SSL_MODE || (production ? (sslCa ? 'VERIFY_CA' : 'REQUIRED') : ''),
)
  .trim()
  .toUpperCase();
if (production && !['', 'REQUIRED', 'VERIFY_CA'].includes(sslMode)) {
  throw new Error('DB_SSL_MODE must be REQUIRED or VERIFY_CA in production.');
}
if (production && sslMode === 'VERIFY_CA' && !sslCa) {
  throw new Error('DB_SSL_CA is required when DB_SSL_MODE=VERIFY_CA.');
}
const sslConfig =
  sslMode === 'REQUIRED'
    ? { rejectUnauthorized: false, minVersion: 'TLSv1.2' }
    : sslMode === 'VERIFY_CA'
      ? { ca: sslCa, rejectUnauthorized: true, minVersion: 'TLSv1.2' }
      : undefined;

if (production && sslMode === 'REQUIRED')
  console.warn(
    JSON.stringify({
      type: 'db_tls_unverified',
      message:
        'Database TLS is encrypted but the server certificate is not verified. Set DB_SSL_CA to enable VERIFY_CA.',
    }),
  );
const config = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'falchion_xeniaa',
  waitForConnections: true,
  connectionLimit,
  maxIdle,
  idleTimeout: 60000,
  // mysql2 rejects immediately once the wait queue is full, so a short queue turned any
  // concurrency burst into hard 500s. Queue generously and let back-pressure show up as latency.
  queueLimit: Math.max(100, connectionLimit * 20),
  connectTimeout: 10000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  timezone: 'Z',
  dateStrings: true,
  namedPlaceholders: true,
  ...(sslConfig ? { ssl: sslConfig } : {}),
  ...(process.env.DB_SOCKET_PATH ? { socketPath: process.env.DB_SOCKET_PATH } : {}),
};

if (production && (!process.env.DB_NAME || !process.env.DB_USER || !process.env.DB_PASSWORD))
  throw new Error('DB_NAME, DB_USER and DB_PASSWORD are required in production.');

function sanitizeParams(values: any): any {
  if (!values || typeof values !== 'object') return values;
  if (Array.isArray(values)) {
    return values.map((v) => (v === undefined ? null : v));
  }
  const sanitized: Record<string, any> = {};
  for (const [k, v] of Object.entries(values)) {
    sanitized[k] = v === undefined ? null : v;
  }
  return sanitized;
}

export const pool = mysql.createPool(config);
export const query = async (sql: string, values: any = {}): Promise<any> => {
  const [rows] = await pool.execute(sql, sanitizeParams(values));
  return rows;
};
const transactionRetries = Number(process.env.DB_TRANSACTION_RETRIES || 2);
if (!Number.isInteger(transactionRetries) || transactionRetries < 0 || transactionRetries > 5)
  throw new Error('DB_TRANSACTION_RETRIES must be an integer between 0 and 5.');

const transientTransactionErrors = new Set([
  'ER_LOCK_DEADLOCK',
  '1213',
  'ER_LOCK_WAIT_TIMEOUT',
  '1205',
  'PROTOCOL_CONNECTION_LOST',
  'ECONNRESET',
  'ETIMEDOUT',
  'SQLITE_BUSY',
]);

const isTransientError = (err: any) => {
  if (!err) return false;
  if (transientTransactionErrors.has(err.code) || transientTransactionErrors.has(String(err.errno)))
    return true;
  const msg = String(err.message || '').toUpperCase();
  return (
    msg.includes('DEADLOCK') || msg.includes('LOCK WAIT TIMEOUT') || msg.includes('SQLITE_BUSY')
  );
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const transaction = async (fn: (connection: any) => Promise<any>): Promise<any> => {
  for (let attempt = 0; attempt <= transactionRetries; attempt += 1) {
    const connection = await pool.getConnection();
    const origExecute = connection.execute.bind(connection);
    connection.execute = (sql: any, values: any) => origExecute(sql, sanitizeParams(values));
    let inTransaction = false;
    try {
      await connection.beginTransaction();
      inTransaction = true;
      const result = await fn(connection);
      await connection.commit();
      inTransaction = false;
      return result;
    } catch (error: any) {
      if (inTransaction) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error(
            JSON.stringify({
              type: 'transaction_rollback_error',
              error: String((rollbackError as any)?.message || rollbackError),
            }),
          );
        }
      }
      const retryable = isTransientError(error) && attempt < transactionRetries;
      if (!retryable) throw error;
      const delay = Math.round(50 * 2 ** attempt + Math.random() * 30);
      console.warn(
        JSON.stringify({
          type: 'transaction_retry',
          attempt: attempt + 1,
          code: error.code || error.errno,
          delay_ms: delay,
        }),
      );
      await sleep(delay);
    } finally {
      connection.release();
    }
  }
  throw new Error('Transaction could not be completed.');
};
