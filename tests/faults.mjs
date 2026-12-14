import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {sync} from '../host/sync.mjs';
import {withStore,unlock} from '../host/store.mjs';
import {core} from '../host/core.mjs';
const store='.test-data/faults-'+Date.now();
const xml=(token,inner)=>`<d:multistatus xmlns:d='DAV:'><d:sync-token>${token}</d:sync-token>${inner}</d:multistatus>`;
const changed=(name,etag='e2')=>`<d:response><d:href>/c/${name}</d:href><d:propstat><d:prop><d:getetag>&quot;${etag}&quot;</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
const truncated=`<d:response><d:href>/c/</d:href><d:status>HTTP/1.1 507 Insufficient Storage</d:status></d:response>`;
const original={token:'old',resources:[{href:'/c/old',etag:'"e1"',body:Buffer.from([13,10,0,255,65]).toString('base64')}]};
await withStore(store,async(_,save)=>save(original));
const snapshot=()=>fs.readFile(path.join(store,'snapshot.json'),'utf8');
const before=await snapshot();
let mode='interrupt', reports=0;
const server=http.createServer(async(req,res)=>{
  let body=''; for await(const chunk of req)body+=chunk;
  if ((req.method === 'REPORT' && (req.headers.depth !== '0' || !body.includes('<D:sync-level>1</D:sync-level>'))) ||
      (req.method === 'PROPFIND' && req.headers.depth !== '1')) {
    res.writeHead(400).end(); return;
  }
  if(req.method==='REPORT') {
    reports++;
    if(mode==='missing-token') {res.writeHead(207);res.end("<d:multistatus xmlns:d='DAV:'/>");return;}
    if(mode==='identity-first') {res.writeHead(207);res.end(xml('id-1',changed('a.ics')));return;}
    if(mode==='identity-update') {res.writeHead(207);res.end(xml('id-2',changed('%61.ics').replace('/c/%61.ics',`http://127.0.0.1:${server.address().port}/c/%61.ics`)));return;}
    if(mode==='identity-delete') {res.writeHead(207);res.end(xml('id-3',`<d:response><d:href>http://127.0.0.1:${server.address().port}/c/%61.ics</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response>`));return;}
    if(mode==='fallback') {res.writeHead(405);res.end();return;}
    if(mode==='forbidden') {res.writeHead(403);res.end("<d:error xmlns:d='DAV:'><d:need-privileges/></d:error>");return;}
    if(reports===1 && ['interrupt','pages'].includes(mode)) {res.writeHead(207);res.end(xml('page-opaque',changed('a')+truncated));return;}
    if(mode==='interrupt') {res.writeHead(500);res.end('offline');return;}
    res.writeHead(207);res.end(xml('done-opaque',changed(mode==='race'?'race':'b')));return;
  }
  if(req.method==='PROPFIND') {res.writeHead(207);res.end(xml('',changed('b')));return;}
  if(req.method==='GET') {
    if(mode==='getfail') {res.writeHead(503);res.end();return;}
    res.writeHead(200,{ETag:mode==='race'?'"e3"':'"e2"'});res.end(Buffer.from([13,10,0,255,65]));return;
  }
  res.writeHead(405);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}/c/`;
console.log('scripted peer URL',url,'(closed in finally)');
const passed=[];
try {
  for(const m of ['interrupt','race','getfail','forbidden','missing-token']) {
    mode=m;reports=0;await assert.rejects(sync(url,store));assert.equal(await snapshot(),before);passed.push(m+' preserves snapshot');
  }
  mode='pages';reports=0;let result=await sync(url,store);assert.equal(result.resources,3);assert.equal(result.pages,2);passed.push('207/507 two pages retain old delta resource');
  const pageSnapshot=await snapshot();
  mode='fallback';reports=0;
  process.env.DAVSYNC_FAIL='before-rename';await assert.rejects(sync(url,store));delete process.env.DAVSYNC_FAIL;
  assert.equal(await snapshot(),pageSnapshot);passed.push('before rename rollback');
  // Temp files from a failed commit are deliberately ignored by readers and removed here only in this test-owned directory.
  for(const file of await fs.readdir(store)) if(file.endsWith('.tmp'))await fs.unlink(path.join(store,file));
  process.env.DAVSYNC_FAIL='after-rename';await assert.rejects(sync(url,store));delete process.env.DAVSYNC_FAIL;
  const after=JSON.parse(await snapshot());assert.equal(after.resources.length,1);assert.equal(after.token,'');
  assert.deepEqual(Buffer.from(after.resources[0].body,'base64'),Buffer.from([13,10,0,255,65]));passed.push('after rename restart sees complete new bytes+checkpoint');
  reports=0;result=await sync(url,store);assert.equal(result.full,true);passed.push('PROPFIND fallback complete deletion barrier');
  for(const crash of ['before-rename','after-rename']) {
    await withStore(store,async(_,save)=>save(original));
    const oldBytes=await snapshot();
    const child=spawn(process.execPath,['host/cli.mjs','sync',url,store],{env:{...process.env,DAVSYNC_CRASH:crash},stdio:'inherit'});
    const code=await new Promise(resolve=>child.on('exit',resolve));assert.equal(code,86);
    const lock=JSON.parse(await fs.readFile(path.join(store,'writer.lock')));
    if(crash==='before-rename')assert.equal(await snapshot(),oldBytes);
    else {const s=JSON.parse(await snapshot());assert.equal(s.resources.length,1);assert.equal(s.token,'');}
    await unlock(store,lock.pid);
    await sync(url,store);
    passed.push('real process exit '+crash+' and stale-lock recovery');
  }
  await withStore(store,async()=>{
    const child=spawn(process.execPath,['host/cli.mjs','sync',url,store],{stdio:['ignore','ignore','inherit']});
    const code=await new Promise(resolve=>child.on('exit',resolve));assert.equal(code,1);
  });passed.push('second OS process denied writer lock');
  const identityStore=store+'-identity';
  mode='identity-first';assert.equal((await sync(url,identityStore)).resources,1);
  mode='identity-update';assert.equal((await sync(url,identityStore)).resources,1);
  mode='identity-delete';assert.equal((await sync(url,identityStore)).resources,0);
  passed.push('absolute URI and percent variant update/delete share one identity');
  assert.throws(()=>core('parse',{xml:' '.repeat(2097153),collection:'/c/'}));passed.push('XML budget');
  assert.throws(()=>core('parse',{xml:"<x:multistatus xmlns:x='evil'/>",collection:'/c/'}));passed.push('namespace spoof rejected');
  console.log(JSON.stringify({passed:passed.length,cases:passed},null,2));
} finally {delete process.env.DAVSYNC_FAIL;await new Promise(resolve=>server.close(resolve));}
