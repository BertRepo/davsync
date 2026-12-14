import {core} from './core.mjs';
import {withStore} from './store.mjs';
const MAX_XML=2097152, MAX_ICS=1048576;
export async function transport(url, options={}, limit=MAX_XML) {
  const headers={...options.headers};
  if(process.env.DAVSYNC_USER) headers.Authorization='Basic '+Buffer.from(process.env.DAVSYNC_USER+':'+(process.env.DAVSYNC_PASSWORD||'')).toString('base64');
  const res=await fetch(url,{...options,headers,redirect:'error',signal:AbortSignal.timeout(15000)});
  const chunks=[]; let length=0;
  if(res.body) for await(const chunk of res.body) {length+=chunk.length; if(length>limit) throw new Error('HTTP body budget exceeded'); chunks.push(chunk);}
  return {status:res.status,etag:res.headers.get('etag')||'',body:Buffer.concat(chunks)};
}
function hrefUrl(href,collection) {
  const u=new URL(href,collection), c=new URL(collection);
  if(u.origin!==c.origin || !u.pathname.startsWith(c.pathname) || u.username || u.password || u.hash || u.search) throw new Error('href escapes configured collection');
  return u;
}
export async function sync(collection,store) {
  const url=new URL(collection);
  if(!['http:','https:'].includes(url.protocol)||!url.pathname.endsWith('/')||url.username||url.password||url.search||url.hash) throw new Error('collection must be an HTTP(S) URL ending in /, without credentials/query/fragment');
  return withStore(store,async(old,save)=>{
    if(old.collection && old.collection!==url.href) throw new Error('store belongs to another collection');
    let session=core('begin',{old,collection:url.href}), requests=0;
    const request=async(...args)=> {if(++requests>256) throw new Error('request budget exceeded');return transport(...args);};
    while(session.phase==='report') {
      const body=session.fallback ? "<D:propfind xmlns:D='DAV:'><D:prop><D:getetag/><D:resourcetype/></D:prop></D:propfind>" : core('request',{token:session.token});
      const r=await request(url,{method:session.fallback?'PROPFIND':'REPORT',headers:{Depth:session.fallback?'1':'0','Content-Type':'application/xml; charset=utf-8'},body});
      session=core('accept',{session,status:r.status,xml:r.body.toString('utf8'),collection:url.href});
    }
    const fetched=[];
    for(const change of session.changes) {
      hrefUrl(change.href,url);
      if(change.deleted) continue;
      const r=await request(hrefUrl(change.href,url),{method:'GET',headers:{'If-Match':change.etag}},MAX_ICS);
      if(r.status!==200) throw new Error(`GET HTTP ${r.status}; checkpoint unchanged`);
      fetched.push({href:change.href,etag:r.etag,body:r.body.toString('base64')});
    }
    const next=core('finish',{session,fetched});
    next.collection=url.href;
    // Commit display freshness with the same atomic checkpoint as the raw resources.
    next.lastSuccess=new Date().toISOString();
    await save(next);
    return {resources:next.resources.length,token:next.token,full:session.full,pages:session.pages,requests};
  });
}
export async function conditional(method,url,etag,body) {
  const condition=core('condition',{token:etag});
  const r=await transport(url,{method,headers:{'If-Match':condition,'Content-Type':'text/calendar; charset=utf-8'},body});
  if(r.status===412) return {conflict:true,status:412,expected:etag};
  if(![200,201,204].includes(r.status)) throw new Error(`${method} HTTP ${r.status}`);
  return {conflict:false,status:r.status,etag:r.etag};
}
