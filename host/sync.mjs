import {core} from './core.mjs';
import {withStore} from './store.mjs';
const MAX_XML=2097152, MAX_ICS=1048576;
export async function transport(url, options={}, limit=MAX_XML) {
  const {timeoutMs = 15000, ...init} = options;
  const headers={...options.headers};
  if(process.env.DAVSYNC_USER) headers.Authorization='Basic '+Buffer.from(process.env.DAVSYNC_USER+':'+(process.env.DAVSYNC_PASSWORD||'')).toString('base64');
  const res=await fetch(url,{...init,headers,redirect:'error',signal:options.signal ? AbortSignal.any([options.signal,AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)});
  const chunks=[]; let length=0;
  if(res.body) for await(const chunk of res.body) {length+=chunk.length; if(length>limit) throw new Error('HTTP body budget exceeded'); chunks.push(chunk);}
  return {status:res.status,etag:res.headers.get('etag')||'',body:Buffer.concat(chunks)};
}
function hrefUrl(href,collection) {
  const u=new URL(href,collection), c=new URL(collection);
  if(u.origin!==c.origin || !u.pathname.startsWith(c.pathname) || u.username || u.password || u.hash || u.search) throw new Error('href escapes configured collection');
  return u;
}
function limit(value, ceiling, name) {
  if (!Number.isSafeInteger(value) || value < 1 || value > ceiling) {
    throw new RangeError(`${name} must be between 1 and ${ceiling}`);
  }
}

function failure(code, message) {
  return Object.assign(new Error(message), {code});
}

export async function sync(collection, store, {
  timeoutMs = 15000, concurrency = 4, maxPages = 64, maxDownloads = 10000, maxRequests = 10064,
  maxBytes = 64 * 1024 * 1024, signal, onProgress = () => {}, request = transport,
} = {}) {
  limit(timeoutMs, 600000, 'timeoutMs');
  limit(concurrency, 32, 'concurrency');
  limit(maxPages, 64, 'maxPages');
  limit(maxDownloads, 10000, 'maxDownloads');
  limit(maxRequests, 10064, 'maxRequests');
  limit(maxBytes, 64 * 1024 * 1024, 'maxBytes');
  signal?.throwIfAborted();
  const url = new URL(collection);
  if (!['http:', 'https:'].includes(url.protocol) || !url.pathname.endsWith('/') ||
      url.username || url.password || url.search || url.hash) throw new Error('Invalid collection URL');
  return withStore(store, async (old, save) => {
    if (old.collection && old.collection !== url.href) throw failure('STORE', 'store belongs to another collection');
    let session = core('begin', {old, collection:url.href});
    while (session.phase === 'report') {
      if (session.pages >= Math.min(maxPages, maxRequests)) throw failure('LIMIT', 'listing budget exceeded');
      onProgress({phase:'listing', page:session.pages + 1});
      signal?.throwIfAborted();
      const fallback = session.fallback;
      const body = fallback ? "<D:propfind xmlns:D='DAV:'><D:prop><D:getetag/><D:resourcetype/></D:prop></D:propfind>"
        : core('request', {token:session.token});
      const r = await request(url, {
        method:fallback ? 'PROPFIND' : 'REPORT', signal, body, timeoutMs,
        headers:{Depth:fallback ? '1' : '0', 'Content-Type':'application/xml; charset=utf-8'},
      }, MAX_XML);
      session = core('accept', {session,status:r.status,xml:new TextDecoder('utf-8',{fatal:true}).decode(r.body),collection:url.href});
    }
    const {fetch:changes, reused, removed} = core('plan', {session});
    const requests = session.pages + changes.length;
    if (requests > maxRequests || changes.length > maxDownloads) throw failure('LIMIT', 'download budget exceeded');
    const fetched = new Array(changes.length);
    const stop = new AbortController();
    const active = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
    let cursor = 0, bytes = 0, completed = 0;
    async function worker() {
      while (cursor < changes.length) {
        active.throwIfAborted();
        const index = cursor++;
        const {href, etag} = changes[index];
        const r = await request(hrefUrl(href,url), {
          method:'GET', headers:{'If-Match':etag}, signal:active, timeoutMs,
        }, MAX_ICS);
        active.throwIfAborted();
        if (r.status !== 200) {
          const code = [401,403].includes(r.status) ? 'AUTH' : r.status === 412 ? 'CONFLICT' : 'HTTP';
          throw failure(code, `GET HTTP ${r.status}; checkpoint unchanged`);
        }
        if (r.etag !== etag) throw failure('CONFLICT', `ETag mismatch: ${href}`);
        bytes += r.body.length;
        if (r.body.length > MAX_ICS || bytes > maxBytes) throw failure('LIMIT', 'download byte budget exceeded');
        fetched[index] = {href,etag,body:r.body.toString('base64')};
        onProgress({phase:'fetching', completed:++completed, total:changes.length, bytes});
      }
    }
    const workers = Array.from({length:Math.min(concurrency, changes.length)}, worker);
    try { await Promise.all(workers); }
    catch (error) {
      stop.abort(error);
      await Promise.allSettled(workers);
      throw error;
    }
    signal?.throwIfAborted();
    const next = core('finish', {session, fetched});
    next.collection = url.href;
    next.lastSuccess = new Date().toISOString();
    await save(next);
    return {resources:next.resources.length, token:next.token, full:session.full, pages:session.pages,
      requests, downloaded:completed, reused, removed, bytes};
  });
}
export async function conditional(method,url,etag,body) {
  const condition=core('condition',{token:etag});
  const r=await transport(url,{method,headers:{'If-Match':condition,'Content-Type':'text/calendar; charset=utf-8'},body});
  if(r.status===412) return {conflict:true,status:412,expected:etag};
  if(![200,201,204].includes(r.status)) throw new Error(`${method} HTTP ${r.status}`);
  return {conflict:false,status:r.status,etag:r.etag};
}
