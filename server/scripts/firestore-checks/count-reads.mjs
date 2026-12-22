// Preload for a test API: counts the document reads Firestore would bill, which the emulator does
// not report. Reading READS_PORT returns the count since the last call and resets it.
//   READS_PORT=3299 node --import ./scripts/firestore-checks/count-reads.mjs --experimental-strip-types src/index.mts
// Billing: one read per document returned (or looked up and missing), one for a query that finds
// nothing, and one per 1,000 entries counted by an aggregate, at least one.
import http from 'node:http';
import { createRequire } from 'node:module';
const { Firestore } = createRequire(import.meta.url)('@google-cloud/firestore');

let reads = 0;
const original = Firestore.prototype.requestStream;
Firestore.prototype.requestStream = async function (method, ...rest) {
  const stream = await original.call(this, method, ...rest);
  if (!['runQuery', 'batchGetDocuments', 'runAggregationQuery'].includes(method)) return stream;
  let returned = 0;
  const emit = stream.emit;
  stream.emit = function (event, data, ...more) {
    if (event === 'data') {
      if (method === 'runQuery' && data.document) returned += 1;
      if (method === 'batchGetDocuments' && (data.found || data.missing)) returned += 1;
      if (method === 'runAggregationQuery' && data.result)
        for (const v of Object.values(data.result.aggregateFields))
          returned += Math.ceil(Number(v.integerValue || 0) / 1000);
    }
    if (event === 'end') {
      reads += Math.max(returned, 1);
      returned = 0;
    }
    return emit.call(this, event, data, ...more);
  };
  return stream;
};

http
  .createServer((_req, res) => {
    res.end(JSON.stringify({ reads }));
    reads = 0;
  })
  .listen(Number(process.env.READS_PORT), '127.0.0.1');
