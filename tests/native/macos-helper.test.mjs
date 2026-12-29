import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {PassThrough} from 'node:stream';
import {setImmediate} from 'node:timers/promises';
import {build} from 'rolldown';
import {runInNewContext} from 'node:vm';

test('macOS drains commands received during a snapshot without waiting for another poll',async()=>{
  const url=new URL('../../app/native/macos/media-info.mjs',import.meta.url);
  const {output:[{code}]}=await build({input:fileURLToPath(url),platform:'node',write:false,
    output:{format:'cjs'},transform:{define:{'import.meta.url':JSON.stringify(url.href)}}});
  const stdin=new PassThrough(),stdout=new PassThrough(),calls=[];
  const execFile=(_,args,options,done)=>calls.push({request:JSON.parse(args.at(-1)),done});
  runInNewContext(code,{
    require:name=>name==='node:child_process'?{execFile}:{fileURLToPath},
    process:{stdin,stdout,stderr:new PassThrough()},Buffer,URL,setInterval(){}
  });
  assert.equal(calls[0].request.command,'snapshot');
  for(const id of [1,2]) stdin.write(JSON.stringify({id,command:'next',session_id:'test',expires_at:Date.now()+5000})+'\n');
  assert.equal(calls.length,1);
  calls[0].done(null,'{"sessions":[],"current":null}');
  await setImmediate();
  assert.equal(calls[1]?.request.id,1);
  calls[1].done(null,'ok');
  await setImmediate();
  assert.equal(calls[2]?.request.id,2);
  calls[2].done(null,'ok');
  await setImmediate();
  assert.equal(calls[3]?.request.command,'snapshot');
  calls[3].done(null,'{"sessions":[],"current":null}');
  await setImmediate();
  assert.equal(calls.length,4);
});
