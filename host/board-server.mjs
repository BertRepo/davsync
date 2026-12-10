import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sync, transport} from './sync.mjs';
import {core} from './core.mjs';
import {projectSnapshot, projectICS, makeICS} from './calendar-view.mjs';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const COLLECTION = 'http://127.0.0.1:18546/demo/board/';
export const STORE = path.join(ROOT, '.test-data/board/cache');
const publicDir = path.join(ROOT, 'web');
const json = (res, status, data) => {res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(data));};
async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Error('需要 application/json');
  let text = ''; for await (const chunk of req) {text += chunk; if (text.length > 16384) throw new Error('请求过大');}
  return JSON.parse(text || '{}');
}
async function snapshot() {
  try {return JSON.parse(await fs.readFile(path.join(STORE, 'snapshot.json'), 'utf8'));}
  catch (e) {if (e.code === 'ENOENT') return {resources:[], lastSuccess:null}; throw e;}
}
function authoringRights(raw, id, events) {
  const owned = !!id && events.length === 1 && events[0].uid === id+'@davsync.local' && /(?:^|\n)PRODID:-\/\/DavSync Local Board\/\/ZH\r?(?:\n|$)/.test(raw);
  const names = raw.replace(/\r?\n[ \t]/g,'').split(/\r?\n/).filter(Boolean).map(line=>line.split(/[:;]/,1)[0].toUpperCase());
  const simple = names.every(name=>['BEGIN','END','VERSION','PRODID','UID','DTSTAMP','DTSTART','DTEND','SUMMARY','DESCRIPTION'].includes(name));
  return {editable:owned && simple && events[0].supported, deletable:owned};
}
// This client intentionally fetches the server's listing and bodies, never the board store.
export async function remoteEvents() {
  const r = await transport(COLLECTION, {method:'PROPFIND', headers:{Depth:'1','Content-Type':'application/xml'}, body:"<D:propfind xmlns:D='DAV:'><D:prop><D:getetag/><D:resourcetype/></D:prop></D:propfind>"});
  if (r.status !== 207) throw new Error(`外部日历 PROPFIND HTTP ${r.status}`);
  const batch = core('parse', {xml:r.body.toString('utf8'),collection:COLLECTION});
  const items = [];
  for (const c of batch.changes) {
    if (c.deleted) continue;
    const url = new URL(c.href, COLLECTION);
    if (url.origin !== new URL(COLLECTION).origin || !url.pathname.startsWith('/demo/board/')) throw new Error('远程路径不在测试集合');
    const raw = await transport(url, {headers:{'If-Match':c.etag}}, 1048576);
    if (raw.status !== 200 || raw.etag !== c.etag) throw new Error('外部日历读取冲突，请刷新');
    const id = /^\/demo\/board\/([a-zA-Z0-9-]{1,80})\.ics$/.exec(url.pathname)?.[1];
    const text = raw.body.toString('utf8'), events = projectICS(text, c.href, c.etag), rights = authoringRights(text,id,events);
    items.push(...events.map(e => ({...e, id, ...rights})));
  }
  return items;
}
export function createBoardServer({external = false, backend, shutdown}) {
  const port = external ? 4188 : 4186, origin = `http://127.0.0.1:${port}`;
  let running = false, lastError = null, lastSummary = null;
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    try {
      if (req.headers.host !== `127.0.0.1:${port}` || (req.headers.origin && req.headers.origin !== origin) || req.headers['sec-fetch-site'] === 'cross-site') {json(res,403,{error:'仅允许本机同源访问'}); return;}
      const url = new URL(req.url, origin);
      if (req.method === 'GET' && url.pathname === '/api/state' && !external) {
        const s = await snapshot(); json(res,200,{events:projectSnapshot(s),lastSuccess:s.lastSuccess || null,running,lastError,lastSummary,collection:COLLECTION,resources:s.resources.length}); return;
      }
      if (req.method === 'POST' && url.pathname === '/api/sync' && !external) {
        await body(req);
        if (running) {json(res,409,{error:'同步正在进行'});return;}
        running = true;
        try {
          const before = await snapshot();
          const result = await sync(COLLECTION,STORE);
          const after = await snapshot(), old = new Map(before.resources.map(r=>[r.href,r.etag])), next = new Map(after.resources.map(r=>[r.href,r.etag]));
          lastSummary = {added:after.resources.filter(r=>!old.has(r.href)).length,updated:after.resources.filter(r=>old.has(r.href) && old.get(r.href)!==r.etag).length,deleted:before.resources.filter(r=>!next.has(r.href)).length};
          lastError = null; json(res,200,{ok:true,...result,summary:lastSummary});
        }
        catch(e) {lastError = `同步失败：${e.message}。请检查测试日历服务，再重试；缓存已保留。`; json(res,503,{error:lastError});}
        finally {running = false;}
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/events' && external) {json(res,200,{events:await remoteEvents(), backend:backend.status()});return;}
      if (req.method === 'POST' && url.pathname === '/api/events' && external) {
        const input = await body(req);
        if (!/^[a-zA-Z0-9-]{1,80}$/.test(input.id)) throw new Error('日程 ID 无效');
        if (!['create','update','delete'].includes(input.action)) throw new Error('操作无效');
        const headers = input.action === 'create' ? {'If-None-Match':'*'} : {'If-Match':core('condition',{token:input.etag})};
        if (input.action !== 'create') {
          const previous = await transport(COLLECTION+input.id+'.ics',{headers:{'If-Match':headers['If-Match']}},1048576);
          if (previous.status === 412) {json(res,409,{error:'日程已由其他客户端修改，请刷新后重试'});return;}
          if (previous.status !== 200) throw new Error('读取待编辑日程 HTTP '+previous.status);
          const raw = previous.body.toString('utf8'), rights = authoringRights(raw,input.id,projectICS(raw));
          if (!(input.action === 'delete' ? rights.deletable : rights.editable)) throw new Error('辅助页仅编辑本页创建的简单合成日程；第三方 UID 或复杂资源只读');
        }
        const ics = input.action === 'delete' ? undefined : makeICS(input);
        const result = await transport(COLLECTION+input.id+'.ics',{method:input.action === 'delete' ? 'DELETE' : 'PUT', headers:{...headers,'Content-Type':'text/calendar; charset=utf-8'},body:ics});
        if (result.status === 412) {json(res,409,{error:'日程已由其他客户端修改，请刷新后重试'});return;}
        if (![200,201,204].includes(result.status)) throw new Error('CalDAV 写入 HTTP '+result.status);
        json(res,200,{ok:true,status:result.status});return;
      }
      if (req.method === 'POST' && url.pathname === '/api/backend' && external) {
        const input = await body(req);
        if (typeof input.online !== 'boolean') throw new Error('online 必须为布尔值');
        await backend.set(input.online);json(res,200,backend.status());return;
      }
      if (req.method === 'POST' && url.pathname === '/api/shutdown' && external) {await body(req);json(res,200,{ok:true});setImmediate(shutdown);return;}
      if (req.method === 'GET') {
        const files = {'/':external ? 'external.html' : 'index.html','/app.js':'app.js','/external.js':'external.js','/style.css':'style.css',...(!external ? {'/sw.js':'sw.js'} : {})};
        const name = files[url.pathname];
        if (name) {const type = name.endsWith('.html') ? 'text/html' : name.endsWith('.css') ? 'text/css' : 'text/javascript'; res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-cache'});res.end(await fs.readFile(path.join(publicDir,name)));return;}
      }
      json(res,404,{error:'未找到接口'});
    } catch (e) {json(res,400,{error:e.message});}
  });
  return {server, port};
}
