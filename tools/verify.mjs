import {spawnSync} from 'node:child_process';
const moon=process.platform==='win32'?'moon.exe':'moon';
const commands=[
  [process.execPath,['tools/bootstrap.mjs']],
  [moon,['check','.','cmd/bridge','--target','js']],
  [moon,['test','.','--target','js']],
  [moon,['build','cmd/bridge','--target','js','--release']],
  [moon,['run','examples/consumer','--target','js']],
  [process.execPath,['tests/faults.mjs']],
];
if(process.argv.includes('--interop'))commands.push([process.execPath,['tools/interop.mjs']]);
for(const [program,args] of commands) {
  console.log('VERIFY',program,...args);
  const r=spawnSync(program,args,{stdio:'inherit'});
  if(r.error)throw r.error;
  if(r.status!==0)process.exit(r.status||1);
}
console.log('VERIFICATION PASSED',new Date().toISOString());
