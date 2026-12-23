import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import {
  deleteObject,
  getObjectStorageReadiness,
  readObject,
  saveObject,
} from '../src/object-storage.mts';

test('private local storage round-trips bytes and deletes objects', async () => {
  const key = 'step4-test/' + randomUUID() + '.bin';
  const contents = Buffer.from('private-document-test-content');
  try {
    await saveObject(key, contents, 'application/octet-stream');
    const result = await readObject(key);
    assert.equal(result.kind, 'buffer');
    if (result.kind === 'buffer') assert.deepEqual(result.buffer, contents);
  } finally {
    await deleteObject(key);
  }
  await assert.rejects(
    () => readObject(key),
    (error: any) => error.status === 404,
  );
});

test('private object keys reject traversal and absolute paths', async () => {
  for (const key of ['../outside', '/absolute/path', 'one/../two', 'one//two', 'one\\\\two', '.']) {
    await assert.rejects(
      () => saveObject(key, Buffer.from('x'), 'text/plain'),
      (error: any) => error.status === 400,
    );
  }
});

/** Runs with these environment variables, undefined meaning unset, and puts the old ones back. */
async function withEnv(values: Record<string, string | undefined>, run: () => Promise<void>) {
  const apply = (entries: Record<string, string | undefined>) => {
    for (const [name, value] of Object.entries(entries))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  };
  const old = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  apply(values);
  try {
    await run();
  } finally {
    apply(old);
  }
}

test('a linked Blob store without a token is used through the identity of the deployment', async () => {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const identity = [part({ alg: 'none' }), part({ iat: now, exp: now + 3600 }), 'test'].join('.');
  const seen: any[] = [];
  const blob = createServer((req, res) => {
    seen.push(req.headers);
    req.resume().on('end', () => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ url: 'https://example.test/a', pathname: 'a' }));
    });
  });
  await new Promise<void>((resolve) => blob.listen(0, '127.0.0.1', resolve));
  try {
    await withEnv(
      {
        NODE_ENV: 'production',
        VERCEL: '1',
        BLOB_READ_WRITE_TOKEN: undefined,
        BLOB_STORE_ID: 'store_teststore',
        VERCEL_OIDC_TOKEN: identity,
        VERCEL_BLOB_API_URL: `http://127.0.0.1:${(blob.address() as any).port}`,
      },
      async () => {
        assert.equal(getObjectStorageReadiness().status, 'PASS');
        await saveObject('step4-test/linked.bin', Buffer.from('x'), 'text/plain');
      },
    );
    assert.equal(seen.length, 1);
    assert.equal(seen[0].authorization, `Bearer ${identity}`);
    assert.ok(JSON.stringify(seen[0]).includes('teststore'), 'names the linked store');
  } finally {
    blob.close();
  }
});

test('a Blob store id alone is not enough outside Vercel', () =>
  withEnv(
    {
      NODE_ENV: 'production',
      VERCEL: undefined,
      BLOB_READ_WRITE_TOKEN: undefined,
      BLOB_STORE_ID: 'store_teststore',
    },
    async () => assert.equal(getObjectStorageReadiness().status, 'FAIL'),
  ));

test('production private Blob operations fail closed when the token is absent', async () => {
  const old = {
    nodeEnv: process.env.NODE_ENV,
    vercel: process.env.VERCEL,
    token: process.env.BLOB_READ_WRITE_TOKEN,
  };
  try {
    process.env.NODE_ENV = 'production';
    process.env.VERCEL = '1';
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_STORE_ID;
    const readiness = getObjectStorageReadiness();
    assert.equal(readiness.status, 'FAIL');
    assert.equal(readiness.provider, 'vercel-blob-private');
    await assert.rejects(
      () => saveObject('step4-test/no-token.bin', Buffer.from('x'), 'text/plain'),
      (error: any) => error.status === 503 && error.code === 'OBJECT_STORAGE_NOT_CONFIGURED',
    );
    await assert.rejects(
      () => readObject('step4-test/no-token.bin'),
      (error: any) => error.status === 503 && error.code === 'OBJECT_STORAGE_NOT_CONFIGURED',
    );
  } finally {
    if (old.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = old.nodeEnv;
    if (old.vercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = old.vercel;
    if (old.token === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = old.token;
  }
});

test('private Blob readiness never serializes the credential', () => {
  const old = {
    nodeEnv: process.env.NODE_ENV,
    vercel: process.env.VERCEL,
    token: process.env.BLOB_READ_WRITE_TOKEN,
  };
  try {
    process.env.NODE_ENV = 'production';
    process.env.VERCEL = '1';
    process.env.BLOB_READ_WRITE_TOKEN = 'step4-dummy-secret-token';
    const readiness = getObjectStorageReadiness();
    assert.equal(readiness.status, 'PASS');
    assert.equal(JSON.stringify(readiness).includes('step4-dummy-secret-token'), false);
  } finally {
    if (old.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = old.nodeEnv;
    if (old.vercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = old.vercel;
    if (old.token === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = old.token;
  }
});
