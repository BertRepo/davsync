#!/usr/bin/env node
import net from 'node:net';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createBoardServer, ROOT, COLLECTION} from '../host/board-server.mjs';
import {makeICS} from '../host/calendar-view.mjs';
import {transport} from '../host/sync.mjs';
const command = process.argv[2] || 'start';
if (command === 'stop') {
  try {const r = await fetch('http://127.0.0.1:4188/api/shutdown',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(3000)});if (!r.ok) throw new Error('HTTP '+r.status);console.log('DavSync 本地服务已收到停止请求');}
  catch(e) {console.error('未能停止本地服务：'+e.message);process.exitCode=1;}
} else if (command === 'start') {
  process.chdir(ROOT);
  // The demo never accepts caller credentials or a caller-supplied network target.
  process.env.DAVSYNC_USER = 'demo'; process.env.DAVSYNC_PASSWORD = 'synthetic-only';
  const directory = path.join(ROOT,'.test-data/board');
  const python = process.platform === 'win32' ? path.join(ROOT,'.venv/Scripts/python.exe') : path.join(ROOT,'.venv/bin/python');
  let child = null, stopping = false, backendBusy = false, runtimeOwned = false;
  const servers = [];
  const free = port => new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(port,'127.0.0.1',()=>s.close(resolve));});
  async function stopBackend() {
    if (!child) return;
    const owned = child; child = null;
    if (owned.pid && owned.exitCode === null && owned.signalCode === null) {const exited = once(owned,'exit');owned.kill();await exited;}
  }
  async function startBackend() {
    if (child && child.exitCode === null && child.signalCode === null) return;
    await free(18546);
    child = spawn(python,['-m','radicale','--config',path.join(directory,'radicale.conf')],{cwd:ROOT,stdio:'inherit',env:{...process.env,PYTHONUNBUFFERED:'1'}});
    let spawnError; child.on('error',e=>{spawnError=e;});
    for(let attempt=0;attempt<60;attempt++) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) throw new Error('Radicale 启动后退出');
      try {const r=await transport(COLLECTION,{method:'OPTIONS'});if (r.status<500)return;}catch{}
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    throw new Error('Radicale 启动超时');
  }
  const backend = {status:()=>({online:!!child && child.exitCode===null,pid:child?.pid || null}),set:async online=>{
    if(backendBusy)throw new Error('测试服务切换中');backendBusy=true;
    try {await (online ? startBackend() : stopBackend());if(runtimeOwned)await writeRuntime();}finally {backendBusy=false;}
  }};
  async function writeRuntime() {
    await fs.writeFile(path.join(directory,'runtime.json'),JSON.stringify({pid:process.pid,radicalePid:child?.pid || null,board:'http://127.0.0.1:4186',external:'http://127.0.0.1:4188',collection:COLLECTION},null,2));
  }
  async function shutdown() {
    if(stopping)return;stopping=true;
    await Promise.all(servers.map(s=>new Promise(resolve=>s.close(resolve))));
    await stopBackend();
    if(runtimeOwned)await fs.unlink(path.join(directory,'runtime.json')).catch(()=>{});
    console.log('DavSync 看板、外部客户端与受管 Radicale 均已停止；合成数据保留。');
  }
  process.on('SIGINT',()=>shutdown().catch(console.error));process.on('SIGTERM',()=>shutdown().catch(console.error));
  try {
    for(const port of [4186,4188,18546])await free(port);
    await fs.mkdir(directory,{recursive:true});
    await fs.writeFile(path.join(directory,'radicale.conf'),`[server]\nhosts = 127.0.0.1:18546\n[auth]\ntype = none\n[rights]\ntype = owner_only\n[storage]\nfilesystem_folder = ${path.join(directory,'radicale').replaceAll('\\','/')}\n[logging]\nlevel = warning\n`);
    await startBackend();
    const check = await transport(COLLECTION,{method:'PROPFIND',headers:{Depth:'0'},body:"<D:propfind xmlns:D='DAV:'><D:prop><D:resourcetype/></D:prop></D:propfind>"});
    if(check.status === 404) {
      const created = await transport(COLLECTION,{method:'MKCALENDAR',headers:{'Content-Type':'application/xml'},body:"<C:mkcalendar xmlns:C='urn:ietf:params:xml:ns:caldav'><D:set xmlns:D='DAV:'><D:prop><D:displayname>DavSync 合成体验日历</D:displayname></D:prop></D:set></C:mkcalendar>"});
      if(created.status!==201)throw new Error('创建合成日历 HTTP '+created.status);
      const today = new Date(); today.setHours(14,0,0,0);
      const tomorrow = new Date(today);tomorrow.setDate(today.getDate()+1);
      const future = new Date(today);future.setDate(today.getDate()+4);
      const localDate = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
      for(const entry of [
        {id:'demo-today',title:'今日计划讨论',start:today.toISOString(),end:new Date(+today+3600000).toISOString(),description:'合成日程，可在外部客户端改时间、删除。'},
        {id:'demo-future',title:'本周项目回顾',start:future.toISOString(),end:new Date(+future+5400000).toISOString(),description:'外部修改后，请回看板点“立即同步”。'},
        {id:'demo-date',title:'资料整理日',allDay:true,start:localDate(today),end:localDate(tomorrow),description:'全天 DATE，结束日期不包含当天。'}
      ]) {const r=await transport(COLLECTION+entry.id+'.ics',{method:'PUT',headers:{'Content-Type':'text/calendar','If-None-Match':'*'},body:makeICS(entry)});if(r.status!==201)throw new Error('合成日程写入失败 '+r.status);}
    } else if(check.status!==207)throw new Error('读取合成日历 HTTP '+check.status);
    for(const external of [false,true]) {
      const {server,port} = createBoardServer({external,backend,shutdown});
      servers.push(server);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
    }
    await writeRuntime();
    runtimeOwned = true;
    console.log('看板 http://127.0.0.1:4186\n外部日历客户端 http://127.0.0.1:4188\n停止：node tools/board.mjs stop');
  } catch(e) {console.error(e);await shutdown();process.exitCode=1;}
} else {console.error('Usage: node tools/board.mjs start | stop');process.exitCode=1;}
