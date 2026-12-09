import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
const dest='.mooncakes/liu-fang38/webdav';
try {await fs.access(dest+'/moon.mod');console.log('WebDAV 0.4.2 already extracted');}
catch {
  const url='https://download.mooncakes.io/user/liu-fang38/webdav/0.4.2.zip';
  const r=await fetch(url);if(!r.ok)throw new Error(`dependency HTTP ${r.status}`);
  const bytes=Buffer.from(await r.arrayBuffer());
  const hash=crypto.createHash('sha256').update(bytes).digest('hex');
  if(hash!=='87a0d71a14724f11f894ace1db95915488e629a49e88fb798e28c66d8fe3e7c7')throw new Error('WebDAV archive integrity mismatch');
  console.log('WebDAV archive SHA256',hash);
  await fs.mkdir('.mooncakes',{recursive:true});await fs.writeFile('.mooncakes/webdav.zip',bytes);
  await fs.mkdir(dest,{recursive:true});
  const result=process.platform==='win32'
    ?spawnSync('powershell',['-NoProfile','-Command',`Expand-Archive -LiteralPath '.mooncakes/webdav.zip' -DestinationPath '${dest}' -Force`],{stdio:'inherit'})
    :spawnSync('unzip',['-q','.mooncakes/webdav.zip','-d',dest],{stdio:'inherit'});
  if(result.status!==0)throw new Error('dependency extraction failed');
}
