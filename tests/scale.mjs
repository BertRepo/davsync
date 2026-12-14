import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {sync, transport} from '../host/sync.mjs';

process.env.DAVSYNC_USER = 'demo';
process.env.DAVSYNC_PASSWORD = 'test-only';
const name = `scale-${Date.now()}`;
const url = `http://127.0.0.1:18542/demo/${name}/`;
const dir = `.test-data/${name}`;
const timeoutMs = process.platform === 'win32' ? 180000 : 15000;
const file = `${dir}/snapshot.json`;
const read = async () => JSON.parse(await fs.readFile(file));
const event = (id, version) => `BEGIN:VEVENT\r\nUID:scale-${id}\r\nDTSTAMP:20261001T000000Z\r\nDTSTART:20261002T000000Z\r\nSUMMARY:item ${id} v${version}\r\nEND:VEVENT\r\n`;
const calendar = events => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//DavSync//EN\r\n${events}END:VCALENDAR\r\n`;
const put = (target, events) => transport(target, {method:'PUT', headers:{'Content-Type':'text/calendar'}, body:calendar(events)});
const seed = Array.from({length:1000}, (_,i) => event(i, 1)).join('');
// Bulk import is server setup and can take longer than a sync request.
const imported = await fetch(url, {method:'PUT', headers:{
  Authorization:'Basic '+Buffer.from('demo:test-only').toString('base64'),
  'Content-Type':'text/calendar',
}, body:calendar(seed), signal:AbortSignal.timeout(180000)});
assert.equal(imported.status, 201);
async function measure(label, downloads, reused, full) {
  const start = performance.now();
  const result = await sync(url,dir,{timeoutMs});
  console.log(label, Math.round(performance.now()-start), 'ms', result.requests, 'requests', result.downloaded, 'GETs', result.reused, 'reused');
  assert.equal(result.resources,1000);
  assert.equal(result.downloaded,downloads);
  assert.equal(result.reused,reused);
  assert.equal(result.full,full);
  assert.ok(result.token);
}
try {
  await measure('initial',1000,0,true);
  const initial = await read();
  const rows = initial.resources.map(r => ({...r, id:Number(/UID:scale-(\d+)/.exec(Buffer.from(r.body,'base64').toString())[1])}));
  assert.equal(new Set(rows.map(r=>r.id)).size,1000);
  async function update(i) {
    assert.equal((await put(new URL(rows[i].href,url), event(rows[i].id,2))).status,204);
  }
  await update(0);
  await update(1);
  await update(2);
  const before = await fs.readFile(file);
  await assert.rejects(sync(url,dir,{maxRequests:3,timeoutMs}),{code:'LIMIT'});
  assert.deepEqual(await fs.readFile(file),before);
  await measure('incremental',3,0,false);
  const current = await read();
  current.token = 'http://radicale.org/ns/sync/expired-not-a-real-token';
  await fs.writeFile(file,JSON.stringify(current));
  await update(3);
  await measure('recovery',1,999,true);
  const recovered = await read();
  const content = new Map(recovered.resources.map(r=>[r.href, r.body]));
  for (const [i,row] of rows.entries()) {
    const body = content.get(row.href);
    if (i<4) assert.ok(Buffer.from(body,'base64').toString().includes(`SUMMARY:item ${row.id} v2`));
    else assert.equal(body,row.body);
  }
  await measure('unchanged',0,0,false);
} catch (error) {
  console.error('Scale test failed',error);
  throw error;
} finally {
  await transport(url,{method:'DELETE',timeoutMs:180000});
}
