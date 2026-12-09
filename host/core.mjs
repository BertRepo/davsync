import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const candidates = ['_build/js/release/build/davsync/core/cmd/bridge/bridge.js','_build/js/release/build/cmd/bridge/bridge.js','target/js/release/build/cmd/bridge/bridge.js'];
export function core(op, data = {}) {
  const source = candidates.map(p => path.join(root,p)).find(p => fs.existsSync(p));
  if (!source) throw new Error('Build core first: moon build --target js --release');
  const context = { __davsyncInput: JSON.stringify({op, xml:'',collection:'',old:{token:'',resources:[]},batch:{token:'',changes:[],truncated:false},fetched:[],full:false,token:'',session:{old:{token:'',resources:[]},full:true,fallback:false,token:'',changes:[],pages:0,phase:'report'},status:0,...data}), console, TextEncoder, TextDecoder };
  vm.runInNewContext(fs.readFileSync(source,'utf8'), context, {timeout:10000});
  const result = JSON.parse(context.__davsyncOutput);
  if ('error' in result) throw new Error(result.error);
  return result.ok;
}
