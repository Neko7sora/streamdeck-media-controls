import {expect, test} from 'vitest';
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
  expect(calls[0].request.command).toBe('snapshot');
  for(const id of [1,2]) stdin.write(JSON.stringify({id,command:'next',session_id:'test',expires_at:Date.now()+5000})+'\n');
  expect(calls.length).toBe(1);
  calls[0].done(null,'{"sessions":[],"current":null}');
  await setImmediate();
  expect(calls[1]?.request.id).toBe(1);
  calls[1].done(null,'ok');
  await setImmediate();
  expect(calls[2]?.request.id).toBe(2);
  calls[2].done(null,'ok');
  await setImmediate();
  expect(calls[3]?.request.command).toBe('snapshot');
  calls[3].done(null,'{"sessions":[],"current":null}');
  await setImmediate();
  expect(calls.length).toBe(4);
});
