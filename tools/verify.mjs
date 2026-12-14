import {spawnSync} from 'node:child_process';
const moon=process.platform==='win32'?'moon.exe':'moon';
const commands=[
  [process.execPath,['tools/bootstrap.mjs']],
  [moon,['check','.','cmd/bridge','--target','js']],
  [moon,['test','.','client','ical','--target','js']],
  [moon,['build','cmd/bridge','--target','js','--release']],
  [moon,['run','examples/consumer','--target','js']],
  [process.execPath,['tests/faults.mjs']],
  [process.execPath,['tests/downloads.mjs']],
];
if (process.argv.includes('--interop')) {
  process.env.DAVSYNC_TEST_CLIENT = '1';
  commands.push([process.execPath,['tools/interop.mjs',...process.argv.includes('--scale') ? ['--scale'] : []]]);
}
for(const [program,args] of commands) {
  console.log('VERIFY',program,...args);
  const r=spawnSync(program,args,{stdio:'inherit'});
  if(r.error)throw r.error;
  if(r.status!==0)process.exit(r.status||1);
}
console.log('VERIFICATION PASSED',new Date().toISOString());
