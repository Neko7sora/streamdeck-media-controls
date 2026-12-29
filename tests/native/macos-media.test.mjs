import {expect, test} from 'vitest';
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
  expect(snapshot.sessions.length).toBe(1);expect(snapshot.current.title).toBe(null);
  expect(snapshot.current.session_id).toBe('macos:com.apple.Music:42:track-1');
  const {validateSnapshot}=await load('media/media-validation');
  expect(validateSnapshot(snapshot,'macos').current.source).toBe('macos');
});
test('macOS commands reject expired, changed-track and restarted-process targets',()=>{
  const h=harness();
  for(const session_id of ['macos:com.apple.Music:42:old','macos:com.apple.Music:99:track-1','windows:wrong']) expect(()=>h.run({command:'next',session_id})).toThrow();
  expect(()=>h.run({command:'next',session_id:'macos:com.apple.Music:42:track-1',expires_at:0})).toThrow();
  expect(h.calls).toStrictEqual([]);
  h.run({command:'next',session_id:'macos:com.apple.Music:42:track-1'});expect(h.calls).toStrictEqual(['nextTrack']);
});
test('macOS does not launch closed apps or invent sessions on denied Automation',()=>{
  expect(JSON.parse(harness({running:false}).run({command:'snapshot'})).sessions.length).toBe(0);
  const result=JSON.parse(harness({denied:true}).run({command:'snapshot'}));
  expect(result.sessions.length).toBe(0);expect(result.errors[0]).toMatch(/Automation denied/);
});
test('macOS rejects per-app volume targets and out-of-range seeking',()=>{
  const h=harness();
  expect(()=>h.run({command:'volume',target:'other',delta:0.02})).toThrow();
  expect(()=>h.run({command:'seek',session_id:'macos:com.apple.Music:42:track-1',position:121})).toThrow();
  expect(h.calls).toStrictEqual([]);
});

test('macOS sets absolute system volume and still applies relative dial steps',()=>{
  const h=harness();
  const volume=fields=>h.run({command:'volume',target:'master',...fields});
  for(const value of [0,0.374,1]) volume({value});
  for(const delta of [-0.02,0.02,-0.64,0.64]) volume({delta});
  expect(h.calls.map(([options])=>options.outputVolume)).toStrictEqual([0,37,100,48,52,0,100]);
});

test('macOS rejects ambiguous, missing and out-of-range volume without changing the output',()=>{
  const h=harness();
  for(const fields of [{},{value:0,delta:0},{value:0.3,delta:null},{value:null},{value:'0.5'},
    {value:-0.01},{value:1.01},{delta:'0.02'},{delta:0.65},{delta:-0.65}]) {
    expect(()=>h.run({command:'volume',target:'master',...fields})).toThrow(/volume/i);
  }
  expect(()=>h.run({command:'volume',target:'other',value:0.5})).toThrow(/system volume/);
  expect(h.calls).toStrictEqual([]);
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
  expect(events).toStrictEqual([
    [0,14,0xa00,8,0x130a00],[0,14,0xb00,8,0x130b00],
    [0,14,0xa00,8,0x140a00],[0,14,0xb00,8,0x140b00]
  ]);
  expect(()=>run({session_id:'stale'})).toThrow(/Unknown media target/);
  expect(()=>run({expires_at:0})).toThrow(/Expired/);
  allowed=false;
  expect(()=>run({})).toThrow(/Accessibility/);
  expect(events.length).toBe(4);
});

test('macOS does not infer volume or mute state from missing device readings',()=>{
  for(const outputVolume of [null,undefined,'50',-1,101]) {
    const h=harness({volumeSettings:{outputVolume,outputMuted:null}});
    const master=JSON.parse(h.run({command:'snapshot'})).audio.master;
    expect(master.volume).toBe(null);
    expect(master.muted).toBe(null);
    expect(()=>h.run({command:'volume',target:'master',delta:0.02})).toThrow(/volume/i);
    expect(()=>h.run({command:'mute',target:'master'})).toThrow(/mute/i);
    expect(h.calls).toStrictEqual([]);
  }
  const h=harness({volumeSettings:{outputVolume:0,outputMuted:false}});
  h.run({command:'volume',target:'master',delta:0.02});
  h.run({command:'mute',target:'master'});
  expect(h.calls[0][0].outputVolume).toBe(2);
  expect(h.calls[1][0].outputMuted).toBe(true);
});

test('macOS requires numeric seek positions and known timeline samples',()=>{
  const seek={command:'seek',session_id:'macos:com.apple.Music:42:track-1',position:0};
  for(const options of [{position:NaN},{position:'10'},{duration:'120'}]) {
    const h=harness(options);
    expect(JSON.parse(h.run({command:'snapshot'})).current.controls.seek).toBe(false);
    expect(()=>h.run(seek)).toThrow(/seek/i);
  }
  const h=harness();
  for(const position of [null,false,'10']) expect(()=>h.run({...seek,position})).toThrow(/seek/i);
  expect(h.run(seek)).toBe('ok');
});

test('macOS never routes commands using a missing track ID',()=>{
  for(const track of [null,'','  ']) {
    const h=harness({track});
    expect(JSON.parse(h.run({command:'snapshot'})).current).toBe(null);
    expect(()=>h.run({command:'next',session_id:'macos:com.apple.Music:42:'+track})).toThrow();
    expect(h.calls).toStrictEqual([]);
  }
  const h=harness({track:123});
  expect(h.run({command:'next',session_id:'macos:com.apple.Music:42:123'})).toBe('ok');
});

test('macOS discards volume commands that expire while reading device state',()=>{
  for(const command of ['mute','volume']) {
    let now=100;
    const h=harness({clock:()=>now,volumeSettings:{
      get outputVolume(){now=200;return 50;},
      get outputMuted(){now=200;return false;}
    }});
    expect(()=>h.run({command,target:'master',delta:0.02,expires_at:200})).toThrow(/Expired/);
    expect(h.calls).toStrictEqual([]);
  }
});
