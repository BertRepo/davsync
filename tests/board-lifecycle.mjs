import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const runtime='.test-data/board/runtime.json';
const before=await fs.readFile(runtime,'utf8');
// An expected duplicate-start refusal must not remove the live owner's metadata.
const duplicate=spawn(process.execPath,['tools/board.mjs','start'],{stdio:'ignore'});
const [code]=await once(duplicate,'exit');
assert.equal(code,1);
assert.equal(await fs.readFile(runtime,'utf8'),before);
assert.equal((await fetch('http://127.0.0.1:4186/api/state')).status,200);
assert.equal((await fetch('http://127.0.0.1:4188/api/events')).status,200);
console.log('duplicate-start refused; existing services and runtime metadata preserved');
