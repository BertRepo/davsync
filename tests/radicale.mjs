import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {sync,conditional,transport} from '../host/sync.mjs';
const base=process.env.CALDAV_URL||process.env.RADICALE_URL||'http://127.0.0.1:18532';
process.env.DAVSYNC_USER='demo';process.env.DAVSYNC_PASSWORD='test-only';
const name='run-'+Date.now(), collection=`${base}/demo/${name}/`, store=`.test-data/${name}`;
const ics=(uid,summary)=>Buffer.from(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//DavSync Test//EN\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20260101T000000Z\r\nDTSTART:20261210T120000Z\r\nSUMMARY:${summary}\r\nSEQUENCE:0\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
const req=async(method,url,body,headers={})=>transport(url,{method,body,headers});
let r=await req('MKCALENDAR',collection,"<C:mkcalendar xmlns:C='urn:ietf:params:xml:ns:caldav'><D:set xmlns:D='DAV:'><D:prop><D:displayname>DavSync test</D:displayname></D:prop></D:set></C:mkcalendar>",{'Content-Type':'application/xml'});
assert.equal(r.status,201,'MKCALENDAR');
try {
  const a=collection+'a.ics', b=collection+'b.ics';
  assert.equal((await req('PUT',a,ics('a','initial'),{'Content-Type':'text/calendar'})).status,201);
  assert.equal((await req('PUT',b,ics('b','delete me'),{'Content-Type':'text/calendar'})).status,201);
  if (process.env.DAVSYNC_TEST_CLIENT === '1') {
    const live = spawnSync('moon', ['-C','examples/live','run','.','--target','js','--target-dir',path.resolve('_build/live')], {
      encoding:'utf8', env:{...process.env,DAVSYNC_COLLECTION:collection}, timeout:90000,
    });
    assert.equal(live.status, 0, live.stderr);
    assert.match(live.stdout, /round=1 full=true resources=2 requests=3 downloaded=2/);
    assert.match(live.stdout, /round=2 full=false resources=2 requests=1 downloaded=0/);
    console.log(live.stdout);
  }
  const first=await sync(collection,store);assert.equal(first.resources,2);assert.equal(first.full,true);assert.ok(first.token);
  let snapshot=JSON.parse(await fs.readFile(path.join(store,'snapshot.json')));
  const old=snapshot.resources.find(r=>r.href.endsWith('/a.ics'));
  const raw=await req('GET',a);assert.deepEqual(Buffer.from(old.body,'base64'),raw.body);
  await req('PUT',a,ics('a','updated by another client'),{'Content-Type':'text/calendar'});
  await req('DELETE',b);
  const conflict=await conditional('PUT',a,old.etag,ics('a','should not win'));assert.equal(conflict.conflict,true);
  const conflictDelete=await conditional('DELETE',a,old.etag);assert.equal(conflictDelete.conflict,true);
  const second=await sync(collection,store);assert.equal(second.resources,1);assert.equal(second.full,false);
  snapshot=JSON.parse(await fs.readFile(path.join(store,'snapshot.json')));
  assert.match(Buffer.from(snapshot.resources[0].body,'base64').toString(),/updated by another client/);
  assert.match(Buffer.from(snapshot.resources[0].body,'base64').toString(),/SEQUENCE:0/);
  const third=await sync(collection,store);assert.equal(third.resources,1);
  for(const args of [['sync',collection,store],['inspect',store],['export',store,snapshot.resources[0].href,path.join(store,'exported.ics')]]) {
    const cli=spawnSync(process.execPath,['host/cli.mjs',...args],{stdio:'inherit'});assert.equal(cli.status,0,'real CLI '+args[0]);
  }
  assert.deepEqual(await fs.readFile(path.join(store,'exported.ics')),Buffer.from(snapshot.resources[0].body,'base64'));
  snapshot.token='http://radicale.org/ns/sync/expired-not-a-real-token';await fs.writeFile(path.join(store,'snapshot.json'),JSON.stringify(snapshot));
  const fallback=await sync(collection,store);assert.equal(fallback.full,true);assert.equal(fallback.resources,1);
  console.log(JSON.stringify({server:process.env.CALDAV_SERVER||'Radicale',collection,first,second,restart:third,invalidToken:fallback,rawBytes:true,put412:true,delete412:true},null,2));
} finally {await req('DELETE',collection);}
