#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import {sync,conditional} from './sync.mjs';
import {unlock} from './store.mjs';
const [command,...args]=process.argv.slice(2);
try {
  if(command==='sync' && args.length===2) console.log(JSON.stringify(await sync(args[0],args[1]),null,2));
  else if(command==='inspect' && args.length===1) {
    const s=JSON.parse(await fs.readFile(path.join(args[0],'snapshot.json'),'utf8'));
    console.log(JSON.stringify({collection:s.collection,token:s.token,resources:s.resources.map(({href,etag,body})=>({href,etag,bytes:Buffer.from(body,'base64').length}))},null,2));
  } else if(command==='export' && args.length===3) {
    const s=JSON.parse(await fs.readFile(path.join(args[0],'snapshot.json'),'utf8'));
    const r=s.resources.find(r=>r.href===args[1]);if(!r) throw new Error('href not found');await fs.writeFile(args[2],Buffer.from(r.body,'base64'));
  } else if(command==='put' && args.length===3) console.log(JSON.stringify(await conditional('PUT',args[0],args[1],await fs.readFile(args[2]))));
  else if(command==='delete' && args.length===2) console.log(JSON.stringify(await conditional('DELETE',args[0],args[1])));
  else if(command==='unlock' && args.length===2) await unlock(args[0],args[1]);
  else throw new Error('Usage: node host/cli.mjs sync URL STORE | inspect STORE | export STORE HREF FILE | put URL ETAG FILE | delete URL ETAG | unlock STORE PID');
} catch(e) {console.error(e.message);process.exitCode=1;}
