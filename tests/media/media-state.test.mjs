import {test} from "node:test";
import assert from "node:assert/strict";
import {load} from "../support/load.mjs";
const state=await load("media/media-state"), model=await load("media/media-model"), validation=await load("media/media-validation");

async function withNativeSnapshots(...snapshots) {
  const mock={name:"native-snapshot",setup(build){
    build.onResolve({filter:/\/native-client\.js$/},()=>({path:"native",namespace:"test"}));
    build.onLoad({filter:/.*/,namespace:"test"},()=>({
      contents:`export function startNative(receive){
        const [first,...rest]=${JSON.stringify(snapshots)};
        receive(first);
        for(const next of rest) queueMicrotask(()=>receive(next));
        return ()=>{};
      }`
    }));
  }};
  return load("media/media-state",[mock]);
}

test('display interpolation ticks do not trigger inspector collection work; state changes and expiry do',()=>{
  const frames=[];
  let changes=0;const stopFrame=state.subscribe(update=>frames.push(update)),stopChanges=state.subscribeChanges(()=>changes++);
  state.publish(false);assert.deepEqual(frames,["tick"]);assert.equal(changes,0);
  state.ingestChrome(33,0,{title:'Track'},1,'doc');assert.equal(changes,1);
  state.chromeSessions(Date.now()+state.CHROME_TTL);assert.equal(changes,2);
  assert.deepEqual(frames,["tick","change","change"],"a read that expires a session also refreshes static keys");
  assert.equal(state.ingestChrome(33,0,null,2,'doc'),true);
  assert.equal(state.ingestChrome(33,0,{title:''},3,'doc'),true);
  assert.equal(frames.length,3);assert.equal(changes,2);
  stopFrame();stopChanges();
});

test("the 250 ms poll promotes an expired Chrome session to one display change",async t=>{
  const media=await withNativeSnapshots({current:null,sessions:[]});
  t.mock.timers.enable({apis:["Date","setInterval"],now:10000});
  const frames=[];
  t.after(media.startMediaPolling(assert.fail));
  t.after(media.subscribe(update=>frames.push(update)));
  media.ingestChrome(1,0,{title:"Track"},1,"doc");
  t.mock.timers.tick(media.CHROME_TTL-250);
  assert.equal(frames[0],"change");
  assert.ok(frames.slice(1).every(update=>update==="tick"));
  frames.length=0;
  t.mock.timers.tick(250);
  assert.deepEqual(frames,["change"]);
  assert.equal(media.currentMedia(),null);
  t.mock.timers.tick(250);
  assert.deepEqual(frames,["change","tick"]);
});

test("shared Windows and Chrome display data changes on every new sample, ambiguity or expiry",async t=>{
  const native={source:"windows",session_id:"windows",title:"Track",artist:"Artist",app_id:"chrome.exe",
    artwork_data_url:"data:image/png;base64,AAAA",controls:{toggle:true}};
  const media=await withNativeSnapshots({current:native,sessions:[native]});
  t.mock.timers.enable({apis:["Date","setInterval"],now:10000});
  t.after(media.startMediaPolling(assert.fail));
  const page={title:"Track",artist:"Artist",artwork_data_url:"data:image/png;base64,AQ==",controls:{toggle:false}};
  const tab="chrome:1:0:doc";
  media.ingestChrome(1,0,page,1,"doc");
  const auto=media.currentMedia(),chosen=media.currentMedia(tab);
  assert.equal(auto.artwork_data_url,page.artwork_data_url);
  assert.equal(auto.controls.toggle,true);
  assert.equal(chosen.fallback_artwork_data_url,native.artwork_data_url);
  media.publish(false);
  assert.equal(media.currentMedia(),auto,"the same merged item is shared between display ticks");
  assert.equal(media.currentMedia(tab),chosen);
  const updated={...page,artwork_data_url:"data:image/png;base64,Ag==",controls:{toggle:true}};
  media.ingestChrome(1,0,updated,2,"doc");
  assert.equal(media.currentMedia().artwork_data_url,updated.artwork_data_url);
  assert.equal(media.currentMedia(tab).controls.toggle,true);
  media.ingestChrome(2,0,updated,1,"other");
  assert.equal(media.currentMedia().artwork_data_url,native.artwork_data_url,"ambiguous tabs cannot enrich Windows");
  assert.equal(media.currentMedia(tab).fallback_artwork_data_url,undefined);
  media.ingestChrome(2,0,null,2,"other");
  assert.equal(media.currentMedia().artwork_data_url,updated.artwork_data_url);
  assert.equal(media.currentMedia(tab).session_id,tab);
  t.mock.timers.setTime(10000+media.CHROME_TTL); // No interval callback before the next command.
  assert.equal(media.currentMedia(tab),null,"a cached command target cannot outlive its document");
  assert.equal(media.currentMedia().artwork_data_url,native.artwork_data_url);
});

test("native updates replace both automatic and pinned results before notifying subscribers",async t=>{
  const first={source:"windows",session_id:"player",title:"First",controls:{toggle:true}};
  const next={...first,title:"Next",controls:{toggle:false}};
  const media=await withNativeSnapshots({current:first,sessions:[first]},{current:next,sessions:[next]},{current:null,sessions:[]});
  const results=[];
  t.after(media.subscribeChanges(()=>{
    const auto=media.currentMedia(),pinned=media.currentMedia("player");
    results.push([auto?.title,pinned?.title,pinned?.controls.toggle]);
  }));
  t.after(media.startMediaPolling(assert.fail));
  await Promise.resolve();
  assert.deepEqual(results,[["First","First",true],["Next","Next",false],[undefined,undefined,undefined]]);
  assert.equal(media.currentMedia("player"),null);
});

test("frame isolation, out-of-order rejection, explicit clear and expiry",()=>{
  assert.equal(state.ingestChrome(1,0,{title:"Music",artist:"A",playback_state:"playing"},20),true);
  state.ingestChrome(1,1,{title:""},21);
  assert.equal(state.currentMedia().title,"Music");
  state.ingestChrome(1,0,{title:"Old"},19);
  assert.equal(state.currentMedia().title,"Music");
  assert.equal(state.availableSessions().length,1);
  state.ingestChrome(1,2,{title:"Other",playback_state:"paused"},30);
  assert.equal(state.currentMedia("chrome:1:2").title,"Other");
  assert.equal(state.currentMedia("chrome:99:0"),null);
  state.ingestChrome(1,0,null,31);
  assert.equal(state.currentMedia().title,"Other");
  state.chromeSessions(Date.now()+state.CHROME_TTL+1);
  assert.equal(state.currentMedia(),null);
  state.ingestChrome(2,0,{title:"Before navigation"},40,"doc1");
  state.ingestChrome(2,0,{title:"After navigation"},41,"doc2");
  assert.equal(state.currentMedia("chrome:2:0:doc1"),null);
  assert.equal(state.currentMedia("chrome:2:0:doc2").title,"After navigation");
  state.ingestChrome(2,0,{title:"Late old document"},40,"doc1");
  state.ingestChrome(2,0,null,41,"doc1");
  assert.equal(state.currentMedia("chrome:2:0:doc1"),null);
  assert.equal(state.currentMedia("chrome:2:0:doc2").title,"After navigation");
  state.chromeSessions(Date.now()+state.CHROME_TTL+1);
});
test("matching is conservative when artist missing, albums differ or tabs ambiguous",()=>{
  const w={source:"windows",app_id:"chrome.exe",title:"Song",artist:"Artist",session_id:"w"};
  const c={source:"chrome",title:"Song",artist:"Artist",session_id:"c",album:"Album"};
  assert.equal(model.sameTrack(w,{...c,artist:""}),false);
  assert.equal(model.sameTrack({...w,album:"Another"},c),false);
  assert.equal(model.chooseCurrent({current:w,sessions:[w]},[c,{...c,session_id:"c2"}]),w);
  assert.equal(model.chooseCurrent({current:w,sessions:[w]},[c]).album,"Album");
  assert.equal(model.chooseCurrent({current:w,sessions:[w]},[c],"disconnected"),null);
});

test('Chrome profiles isolate matching tab IDs, sequences, navigation and removal',()=>{
  const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const session=(client,document='doc')=>`chrome:${client}:7:0:${document}`;
  state.ingestChrome(7,0,{title:'Profile A'},100,'doc',a);
  state.ingestChrome(7,0,{title:'Profile B'},1,'doc',b);
  assert.equal(state.currentMedia(session(a)).title,'Profile A');
  assert.equal(state.currentMedia(session(b)).title,'Profile B');
  assert.equal(state.currentMedia(session(a)).client_id,a);
  state.ingestChrome(7,0,{title:'B navigated'},2,'next',b);
  assert.equal(state.currentMedia(session(b)),null);
  assert.equal(state.currentMedia(session(b,'next')).title,'B navigated');
  assert.equal(state.currentMedia(session(a)).title,'Profile A');
  state.ingestChrome(7,0,null,3,'next',b);
  assert.equal(state.currentMedia(session(b,'next')),null);
  assert.equal(state.currentMedia(session(a)).title,'Profile A');
  state.ingestChrome(7,0,null,101,'doc',a);
});

test("auto target is shared and stable while Chrome tabs publish alternating heartbeats",()=>{
 const originalNow=Date.now;
 let now=100000;
 Date.now=()=>now;
 try {
  const a={title:"A",playback_state:"playing"},b={title:"B",playback_state:"playing"};
  state.ingestChrome(10,0,a,1,"doc-a");
  assert.equal(state.currentMedia().session_id,"chrome:10:0:doc-a");
  state.ingestChrome(11,0,b,1,"doc-b");
  for(let tick=2;tick<8;tick++) {
   now+=1000;
   state.ingestChrome(11,0,b,tick,"doc-b");
   assert.equal(state.currentMedia().session_id,"chrome:10:0:doc-a");
   assert.equal(state.currentMedia("chrome:11:0:doc-b").title,"B");
   now+=100;
   state.ingestChrome(10,0,{...a,title:`A ${tick}`,timeline:{position_sec:tick}},tick,"doc-a");
   assert.equal(state.currentMedia().title,`A ${tick}`);
   assert.equal(state.currentMedia().timeline.position_sec,tick);
  }
  state.ingestChrome(10,0,{...a,playback_state:"paused"},8,"doc-a");
  assert.equal(state.currentMedia().session_id,"chrome:11:0:doc-b");
  state.ingestChrome(10,0,a,9,"doc-a");
  assert.equal(state.currentMedia().session_id,"chrome:11:0:doc-b");
  state.ingestChrome(11,0,null,10,"doc-b");
  assert.equal(state.currentMedia().session_id,"chrome:10:0:doc-a");
  now+=state.CHROME_TTL;
  assert.equal(state.currentMedia(),null);
  state.ingestChrome(10,0,a,11,"new-document");
  assert.equal(state.currentMedia("chrome:10:0:doc-a"),null);
  assert.equal(state.currentMedia().session_id,"chrome:10:0:new-document");
 } finally {
  state.chromeSessions(now+state.CHROME_TTL);
  state.currentMedia();
  Date.now=originalNow;
 }
});
test("timeline distinguishes unavailable from zero and uses start offsets",()=>{
  assert.deepEqual(model.progress(null),{position:null,duration:null,percent:null});
  assert.deepEqual(model.progress({timeline:{start_sec:60,position_sec:90,end_sec:120}}),{position:30,duration:60,percent:50});
  assert.equal(model.progress({timeline:{position_sec:0,end_sec:0}}).percent,null);
});
test("untrusted media fields are individually sanitized",()=>{
  assert.equal(validation.validateMedia([],"chrome"),null);
  const m=validation.validateMedia({title:"a".repeat(1000),timeline:{position_sec:Infinity,end_sec:"5"},controls:{toggle:true,seek:"true"},browser_media:{volume:100,muted:"false",seekable_ranges:[[0,2],[2,1],[0,Infinity]]},artwork_candidates:[{src:"https://example.com",sizes:{bad:true}}]},"chrome");
  assert.equal(m.title.length,500);assert.equal(m.timeline.position_sec,null);assert.equal(m.timeline.end_sec,null);
  assert.deepEqual(m.controls,{toggle:true});assert.equal(m.browser_media.volume,undefined);assert.equal(m.browser_media.muted,undefined);
  assert.deepEqual(m.browser_media.seekable_ranges,[[0,2]]);assert.equal(m.artwork_candidates[0].sizes,"");
  assert.throws(()=>validation.validateSnapshot({sessions:"wrong"}));
  assert.throws(()=>validation.validateSnapshot({current:null,sessions:Array(129).fill({})}));
});

test('Chrome media target IDs survive ingestion and malformed IDs are not accepted',()=>{
 const media={title:'Track',browser_media:{element_type:'audio',target_id:'media-12'}};
 state.ingestChrome(21,0,media,1,'document');
 assert.equal(state.currentMedia('chrome:21:0:document').browser_media.target_id,'media-12');
 state.ingestChrome(21,0,{...media,browser_media:{...media.browser_media,target_id:'media-13'}},2,'document');
 assert.equal(state.currentMedia('chrome:21:0:document').browser_media.target_id,'media-13','the same page can replace its media element');
 for(const target_id of [undefined,null,12,'','x'.repeat(101),'https://private.test/media']) {
  assert.equal(validation.validateMedia({...media,browser_media:{...media.browser_media,target_id}},'chrome').browser_media.target_id,undefined);
 }
 assert.equal(validation.validateMedia(media,'windows').browser_media,undefined);
 state.clearChromeSessions();
 assert.equal(state.currentMedia('chrome:21:0:document'),null,'disconnect clears cached targets immediately');
});

test('subscriber failures are isolated and expiry checks avoid re-entrancy',()=>{
 state.ingestChrome(35,0,{title:"Expiring"},1,"doc");
 let delivered=0,changes=0,depth=0,maxDepth=0;
 const stopBad=state.subscribe(()=>{throw new Error('listener failed');});
 const stopGood=state.subscribe(()=>{delivered++;});
 const stopBadChange=state.subscribeChanges(()=>{throw new Error('change failed');});
 const stopReentrant=state.subscribeChanges(()=>{
   changes++;
   maxDepth=Math.max(maxDepth,++depth);
   state.chromeSessions(Date.now()+state.CHROME_TTL);
   depth--;
 });
 try {
   state.publish(true);
   assert.equal(delivered,2);
   assert.equal(changes,2,"expiry queues a second notification");
   assert.equal(maxDepth,1,"the current notification finishes before the next one starts");
 } finally {
   stopBad();stopGood();stopBadChange();stopReentrant();
 }
});
