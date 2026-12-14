import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const candidates = ['_build/js/release/build/davsync/core/cmd/bridge/bridge.js','_build/js/release/build/cmd/bridge/bridge.js','target/js/release/build/cmd/bridge/bridge.js'];
let script;
export function core(op, data = {}) {
  if (!script) {
    const source = candidates.map(p => path.join(root,p)).find(p => fs.existsSync(p));
    if (!source) throw new Error('Build core first: moon build --target js --release');
    script = new vm.Script(fs.readFileSync(source, 'utf8'), {filename: source});
  }
  const old = data.session?.old;
  if (op === 'accept' || op === 'plan') {
    const resources = op === 'accept' ? [] : old.resources.map(({href,etag}) => ({href,etag,body:''}));
    data = {...data,session:{...data.session,old:{token:old.token,resources}}};
  }
  const context = { __davsyncInput: JSON.stringify({op, xml:'',collection:'',old:{token:'',resources:[]},batch:{token:'',changes:[],truncated:false},fetched:[],full:false,token:'',session:{old:{token:'',resources:[]},full:true,fallback:false,token:'',changes:[],pages:0,phase:'report'},status:0,...data}), console, TextEncoder, TextDecoder };
  script.runInNewContext(context, {timeout:10000});
  const result = JSON.parse(context.__davsyncOutput);
  if ('error' in result) throw Object.assign(new Error(result.error), {code:result.code ?? 'PROTOCOL'});
  if (op === 'accept') result.ok.old = old;
  return result.ok;
}
