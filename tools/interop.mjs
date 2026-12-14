import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
const python=process.env.DAVSYNC_PYTHON||(process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python');
const children=[];
const exitCode=child=>new Promise(resolve=>child.once('exit',code=>resolve(code)));
async function start(args,url) {
  const child=spawn(python,args,{stdio:'inherit'});children.push(child);
  child.on('error',e=>console.error(e.message));
  for(let i=0;i<60;i++) {
    if(child.exitCode!==null)throw new Error('server stopped during startup');
    try {await fetch(url,{signal:AbortSignal.timeout(500)});return;}catch{}
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  throw new Error('server startup timeout '+url);
}
try {
  await fs.mkdir('.test-data/interop',{recursive:true});
  await fs.writeFile('.test-data/interop/radicale.conf','[server]\nhosts = 127.0.0.1:18542\n[auth]\ntype = none\n[rights]\ntype = owner_only\n[storage]\nfilesystem_folder = .test-data/interop/radicale\n[logging]\nlevel = warning\n');
  await start(['-m','radicale','--config','.test-data/interop/radicale.conf'],'http://127.0.0.1:18542');
  if (process.argv.includes('--scale')) {
    const scale = spawn(process.execPath,['tests/scale.mjs'],{stdio:'inherit'});
    if (await exitCode(scale) !== 0) throw new Error('Radicale scale test failed');
  }
  await start(['-m','xandikos','serve','-d','.test-data/interop/xandikos','--defaults','--current-user-principal','/demo/','-l','127.0.0.1','-p','18543','--no-detect-systemd','--state-dir','.test-data/interop/xandikos-state'],'http://127.0.0.1:18543');
  for(const [name,port] of [['Radicale 3.5.10',18542],['Xandikos 0.4.11',18543]]) {
    const child=spawn(process.execPath,['tests/radicale.mjs'],{env:{...process.env,CALDAV_URL:`http://127.0.0.1:${port}`,CALDAV_SERVER:name},stdio:'inherit'});
    if(await exitCode(child)!==0)throw new Error(name+' interoperability failed');
  }
} finally {
  for(const child of children) {
    if(child.exitCode===null) {const done=exitCode(child);child.kill();await done;}
  }
}
