import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";

const source=await readFile(new URL("../../app/chrome-extension/bridge-isolated.js",import.meta.url),"utf8");
function bridge(sendMessage) {
  let listener,now=10000,nextTimer=0;
  const timers=new Map();
  const origin="https://media.test";
  const window={origin,addEventListener(type,fn){if(type==="message") listener=fn;}};
  const chrome={runtime:{sendMessage,onMessage:{addListener(){}}}};
  vm.runInNewContext(source,{window,location:{origin},chrome,Date:{now:()=>now},
    setTimeout(fn,delay){const id=++nextTimer;timers.set(id,{fn,at:now+delay});return id;},
    clearTimeout(id){timers.delete(id);}});
  const send=media=>listener({source:window,origin,data:{kind:"__streamdeck_media_metadata_v1__",media}});
  send.advance=async ms=>{
    const end=now+ms;
    while(true) {
      const next=Array.from(timers).filter(([,timer])=>timer.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next) break;
      const [id,timer]=next;timers.delete(id);now=timer.at;await timer.fn();
    }
    now=end;
  };
  return send;
}

test("isolated bridge forwards media updates",async()=>{
  const sent=[];
  const send=bridge(message=>{sent.push(message);return Promise.resolve();});
  const media={title:"Track"};
  await send(media);
  assert.equal(sent.length,1);
  assert.equal(sent[0].type,"MEDIA_UPDATE");
  assert.equal(sent[0].media,media);
});

test("isolated bridge handles synchronous extension context invalidation",async()=>{
  const send=bridge(()=>{throw new Error("Extension context invalidated.");});
  await assert.doesNotReject(()=>send({title:"Track"}));
});

test("isolated bridge handles rejected runtime messages",async()=>{
  const send=bridge(()=>Promise.reject(new Error("Receiving end does not exist.")));
  await assert.doesNotReject(()=>send({title:"Track"}));
});

test("a pause and seek share the next fast update, superseding an ordinary sample",async()=>{
  const sent=[];
  const send=bridge(message=>{sent.push(message);return Promise.resolve();});
  await send({title:"Track",playback_state:"playing",timeline:{position_sec:10}});
  await send({title:"Track",playback_state:"playing",timeline:{position_sec:10.01}});
  await send.advance(50);
  await send({title:"Track",playback_state:"paused",timeline:{position_sec:10}});
  await send.advance(40);
  const latest={title:"Track",playback_state:"paused",timeline:{position_sec:40}};
  await send(latest);
  await send.advance(9);
  assert.equal(sent.length,1);
  await send.advance(1);
  assert.equal(sent.length,2);
  assert.equal(sent[1].media,latest);
  await send.advance(1000);
  assert.equal(sent.length,2);
});

test("track changes and the end of a seek can overtake queued buffering data",async()=>{
  const sent=[];
  const send=bridge(message=>{sent.push(message.media);return Promise.resolve();});
  const a={title:"A",artist:"Artist",browser_media:{target_id:"media-1",seeking:false}};
  await send(a);
  await send.advance(120);
  await send({...a,browser_media:{...a.browser_media,buffered_ranges:[[0,20]]}});
  assert.equal(sent.length,1);
  const b={...a,title:"B",browser_media:{target_id:"media-2",seeking:true}};
  await send(b);
  assert.deepEqual(sent,[a,b]);
  const done={...b,browser_media:{...b.browser_media,seeking:false},timeline:{position_sec:42}};
  await send(done);
  await send.advance(100);
  assert.deepEqual(sent,[a,b,done]);
  await send.advance(250);
  assert.equal(sent.length,3,"the superseded timer must not replay stale data");
});

test("track controls becoming available or unavailable use the fast update interval",async()=>{
  for(const command of ["next","previous"]) {
    const sent=[];
    const send=bridge(message=>{sent.push(message.media);return Promise.resolve();});
    const unavailable={title:"Track",controls:{[command]:false}};
    const available={...unavailable,controls:{[command]:true}};
    await send(unavailable);
    await send(unavailable);
    await send.advance(50);
    await send(available);
    await send.advance(49);
    assert.deepEqual(sent,[unavailable]);
    await send.advance(1);
    assert.deepEqual(sent,[unavailable,available]);
    await send(unavailable);
    await send.advance(100);
    assert.deepEqual(sent,[unavailable,available,unavailable]);
    await send.advance(250);
    assert.equal(sent.length,3);
  }
});

test("ordinary samples still coalesce for 250 ms and forged title bursts are bounded",async()=>{
  const sent=[];
  const send=bridge(message=>{sent.push(message.media);return Promise.resolve();});
  await send({title:"Track",timeline:{position_sec:0}});
  for(let i=0;i<20;i++) await send({title:"Track",timeline:{position_sec:i}});
  await send.advance(249);
  assert.equal(sent.length,1);
  await send.advance(1);
  assert.equal(sent.at(-1).timeline.position_sec,19);
  for(let i=0;i<100;i++) {await send({title:String(i)});await send.advance(10);}
  assert.equal(sent.length,12);
  assert.equal(sent.at(-1).title,"99");
});

test("the first known position and recovery from buffering get a fast update",async()=>{
  const sent=[];
  const send=bridge(message=>{sent.push(message.media);return Promise.resolve();});
  const track={title:"Track",browser_media:{ready_state:2}};
  await send(track);
  const timed={...track,timeline:{position_sec:0}};
  await send(timed);
  await send.advance(100);
  const ready={...timed,browser_media:{ready_state:3}};
  await send(ready);
  await send.advance(100);
  assert.deepEqual(sent,[track,timed,ready]);
  await send({...ready,browser_media:{ready_state:4}});
  await send.advance(100);
  assert.equal(sent.length,3,"playing at readyState 3 or 4 uses the same clock");
});

test("invalid updates do not replace a pending valid media update",async()=>{
  const sent=[];
  const send=bridge(message=>{sent.push(message);return Promise.resolve();});
  await send({title:"Track",playback_state:"playing"});
  await send.advance(50);
  const latest={title:"Track",playback_state:"paused"};
  await send(latest);
  await send({title:"x".repeat(64000)});
  await send(undefined);
  await send.advance(200);
  assert.equal(sent.length,2);
  assert.equal(sent[1].media,latest);
});

test("queued updates handle synchronous extension context invalidation",async()=>{
  let attempts=0;
  const send=bridge(()=>{attempts++;throw new Error("Extension context invalidated.");});
  await send({title:"Track",playback_state:"playing"});
  await send({title:"Track",playback_state:"paused"});
  await assert.doesNotReject(()=>send.advance(250));
  assert.equal(attempts,2);
});
