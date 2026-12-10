// Real HTTP acceptance against the owned demo services. Never selects another URL.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {STORE, COLLECTION} from '../host/board-server.mjs';
import {makeICS} from '../host/calendar-view.mjs';
const board='http://127.0.0.1:4186', external='http://127.0.0.1:4188';
const evidenceFile='evidence/board-acceptance.json';
async function api(base,route,input) {
  const r=await fetch(base+route,input===undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  return {status:r.status,data:await r.json()};
}
const snapshot=()=>fs.readFile(STORE+'/snapshot.json');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
if(process.argv.includes('--restart')) {
  const evidence=JSON.parse(await fs.readFile(evidenceFile,'utf8'));
  const state=(await api(board,'/api/state')).data;
  assert.equal(digest(await snapshot()),evidence.finalSnapshotSHA256);
  assert.equal(state.lastSuccess,evidence.lastSuccess);
  assert.equal((await api(board,'/api/sync',{})).status,200);
  evidence.checks.push('whole Node host + Radicale restart preserves exact committed snapshot and last-success; next incremental sync succeeds');
  evidence.restartedAt=new Date().toISOString();
  await fs.writeFile(evidenceFile,JSON.stringify(evidence,null,2));
  console.log('whole host restart verified');
} else {
  const checks=[];let paused=false;
  const id='acceptance-'+Date.now(), rawId=id+'-rule';
  try {
    assert.equal((await api(board,'/api/sync',{})).status,200);
    const baseline=(await api(board,'/api/state')).data;
    assert.ok(baseline.lastSuccess);assert.ok(baseline.events.length>=3);checks.push('initial real Radicale REPORT/GET through MoonBit core, 3+ synthetic resources');
    const start=new Date();start.setHours(16,0,0,0);
    const entry={id,action:'create',title:'API验收临时日程',start:start.toISOString(),end:new Date(+start+3600000).toISOString()};
    assert.equal((await api(external,'/api/events',entry)).status,200);
    assert.ok(!(await api(board,'/api/state')).data.events.some(e=>e.title===entry.title));
    await api(board,'/api/sync',{});
    let item=(await api(external,'/api/events')).data.events.find(e=>e.id===id);assert.ok(item);
    assert.ok((await api(board,'/api/state')).data.events.some(e=>e.title===entry.title));checks.push('independent external client PUT appears on board only after manual HTTP sync');
    const stale=item.etag;
    entry.action='update';entry.etag=item.etag;entry.title='API验收已改期';entry.start=new Date(+start+7200000).toISOString();entry.end=new Date(+start+10800000).toISOString();
    assert.equal((await api(external,'/api/events',entry)).status,200);
    assert.equal((await api(external,'/api/events',{...entry,etag:stale,title:'should conflict'})).status,409);
    assert.equal((await api(board,'/api/sync',{})).status,200);
    const changed=(await api(board,'/api/state')).data.events.find(e=>e.title===entry.title);assert.equal(changed.start,entry.start);checks.push('conditional external update changes UTC time; stale ETag returns conflict');
    const raw=makeICS({...entry,id:rawId,title:'重复规则安全验收'}).replace('END:VEVENT','RRULE:FREQ=DAILY\r\nEND:VEVENT');
    const put=await fetch(COLLECTION+rawId+'.ics',{method:'PUT',headers:{Authorization:'Basic '+Buffer.from('demo:synthetic-only').toString('base64'),'Content-Type':'text/calendar'},body:raw});assert.equal(put.status,201);
    await api(board,'/api/sync',{});assert.equal((await api(board,'/api/state')).data.events.find(e=>e.title==='重复规则安全验收').supported,false);checks.push('real RRULE resource cached, explicitly not expanded or placed on timeline');
    const before=await snapshot(), previousSuccess=(await api(board,'/api/state')).data.lastSuccess;
    assert.equal((await api(external,'/api/backend',{online:false})).status,200);paused=true;
    const offline=await api(board,'/api/sync',{});assert.equal(offline.status,503);
    assert.deepEqual(await snapshot(),before);
    const cached=(await api(board,'/api/state')).data;assert.equal(cached.lastSuccess,previousSuccess);assert.ok(cached.lastError);assert.ok(cached.events.some(e=>e.title===entry.title));
    checks.push('actual Radicale process stopped: sync fails, exact snapshot/token/raw bodies and last-success unchanged; cached GET still readable');
    await api(external,'/api/backend',{online:true});paused=false;
    assert.equal((await api(board,'/api/sync',{})).status,200);assert.equal((await api(board,'/api/state')).data.lastError,null);checks.push('same Radicale storage restarted: reconnect sync succeeds and error clears');
    const items=(await api(external,'/api/events')).data.events;
    for(const e of items.filter(e=>e.id===id||e.id===rawId))assert.equal((await api(external,'/api/events',{id:e.id,etag:e.etag,action:'delete'})).status,200);
    await api(board,'/api/sync',{});assert.ok(!(await api(board,'/api/state')).data.events.some(e=>e.href.includes(id)));checks.push('external conditional DELETE removes both remote resource and synced cache entry');
    const importedId=id+'-foreign', imported=makeICS({...entry,id:importedId}).replace(importedId+'@davsync.local','third-party-uid@example.invalid');
    const rawHeaders={Authorization:'Basic '+Buffer.from('demo:synthetic-only').toString('base64'),'Content-Type':'text/calendar'};
    assert.equal((await fetch(COLLECTION+importedId+'.ics',{method:'PUT',headers:rawHeaders,body:imported})).status,201);
    const foreignItem=(await api(external,'/api/events')).data.events.find(e=>e.id===importedId);assert.equal(foreignItem.editable,false);assert.equal(foreignItem.deletable,false);
    assert.equal((await api(external,'/api/events',{...entry,id:importedId,etag:foreignItem.etag,action:'update'})).status,400);
    assert.ok([200,204].includes((await fetch(COLLECTION+importedId+'.ics',{method:'DELETE',headers:{...rawHeaders,'If-Match':foreignItem.etag}})).status));
    checks.push('third-party UID resource is read-only in auxiliary client and API refuses rewriting it');
    const ssrf=await api(external,'/api/events',{id:'http://example.com',action:'delete',etag:'"x"'});assert.equal(ssrf.status,400);
    const foreign=await fetch(board+'/api/sync',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:'{}'});assert.equal(foreign.status,403);checks.push('arbitrary resource URL and foreign Origin rejected');
    const final=(await api(board,'/api/state')).data;
    const report={testedAt:new Date().toISOString(),node:process.version,server:'Radicale 3.5.10',board,external,collection:COLLECTION,checks,lastSuccess:final.lastSuccess,resources:final.resources,finalSnapshotSHA256:digest(await snapshot()),scope:'Loopback synthetic data only. Browser behavior verified separately by parent.'};
    await fs.writeFile(evidenceFile,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  } finally {
    if(paused)await api(external,'/api/backend',{online:true});
    // Remove only this run's unique resources, including if an assertion failed mid-run.
    try {
      const remaining=(await api(external,'/api/events')).data.events.filter(e=>[id,rawId,id+'-foreign'].includes(e.id));
      for(const event of remaining)await fetch(COLLECTION+event.id+'.ics',{method:'DELETE',headers:{Authorization:'Basic '+Buffer.from('demo:synthetic-only').toString('base64'),'If-Match':event.etag}});
      if(remaining.length)await api(board,'/api/sync',{});
    } catch(e) {console.error('Test-resource cleanup failed:',e.message);}
  }
}
