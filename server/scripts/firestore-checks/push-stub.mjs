// Loaded into the test API (NODE_OPTIONS=--import) so phone alerts are written to PUSH_LOG instead of
// being sent to Google, Apple or Mozilla (one file per API: PUSH_LOG plus its port). The app itself has no switch for this.
import fs from 'node:fs';
import https from 'node:https';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';

const HOSTS =
  /^(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com)$/;
const real = https.request;
https.request = function request(options, ...rest) {
  const host = options?.hostname || options?.host;
  if (!HOSTS.test(host || '')) return real.call(this, options, ...rest);
  const callback = rest.find((a) => typeof a === 'function');
  const chunks = [];
  const req = new EventEmitter();
  req.setTimeout = () => req;
  req.destroy = () => req;
  req.write = (chunk) => chunks.push(Buffer.from(chunk));
  req.end = (chunk) => {
    if (chunk) req.write(chunk);
    const path = options.path || options.pathname;
    fs.appendFileSync(
      `${process.env.PUSH_LOG}.${process.env.PORT}`,
      `${JSON.stringify({
        path,
        ttl: options.headers.TTL,
        signed: /^vapid t=/.test(options.headers.Authorization || ''),
        body: Buffer.concat(chunks).toString('base64url'),
      })}\n`,
    );
    const res = new PassThrough();
    res.statusCode = path.includes('gone') ? 410 : path.includes('broken') ? 500 : 201;
    res.headers = {};
    setImmediate(() => {
      callback?.(res);
      req.emit('response', res);
      res.end();
    });
  };
  return req;
};
