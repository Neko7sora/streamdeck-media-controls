import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {load} from '../support/load.mjs';
const source=readFileSync(new URL('../../app/native/macos/media.js',import.meta.url),'utf8');
function harness({running=true,denied=false,track='track-1',pid=42,clock=Date.now,volumeSettings={outputVolume:50,outputMuted:false},position=10,duration=120}={}) {
  const calls=[];
  const app={running:()=>running,playerState:()=>{if(denied) throw Error('Automation denied');return 'playing';},currentTrack:()=>({id:()=>track,name:()=>null,artist:()=>null,album:()=>null,duration:()=>duration}),playerPosition:()=>position};
  for(const name of ['playpause','play','pause','stop','nextTrack','previousTrack']) app[name]=()=>calls.push(name);
  const system={getVolumeSettings:()=>volumeSettings,setVolume:(_,...args)=>calls.push(args)};
  const Application=id=>app;Application.currentApplication=()=>system;
  const context=vm.createContext({Date:{now:clock},Application,ObjC:{import(){}},$:{NSRunningApplication:{runningApplicationsWithBundleIdentifier:id=>({count:running&&id==='com.apple.Music'?1:0,objectAtIndex:()=>({processIdentifier:pid})})}}});
  vm.runInContext(source,context);
  return {calls,run:request=>context.run([JSON.stringify({expires_at:Date.now()+5000,...request})])};
}
test('macOS snapshots preserve unknown metadata and identify app process and track',async()=>{
  const h=harness(), snapshot=JSON.parse(h.run({command:'snapshot'}));
  assert.equal(snapshot.sessions.length,1);assert.equal(snapshot.current.title,null);
  assert.equal(snapshot.current.session_id,'macos:com.apple.Music:42:track-1');
  const {validateSnapshot}=await load('media/media-validation');
  assert.equal(validateSnapshot(snapshot,'macos').current.source,'macos');
});
test('macOS commands reject expired, changed-track and restarted-process targets',()=>{
  const h=harness();
  for(const session_id of ['macos:com.apple.Music:42:old','macos:com.apple.Music:99:track-1','windows:wrong']) assert.throws(()=>h.run({command:'next',session_id}));
  assert.throws(()=>h.run({command:'next',session_id:'macos:com.apple.Music:42:track-1',expires_at:0}));
  assert.deepEqual(h.calls,[]);
  h.run({command:'next',session_id:'macos:com.apple.Music:42:track-1'});assert.deepEqual(h.calls,['nextTrack']);
});
test('macOS does not launch closed apps or invent sessions on denied Automation',()=>{
  assert.equal(JSON.parse(harness({running:false}).run({command:'snapshot'})).sessions.length,0);
  const result=JSON.parse(harness({denied:true}).run({command:'snapshot'}));
  assert.equal(result.sessions.length,0);assert.match(result.errors[0],/Automation denied/);
});
test('macOS rejects per-app volume targets and out-of-range seeking',()=>{
  const h=harness();
  assert.throws(()=>h.run({command:'volume',target:'other',delta:0.02}));
  assert.throws(()=>h.run({command:'seek',session_id:'macos:com.apple.Music:42:track-1',position:121}));
  assert.deepEqual(h.calls,[]);
});

test('macOS sets absolute system volume and still applies relative dial steps',()=>{
  const h=harness();
  const volume=fields=>h.run({command:'volume',target:'master',...fields});
  for(const value of [0,0.374,1]) volume({value});
  for(const delta of [-0.02,0.02,-0.64,0.64]) volume({delta});
  assert.deepEqual(h.calls.map(([options])=>options.outputVolume),[0,37,100,48,52,0,100]);
});

test('macOS rejects ambiguous, missing and out-of-range volume without changing the output',()=>{
  const h=harness();
  for(const fields of [{},{value:0,delta:0},{value:0.3,delta:null},{value:null},{value:'0.5'},
    {value:-0.01},{value:1.01},{delta:'0.02'},{delta:0.65},{delta:-0.65}]) {
    assert.throws(()=>h.run({command:'volume',target:'master',...fields}),/volume/i);
  }
  assert.throws(()=>h.run({command:'volume',target:'other',value:0.5}),/system volume/);
  assert.deepEqual(h.calls,[]);
});

test('macOS global track keys post one down/up pair only for explicit global requests',()=>{
  const events=[];
  let allowed=true;
  const context=vm.createContext({
    Application:{currentApplication:()=>({})},ObjC:{import(){},bindFunction(){}},
    $:{
      CGPreflightPostEventAccess:()=>allowed,CGRequestPostEventAccess:()=>false,
      NSMakePoint:()=>({}),
      NSEvent:{otherEventWithTypeLocationModifierFlagsTimestampWindowNumberContextSubtypeData1Data2:
        (type,point,flags,time,window,ctx,subtype,data)=>({CGEvent:[type,flags,subtype,data]})},
      objc_msgSend:(event,selector)=>event[selector],CGEventGetType:event=>event[0],
      CGEventPost:(tap,event)=>events.push([tap,...event])
    }
  });
  vm.runInContext(source,context);
  const run=fields=>context.run([JSON.stringify({target:'global',command:'next',expires_at:Date.now()+5000,...fields})]);
  run({});
  run({command:'previous'});
  assert.deepEqual(events,[
    [0,14,0xa00,8,0x130a00],[0,14,0xb00,8,0x130b00],
    [0,14,0xa00,8,0x140a00],[0,14,0xb00,8,0x140b00]
  ]);
  assert.throws(()=>run({session_id:'stale'}),/Unknown media target/);
  assert.throws(()=>run({expires_at:0}),/Expired/);
  allowed=false;
  assert.throws(()=>run({}),/Accessibility/);
  assert.equal(events.length,4);
});

test('macOS does not infer volume or mute state from missing device readings',()=>{
  for(const outputVolume of [null,undefined,'50',-1,101]) {
    const h=harness({volumeSettings:{outputVolume,outputMuted:null}});
    const master=JSON.parse(h.run({command:'snapshot'})).audio.master;
    assert.equal(master.volume,null);
    assert.equal(master.muted,null);
    assert.throws(()=>h.run({command:'volume',target:'master',delta:0.02}),/volume/i);
    assert.throws(()=>h.run({command:'mute',target:'master'}),/mute/i);
    assert.deepEqual(h.calls,[]);
  }
  const h=harness({volumeSettings:{outputVolume:0,outputMuted:false}});
  h.run({command:'volume',target:'master',delta:0.02});
  h.run({command:'mute',target:'master'});
  assert.equal(h.calls[0][0].outputVolume,2);
  assert.equal(h.calls[1][0].outputMuted,true);
});

test('macOS requires numeric seek positions and known timeline samples',()=>{
  const seek={command:'seek',session_id:'macos:com.apple.Music:42:track-1',position:0};
  for(const options of [{position:NaN},{position:'10'},{duration:'120'}]) {
    const h=harness(options);
    assert.equal(JSON.parse(h.run({command:'snapshot'})).current.controls.seek,false);
    assert.throws(()=>h.run(seek),/seek/i);
  }
  const h=harness();
  for(const position of [null,false,'10']) assert.throws(()=>h.run({...seek,position}),/seek/i);
  assert.equal(h.run(seek),'ok');
});

test('macOS never routes commands using a missing track ID',()=>{
  for(const track of [null,'','  ']) {
    const h=harness({track});
    assert.equal(JSON.parse(h.run({command:'snapshot'})).current,null);
    assert.throws(()=>h.run({command:'next',session_id:'macos:com.apple.Music:42:'+track}));
    assert.deepEqual(h.calls,[]);
  }
  const h=harness({track:123});
  assert.equal(h.run({command:'next',session_id:'macos:com.apple.Music:42:123'}),'ok');
});

test('macOS discards volume commands that expire while reading device state',()=>{
  for(const command of ['mute','volume']) {
    let now=100;
    const h=harness({clock:()=>now,volumeSettings:{
      get outputVolume(){now=200;return 50;},
      get outputMuted(){now=200;return false;}
    }});
    assert.throws(()=>h.run({command,target:'master',delta:0.02,expires_at:200}),/Expired/);
    assert.deepEqual(h.calls,[]);
  }
});
