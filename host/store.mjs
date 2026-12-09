import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
export async function withStore(directory, fn) {
  await fs.mkdir(directory, {recursive:true});
  const lock = path.join(directory,'writer.lock');
  let handle;
  try { handle = await fs.open(lock,'wx',0o600); }
  catch(e) { if(e.code==='EEXIST') throw new Error('Store locked: another writer or interrupted process; inspect writer.lock and use unlock --pid after verifying process exit'); throw e; }
  try {
    await handle.writeFile(JSON.stringify({pid:process.pid,created:new Date().toISOString()}));
    await handle.sync();
    const file=path.join(directory,'snapshot.json');
    let old={token:'',resources:[]};
    try { const stat=await fs.stat(file); if(stat.size>150*1024*1024) throw new Error('snapshot budget'); old=JSON.parse(await fs.readFile(file,'utf8')); }
    catch(e) { if(e.code!=='ENOENT') throw e; }
    return await fn(old,async snapshot=>{
      const temp=path.join(directory,`snapshot.${process.pid}.${randomUUID()}.tmp`);
      const h=await fs.open(temp,'wx',0o600);
      try { await h.writeFile(JSON.stringify(snapshot)); await h.sync(); } finally { await h.close(); }
      if(process.env.DAVSYNC_CRASH==='before-rename') process.exit(86);
      if(process.env.DAVSYNC_FAIL==='before-rename') throw new Error('injected before atomic rename');
      await fs.rename(temp,file);
      if(process.platform!=='win32') { const d=await fs.open(directory,'r'); try {await d.sync();} finally {await d.close();} }
      if(process.env.DAVSYNC_CRASH==='after-rename') process.exit(86);
      if(process.env.DAVSYNC_FAIL==='after-rename') throw new Error('injected after atomic rename');
    });
  } finally {await handle.close(); await fs.unlink(lock);}
}
export async function unlock(directory,pid) {
  const file=path.join(directory,'writer.lock');
  const lock=JSON.parse(await fs.readFile(file,'utf8'));
  if(lock.pid!==Number(pid)) throw new Error('PID does not match lock');
  try {process.kill(lock.pid,0); throw new Error('Lock owner still alive');}
  catch(e) {if(e.code!=='ESRCH') throw e;}
  await fs.unlink(file);
}
