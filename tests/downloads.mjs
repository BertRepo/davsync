import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {sync} from '../host/sync.mjs';

await fs.mkdir('.test-data', {recursive:true});
const dir = await fs.mkdtemp('.test-data/downloads-');
const url = 'https://example.org/c/';
const file = `${dir}/snapshot.json`;
let version = 1, active = 0, peak = 0, fail = false;
async function request(url, {method, signal}) {
  if (method === 'REPORT') {
    const rows = Array.from({length:260}, (_,i) => `<response><href>/c/${i}</href><propstat><prop><getetag>"v${version}"</getetag></prop><status>HTTP/1.1 200 OK</status></propstat></response>`);
    return {status:207, body:Buffer.from(`<multistatus xmlns="DAV:"><sync-token>${version}</sync-token>${rows.join('')}</multistatus>`)};
  }
  active++;
  peak = Math.max(active,peak);
  try {
    if (fail && url.pathname === '/c/1') return {status:412};
    await delay(2, null, {signal});
    return {status:200, etag:`"v${version}"`, body:Buffer.from(url.pathname)};
  } finally { active--; }
}
const options = {request, concurrency:3};
const first = await sync(url,dir,options);
assert.equal(first.requests,261);
assert.equal(peak,3);
const cache = await sync(url,dir,options);
assert.equal(cache.reused,260);
assert.equal(cache.requests,1);
const snapshot = await fs.readFile(file);
version++;
for (const limits of [{maxBytes:1}, {maxRequests:256}, {maxDownloads:259}]) {
  await assert.rejects(sync(url,dir,{...options,...limits}),{code:'LIMIT'});
  assert.deepEqual(await fs.readFile(file),snapshot);
}
const ctl = new AbortController();
await assert.rejects(sync(url,dir,{...options, signal:ctl.signal,onProgress:e=>{
  if (e.completed === 2) ctl.abort();
}}),{name:'AbortError'});
assert.equal(active,0);
assert.deepEqual(await fs.readFile(file),snapshot);
fail = true;
await assert.rejects(sync(url,dir,options),{code:'CONFLICT'});
assert.equal(active,0);
assert.deepEqual(await fs.readFile(file),snapshot);
console.log('Bounded downloads, reuse, cancellation and rollback passed');
